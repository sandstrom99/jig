// stats.mts: the comparator. Whether a number moved between two sets, by how much, and how many more runs would tell.
//
//   import { compare, comparePaired, compareRatio, interval, still } from "../lib/stats.mts";
//   const c = compare(before, after);        // two loose sets, of any sizes
//   const p = comparePaired(before, after);  // one pair per case, in the same order
//   `${c.verdict}  ${interval(c)}${still(c)}`
//
// Every answer is a `Compared`: each side's size and mean, the second less the first, the
// 95% interval of that difference, a verdict and the sizes that would tell.
//
// Two loose sets are read with Student's t on Welch's standard error, at the smaller
// side's count less one degrees of freedom: the choice that never reads a false move more
// than 1 time in 20 on bell-shaped draws, whatever the two sizes and spreads. Two sets of
// nothing but 0 and 1 are shares, and are read with Newcombe's score interval, which does
// not take four yeses out of four for a certainty. Pairs are read with a percentile
// bootstrap of their differences, 5000 resamples from a seeded generator, so the same
// pairs give the same interval on every run. It is the interval `jig eval` and `jig fires`
// have printed from the start, and it is narrower than it claims when pairs are few;
// docs/design.md §3 has how often each held the truth when simulated.
//
// `too few` is a verdict of its own. Two sets that could be dealt between their sides in
// fewer than 40 ways, or fewer than 6 pairs, cannot put the one deal seen below 1 in 20
// both ways, so no difference between them can be told from chance at 95%, whatever they
// read. `need` is the sizes at which a difference of the size seen, on the spread seen,
// would read `moved` 4 times in 5, and never below that floor.
//
// `boot` was here first, moved from `jig eval` when `jig fires` compared two results the
// same way. The rest came when a log split by date, two arms of a trial and the verdict
// of a recorded edit were still being compared by eye.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { fixed, mean, sum } from "./format.mts";

/** Mulberry32: a small seeded generator, so an interval is the same on every run. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The mean of `deltas` and its 95% bootstrap interval from 5000 resamples. The scripts
 * `jig eval` ports drew with Python's seeded Mersenne Twister, whose exact draws are not
 * reproduced here: the mean is the same, the interval's ends are a resample of their own.
 */
export function boot(deltas: number[]): [number, number, number] {
  const rand = seeded(1);
  const n = deltas.length;
  const means: number[] = [];
  for (let i = 0; i < 5000; i++) {
    const draw = deltas.map(() => deltas[Math.floor(rand() * n)]!);
    means.push(sum(draw) / n);
  }
  means.sort((x, y) => x - y);
  return [sum(deltas) / n, means[125]!, means[4875]!];
}

/** The normal quantiles the two-sided 95% and the 4-in-5 rest on. */
const Z_INTERVAL = 1.959963984540054;
const Z_POWER = 0.8416212335729143;

/** ln Γ(x) for x > 0, by Lanczos' approximation. */
function lnGamma(x: number): number {
  const c = [
    76.18009172947146, -86.50532032941678, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let y = x;
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let series = 1.000000000190015;
  for (const cj of c) series += cj / ++y;
  return -t + Math.log((Math.sqrt(2 * Math.PI) * series) / x);
}

/** The continued fraction of the incomplete beta function, by Lentz's method. */
function betaFraction(a: number, b: number, x: number): number {
  const TINY = 1e-300;
  const lift = (v: number): number => (Math.abs(v) < TINY ? TINY : v);
  let c = 1;
  let d = 1 / lift(1 - ((a + b) * x) / (a + 1));
  let h = d;
  for (let m = 1; m <= 400; m++) {
    const even = (m * (b - m) * x) / ((a - 1 + 2 * m) * (a + 2 * m));
    d = 1 / lift(1 + even * d);
    c = lift(1 + even / c);
    h *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 1 + 2 * m));
    d = 1 / lift(1 + odd * d);
    c = lift(1 + odd / c);
    h *= d * c;
    if (Math.abs(d * c - 1) < 3e-14) break;
  }
  return h;
}

/** The regularized incomplete beta function I_x(a, b). */
function betaInc(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (front * betaFraction(a, b, x)) / a
    : 1 - (front * betaFraction(b, a, 1 - x)) / b;
}

/** P(T ≤ t) for Student's t with `df` degrees of freedom, t ≥ 0. */
const tBelow = (t: number, df: number): number => 1 - 0.5 * betaInc(df / 2, 0.5, df / (df + t * t));

