// TrendSail — a trend-following bot for cbBTC on 1-minute bars.
//
// Idea: a full round trip costs roughly 30-40 bps once the 4 bps fee, the
// 2 bps modelled slippage and the constant-product price impact are paid on
// both sides, so scalping noise is a losing game. TrendSail only rides
// moves that are already established and large compared with that cost:
//
//   - a fast EMA (30 bars) must sit above a slow EMA (90 bars),
//   - the close must sit above the slow EMA (no catching falling knives),
//   - the trailing 120-bar momentum must exceed +0.25%, so the move has
//     already travelled further than the round-trip cost.
//
// While holding, three exits compete: a hard stop 1.5% under the entry
// fill, a volatility-scaled trailing stop under the best close since
// entry, and the EMA cross back down. After any exit the bot waits out a
// 30-bar cooldown so a whipsawing market cannot churn it to death.
//
// Everything is derived from the bars themselves: no clock, no randomness,
// no files. Two runs over the same window give the same orders, byte for
// byte.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// --- tunables (in bars / fractions of price, never of time) ----------------
const FAST_SPAN = 30; // fast EMA span
const SLOW_SPAN = 90; // slow EMA span
const MOM_BARS = 120; // momentum lookback
const MOM_MIN = 0.0025; // minimum trailing momentum to enter (+0.25%)
const HARD_STOP = 0.015; // exit at 1.5% under the entry fill
const COOLDOWN_BARS = 30; // bars to sit out after an exit
const ATR_SPAN = 30; // bars in the average-true-range estimate
const TRAIL_ATR_MULT = 3.0; // trailing stop distance, in ATRs
const TRAIL_MIN = 0.009; // never trail tighter than 0.9%
const TRAIL_MAX = 0.03; // never trail looser than 3%
const TIGHTEN_AT = 0.02; // once a trade is up 2%, tighten its trailing stop
const TIGHTEN_FACTOR = 0.6; // ... to 60% of the usual distance
const SPEND_FRACTION = 0.97; // share of cash a buy may spend
const BUY_SLIPPAGE_BPS = 150; // a buy may fill up to 1.5% over the last close
const SELL_SLIPPAGE_BPS = 250; // exits are worth more than precision: 2.5%

// --- running state ----------------------------------------------------------
// Prices are kept as plain numbers (USDC per coin): at ~1e5 dollars and
// double precision there is far more resolution than the 1e-5 price scale.
const closes: number[] = [];
let emaFast = 0;
let emaSlow = 0;
let atr = 0; // EMA of the true range, in USDC per coin
let prevClose = 0;
let holding = false;
let entryPrice = 0; // fill price of the open position, USDC per coin
let peakClose = 0; // best close seen since the entry filled
let lastExitSeq = -1_000_000; // seq of the batch where the last exit filled

const K_FAST = 2 / (FAST_SPAN + 1);
const K_SLOW = 2 / (SLOW_SPAN + 1);

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  const bar = state.latest.get(SYMBOL);
  if (bar === undefined) return [];
  const scale = 10 ** state.symbols.get(SYMBOL)!.price_scale;
  const close = Number(bar.c) / scale;
  closes.push(close);
  if (closes.length === 1) {
    emaFast = close;
    emaSlow = close;
    atr = (Number(bar.h) - Number(bar.l)) / scale;
  } else {
    emaFast += K_FAST * (close - emaFast);
    emaSlow += K_SLOW * (close - emaSlow);
    const high = Number(bar.h) / scale;
    const low = Number(bar.l) / scale;
    const trueRange = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    atr += (2 / (ATR_SPAN + 1)) * (trueRange - atr);
  }
  prevClose = close;

  // Fold this batch's fills into the position bookkeeping: a filled buy
  // opens the position at its real fill price; a filled sell that empties
  // the position starts the cooldown.
  const pos = state.positions.get(SYMBOL);
  const qty = pos === undefined ? 0n : pos.qty;
  for (const fill of batch.fills) {
    if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
    if (fill.side === 'buy') {
      entryPrice = Number(fill.price) / 10 ** state.symbols.get(SYMBOL)!.price_scale;
      peakClose = close;
    }
  }
  if (qty > 0n) {
    holding = true;
    if (close > peakClose) peakClose = close;
  } else if (holding) {
    holding = false;
    lastExitSeq = state.seq;
  }

  if (state.warmingUp) return [];

  // --- exit logic -----------------------------------------------------------
  if (holding && qty > 0n) {
    const fellHard = close <= entryPrice * (1 - HARD_STOP);
    const crossedDown = emaFast < emaSlow;
    // Trailing stop: the distance scales with volatility (3 ATRs, clamped
    // to [0.9%, 3%]) so a quiet market is not shaken out by noise and a wild
    // one is not ridden all the way down. A trade already up more than
    // TIGHTEN_AT gets a tighter leash, banking more of the move.
    let trail = Math.min(TRAIL_MAX, Math.max(TRAIL_MIN, (TRAIL_ATR_MULT * atr) / close));
    if (close / entryPrice - 1 > TIGHTEN_AT) trail *= TIGHTEN_FACTOR;
    const trailedOut = close <= peakClose * (1 - trail);
    if (fellHard || crossedDown || trailedOut) {
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: SELL_SLIPPAGE_BPS }];
    }
    return [];
  }

  // --- entry logic ----------------------------------------------------------
  if (state.seq - lastExitSeq < COOLDOWN_BARS) return [];
  if (closes.length <= Math.max(SLOW_SPAN, MOM_BARS)) return [];
  const momentum = close / closes[closes.length - 1 - MOM_BARS]! - 1;
  const trendUp = emaFast > emaSlow && close > emaSlow;
  // Sit out violent bars: when the average true range passes ~1.2% of price
  // per minute, a 1.2% hard stop is inside the noise and fills slip badly.
  const calmEnough = atr / close <= 0.012;
  if (trendUp && momentum > MOM_MIN && calmEnough) {
    const notional = (state.cash * BigInt(Math.round(SPEND_FRACTION * 10_000))) / 10_000n;
    if (notional >= BigInt(state.hello.fees.min_notional_quote_units)) {
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: BUY_SLIPPAGE_BPS }];
    }
  }
  return [];
}

await runBars({ onBatch });