/**
 * The value Student's t with `df` degrees of freedom stays under with chance `p`, for the
 * two chances the comparator uses: 0.975, the end of a 95% interval, and 0.8, the 4 in 5.
 */
export function tQuantile(p: 0.975 | 0.8, df: number): number {
  const z = p === 0.975 ? Z_INTERVAL : Z_POWER;
  // Past a thousand degrees the fraction above converges slowly and t is the normal to
  // six places; the two-term expansion in 1/df closes what is left.
  if (df > 1000)
    return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df);
  let low = 0;
  let high = 1;
  while (tBelow(high, df) < p) high *= 2;
  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;
    if (tBelow(mid, df) < p) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** The fewest pairs that can tell: 5 pairs have 32 patterns of signs, and 2 in 32 is over 1 in 20. */
export const PAIRS_FLOOR = 6;
/** The fewest ways two loose sets may be dealt: under 40, the rarest deal both ways is over 1 in 20. */
const WAYS_FLOOR = 40;

/** Whether loose sets of these sizes can tell any difference: two numbers a side, dealt 40 ways or more. */
export function enough(n1: number, n2: number): boolean {
  if (n1 < 2 || n2 < 2) return false;
  const k = Math.min(n1, n2);
  let ways = 1;
  for (let i = 1; i <= k; i++) {
    ways = (ways * (n1 + n2 - k + i)) / i;
    if (ways >= WAYS_FLOOR) return true;
  }
  return false;
}

/** The least two equal sides can hold and tell anything: the first size dealt 40 ways. */
const SIDE_FLOOR = ((): number => {
  let n = 2;
  while (!enough(n, n)) n++;
  return n;
})();

export type Verdict = "moved" | "noise" | "too few";
/** Which side can still take runs: both arms of a trial, or only the side since a date. */
export type Grow = "both" | "after";

/** What the comparator says of two sets. */
export type Compared = {
  paired: boolean;
  /** Both loose sets held nothing but 0 and 1, so each mean is a share and is read as one. */
  share: boolean;
  /** The numbers each side holds, before then after; under `paired` both are the pairs. */
  n: [number, number];
  /** Each side's mean, or its ratio of sums. */
  mean: [number, number];
  /** After less before. */
  diff: number;
  /** The 95% interval of `diff`, null when a side holds one number and so shows no spread. */
  low: number | null;
  high: number | null;
  verdict: Verdict;
  /**
   * The sizes, before then after, at which a difference this size would read `moved` 4
   * times in 5: the sizes held when it already does, null when no size would.
   */
  need: [number, number] | null;
};

/** The unbiased variance of `xs` about `m`, NaN for fewer than two numbers. */
const variance = (xs: number[], m: number): number =>
  xs.length < 2 ? NaN : sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1);

/** No trial runs past this many a side, so a need beyond it is no need at all. */
const REACH = 10_000_000;

/** One loose side: its size, its mean or ratio, its variance, and whether it is all 0 and 1. */
type Side = { n: number; value: number; variance: number; share?: boolean };

/**
 * Wilson's score interval for a share `p` of `n`, with the continuity correction: it
 * stays inside 0 to 1 and never closes on p, so 4 yeses of 4 are not a certainty.
 */
function wilson(p: number, n: number): [number, number] {
  const z2 = Z_INTERVAL ** 2;
  const q = 1 - p;
  const upper = (share: number, rest: number): number =>
    (2 * n * share + z2 + 1 + Z_INTERVAL * Math.sqrt(z2 + 2 - 1 / n + 4 * share * (n * rest - 1))) /
    (2 * (n + z2));
  // The lower end is the upper end of the share that is not, turned round.
  const low = p === 0 ? 0 : 1 - upper(q, p);
  const high = p === 1 ? 1 : upper(p, q);
  return [Math.min(p, Math.max(0, low)), Math.max(p, Math.min(1, high))];
}

/** A share's variance for sizing a run, at Wilson's midpoint, so 4 of 4 is not read as no spread. */
function shareSpread(p: number, n: number): number {
  const mid = (p * n + Z_INTERVAL ** 2 / 2) / (n + Z_INTERVAL ** 2);
  return mid * (1 - mid);
}

/** Two loose sides as a `Compared`: the interval, the floor, then the sizes that would tell. */
function loose(before: Side, after: Side, grow: Grow): Compared {
  const [n1, n2] = [before.n, after.n];
  const diff = after.value - before.value;
  const share = before.share === true && after.share === true;
  let [low, high]: [number | null, number | null] = [null, null];
  if (n1 >= 2 && n2 >= 2) {
    if (share) {
      // Newcombe's interval for a difference of shares, from Wilson's interval of each.
      const [l1, u1] = wilson(before.value, n1);
      const [l2, u2] = wilson(after.value, n2);
      low = diff - Math.hypot(after.value - l2, u1 - before.value);
      high = diff + Math.hypot(u2 - after.value, before.value - l1);
    } else {
      const se = Math.sqrt(before.variance / n1 + after.variance / n2);
      const reach = se === 0 ? 0 : tQuantile(0.975, Math.min(n1, n2) - 1) * se;
      [low, high] = [diff - reach, diff + reach];
    }
  }
  const off = low !== null && high !== null && (low > 0 || high < 0);
  const verdict: Verdict = !enough(n1, n2) ? "too few" : off ? "moved" : "noise";
  const base = {
    paired: false,
    share,
    n: [n1, n2] as [number, number],
    mean: [before.value, after.value] as [number, number],
    diff,
    low,
    high,
    verdict,
  };
  if (verdict === "moved") return { ...base, need: [n1, n2] };
  if (diff === 0) return { ...base, need: null };
  // One number a side shows no spread at all, and a size named from none would be made up.
  if (n1 < 2 && n2 < 2) return { ...base, need: null };

  // A side of one number shows no spread of its own, so it is lent the other side's.
  const v1 = share ? shareSpread(before.value, n1) : n1 >= 2 ? before.variance : after.variance;
  const v2 = share ? shareSpread(after.value, n2) : n2 >= 2 ? after.variance : v1;
  const sizes = (size: number): [number, number] => [
    grow === "after" ? n1 : Math.max(n1, size),
    Math.max(n2, size),
  ];
  const tells = (size: number): boolean => {
    const [m1, m2] = sizes(size);
    if (!enough(m1, m2)) return false;
    const spread = v1 / m1 + v2 / m2;
    if (spread === 0) return true;
    const df = Math.min(m1, m2) - 1;
    if (!share) return (tQuantile(0.975, df) + tQuantile(0.8, df)) ** 2 * spread <= diff * diff;
    // A share moves in steps of one run, which the interval allows for and so must this.
    const clear = Math.abs(diff) - (1 / m1 + 1 / m2) / 2;
    return clear > 0 && (Z_INTERVAL + Z_POWER) ** 2 * spread <= clear * clear;
  };
  // More runs only ever narrow the interval, so the first size that tells is found by halving.
  let short = grow === "after" ? n2 : Math.min(n1, n2);
  let long = Math.max(short, 1) * 2;
  while (!tells(long)) {
    if (long >= REACH) return { ...base, need: null };
    [short, long] = [long, long * 2];
  }
  while (long - short > 1) {
    const mid = Math.floor((short + long) / 2);
    if (tells(mid)) long = mid;
    else short = mid;
  }
  return { ...base, need: sizes(long) };
}

/**
 * Two loose sets, of any sizes: the runs of one arm and of another, a column before a
 * date and since it. `grow` is "after" when only the second set can still take runs.
 */
export function compare(before: number[], after: number[], grow: Grow = "both"): Compared {
  if (before.length === 0 || after.length === 0) throw new Error("a set holds no number");
  const side = (xs: number[]): Side => {
    const m = mean(xs);
    const share = xs.every((x) => x === 0 || x === 1);
    return { n: xs.length, value: m, variance: variance(xs, m), share };
  };
  return loose(side(before), side(after), grow);
}

/**
 * Two sets of [a, b] whose measure is the ratio of their sums, Σa/Σb, as a log's --ratio
 * is. Each unit's pull on the ratio stands in for it, so the same reading applies. Null
 * when a side's b sum to nothing.
 */
export function compareRatio(
  before: [number, number][],
  after: [number, number][],
  grow: Grow = "both",
): Compared | null {
  const side = (units: [number, number][]): Side | null => {
    const total = sum(units.map(([, b]) => b));
    if (units.length === 0 || total === 0) return null;
    const ratio = sum(units.map(([a]) => a)) / total;
    const pulls = units.map(([a, b]) => ((a - ratio * b) * units.length) / total);
    return { n: units.length, value: ratio, variance: variance(pulls, 0) };
  };
  const [one, two] = [side(before), side(after)];
  return one && two ? loose(one, two, grow) : null;
}

/**
 * One pair per case, `before[i]` and `after[i]` the same case measured twice: the mean
 * of the differences and the bootstrap interval `boot` gives them.
 */
export function comparePaired(before: number[], after: number[]): Compared {
  const n = before.length;
  if (n === 0 || n !== after.length) throw new Error("pairs want two sets of one size, not empty");
  const deltas = after.map((x, i) => x - before[i]!);
  const [diff, low, high] = boot(deltas);
  const off = low > 0 || high < 0;
  const verdict: Verdict = n < PAIRS_FLOOR ? "too few" : off ? "moved" : "noise";
  const base = {
    paired: true,
    share: false,
    n: [n, n] as [number, number],
    mean: [sum(before) / n, sum(after) / n] as [number, number],
    diff,
    low,
    high,
    verdict,
  };
  if (verdict === "moved") return { ...base, need: [n, n] };
  if (diff === 0) return { ...base, need: null };
  const spread = n < 2 ? 0 : variance(deltas, diff);
  const told = Math.ceil(((Z_INTERVAL + Z_POWER) ** 2 * spread) / (diff * diff));
  // Pairs that read noise have not told it, whatever the spread says they should have.
  const pairs = Math.max(PAIRS_FLOOR, n + 1, told);
  return { ...base, need: pairs > REACH ? null : [pairs, pairs] };
}

/**
 * The digits after the point an answer is printed with, 0 to 6: two figures of the half
 * of its interval, and one more at most when the difference is smaller than that, so a
 * difference is not rounded away and one lost in its interval is not spelled out.
 */
export function places(c: Compared): number {
  const figures = (x: number): number => 1 - Math.floor(Math.log10(x));
  const half = c.low === null || c.high === null ? 0 : (c.high - c.low) / 2;
  const diff = Math.abs(c.diff);
  const scale = Math.max(...c.mean.map(Math.abs));
  const digits =
    half > 0 && diff > 0
      ? Math.max(figures(half), Math.min(figures(diff), figures(half) + 1))
      : half > 0 || diff > 0
        ? figures(half || diff)
        : scale > 0 && Number.isFinite(scale)
          ? figures(scale)
          : 2;
  return Math.min(6, Math.max(0, digits));
}

/** A number with its sign, a zero as `+0`. */
export function signed(x: number, digits: number): string {
  const s = fixed(x, digits);
  return s.startsWith("-") && Number(s) !== 0 ? s : `+${s.replace("-", "")}`;
}

/** `-4.4 [-6.2,-2.6]`: the difference and its interval, the difference alone when there is none. */
export function interval(c: Compared, digits = places(c)): string {
  const diff = signed(c.diff, digits);
  return c.low === null || c.high === null
    ? diff
    : `${diff} [${signed(c.low, digits)},${signed(c.high, digits)}]`;
}

/** How many more each side would take, before then after, or null when no size would tell. */
export const more = (c: Compared): [number, number] | null =>
  c.need && [c.need[0] - c.n[0], c.need[1] - c.n[1]];

/**
 * The third answer in words, to follow the verdict and the interval: nothing when the
 * difference is told, else what it would take. `runs` names what a loose set is made of.
 */
export function still(c: Compared, runs = "run"): string {
  if (c.verdict === "moved") return "";
  const unit = c.paired ? "pair" : runs;
  if (c.diff === 0)
    return `; the ${c.share ? "shares" : "means"} are equal, so no number of ${unit}s tells them apart`;
  if (!c.paired && c.n[0] < 2 && c.n[1] < 2)
    return `; neither side shows a spread to size by, and ${SIDE_FLOOR} a side is the least that tells anything`;
  const extra = more(c);
  if (extra === null || c.need === null)
    return `; no number of ${unit}s within reach would tell a difference this size`;
  const size = "would tell a difference this size";
  if (c.paired) return `; about ${c.need[0]} pairs ${size}, ${extra[0]} more`;
  const [m1, m2] = extra;
  // Sizes that differ mean one side is already past what it takes, so only the other grows.
  if (c.need[0] !== c.need[1])
    return m1 > 0
      ? `; about ${c.need[0]} ${unit}s before ${size}, ${m1} more`
      : `; about ${c.need[1]} ${unit}s after ${size}, ${m2} more`;
  const each =
    m1 > 0 && m2 > 0
      ? m1 === m2
        ? `${m1} more each`
        : `${m1} and ${m2} more`
      : m1 > 0
        ? `${m1} more before`
        : `${m2} more after`;
  return `; about ${c.need[0]} a side ${size}, ${each}`;
}
