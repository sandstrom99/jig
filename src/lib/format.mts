// format.mts: numbers printed the way Python prints them, so a ported verb's output diffs clean against the script it replaces.
//
//   import { fixed, general, mean, median, repr, roundHalfEven, sum } from "../lib/format.mts";
//   fixed(12.25, 1)   // "12.2", as format(12.25, ".1f")
//
// The verbs that follow port Python scripts whose text output other skills read, and the
// proof that a port is equivalent is a byte-for-byte diff of that output. Python rounds
// half to even on the exact binary value of a float; JavaScript's toFixed rounds a tie
// up, so `12.25` prints `12.2` there and `12.3` here. Every rounding below is done on the
// exact value, with BigInt, so a tie is a tie only when the double really sits on it.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

/** A finite, non-negative double as exactly `m * 2^e`. */
function exact(a: number): { m: bigint; e: number } {
  // Zero has no magnitude to place: decoded as a subnormal it would carry e = -1074 and
  // drag a sum's common base down by a thousand bits.
  if (a === 0) return { m: 0n, e: 0 };
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, a);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  // A subnormal has no implicit leading bit and the smallest exponent.
  if (biased === 0) return { m: frac, e: -1074 };
  return { m: frac | (1n << 52n), e: biased - 1075 };
}

/** `m * 2^e * 10^d`, rounded to an integer half to even. */
function scaledRound({ m, e }: { m: bigint; e: number }, d: number): bigint {
  let num = m;
  let den = 1n;
  if (e >= 0) num <<= BigInt(e);
  else den <<= BigInt(-e);
  if (d >= 0) num *= 10n ** BigInt(d);
  else den *= 10n ** BigInt(-d);
  const q = num / den;
  const twice = (num % den) * 2n;
  return twice > den || (twice === den && q % 2n === 1n) ? q + 1n : q;
}

/** Python's spelling of a value with no digits: `inf`, `-inf`, `nan`. */
const nonFinite = (x: number): string => (Number.isNaN(x) ? "nan" : x > 0 ? "inf" : "-inf");

/** Python keeps the sign of a negative that rounds to zero, and of `-0.0`. */
const negative = (x: number): boolean => x < 0 || Object.is(x, -0);

/** `q` as a decimal with `d` digits after the point, none and no point when `d` is 0. */
function pointed(q: bigint, d: number): string {
  if (d === 0) return q.toString();
  const s = q.toString().padStart(d + 1, "0");
  return `${s.slice(0, -d)}.${s.slice(-d)}`;
}

/** Python `format(x, f".{digits}f")`. */
export function fixed(x: number, digits: number): string {
  if (!Number.isInteger(digits) || digits < 0)
    throw new RangeError(`digits is a whole number from 0, not ${digits}`);
  if (!Number.isFinite(x)) return nonFinite(x);
  const body = pointed(scaledRound(exact(Math.abs(x)), digits), digits);
  return negative(x) ? `-${body}` : body;
}

/** Python `round(x)` and `round(x, n)`; `round(x)` is an int there, so it never gives -0. */
export function roundHalfEven(x: number, digits = 0): number {
  if (!Number.isInteger(digits)) throw new RangeError(`digits is a whole number, not ${digits}`);
  if (!Number.isFinite(x)) return x;
  const q = scaledRound(exact(Math.abs(x)), digits);
  const magnitude = Number(digits >= 0 ? pointed(q, digits) : q.toString() + "0".repeat(-digits));
  if (digits === 0) return negative(x) ? -magnitude + 0 : magnitude;
  return negative(x) ? -magnitude : magnitude;
}

/** Strips the zeros a fraction ends in, and the point when nothing is left after it. */
const trimmed = (s: string): string => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);

/** Python `format(x, "g")`, and `format(x, f".{precision}g")`. */
export function general(x: number, precision = 6): string {
  if (!Number.isFinite(x)) return nonFinite(x);
  const sign = negative(x) ? "-" : "";
  if (x === 0) return `${sign}0`;
  const p = Math.max(1, precision);
  const value = exact(Math.abs(x));
  // The exponent is the one after rounding to p digits, so 999999.5 is 1e+06. log10 is
  // only the first guess; the exact digits decide.
  let exp = Math.floor(Math.log10(Math.abs(x)));
  let q = scaledRound(value, p - 1 - exp);
  const low = 10n ** BigInt(p - 1);
  const high = 10n ** BigInt(p);
  while (q >= high || q < low) {
    exp += q >= high ? 1 : -1;
    q = scaledRound(value, p - 1 - exp);
  }
  if (exp < -4 || exp >= p) {
    const digits = q.toString();
    const mantissa = trimmed(p > 1 ? `${digits[0]}.${digits.slice(1)}` : digits);
    const e = `${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
    return `${sign}${mantissa}e${e}`;
  }
  return `${sign}${trimmed(pointed(q, p - 1 - exp))}`;
}

/** `num / den * 2^exp2`, correctly rounded to a double; `den` is positive. */
function toDouble(num: bigint, den: bigint, exp2: number): number {
  if (num === 0n) return 0;
  const neg = num < 0n;
  let abs = neg ? -num : num;
  // Bring the quotient to about 66 bits either way: up when it is small, down with a
  // sticky bit when it is large, so Number() neither overflows nor rounds without the bit
  // that says something non-zero lay below. A list holding 1e300 beside 1e-300 makes the
  // exact sum span over a thousand bits.
  const shift = 66 - (abs.toString(2).length - den.toString(2).length);
  let sticky = false;
  if (shift >= 0) abs <<= BigInt(shift);
  else {
    const drop = BigInt(-shift);
    sticky = (abs & ((1n << drop) - 1n)) !== 0n;
    abs >>= drop;
  }
  let q = abs / den;
  if (sticky || abs % den !== 0n) q |= 1n;
  let v = Number(q);
  let k = exp2 - shift;
  for (; k > 1000; k -= 1000) v *= 2 ** 1000;
  for (; k < -1000; k += 1000) v *= 2 ** -1000;
  v *= 2 ** k;
  return neg ? -v : v;
}

/**
 * Python `statistics.mean`: the exact sum, divided once, rounded once. A mean below
 * 2^-1022 is rounded twice on its way into the subnormal range and may differ from
 * Python by one unit in the last place; nothing here measures quantities that small.
 */
export function mean(xs: number[]): number {
  if (xs.length === 0) throw new Error("mean requires at least one data point");
  // Python sums only the non-finite values, so a finite sum that overflows cannot meet -inf.
  const special = xs.filter((x) => !Number.isFinite(x));
  if (special.length > 0) return special.reduce((a, b) => a + b, 0) / xs.length;
  const parts = xs.map((x) => ({ neg: x < 0, ...exact(Math.abs(x)) }));
  const base = parts.reduce((min, p) => Math.min(min, p.e), Infinity);
  const sum = parts.reduce((acc, p) => {
    const term = p.m << BigInt(p.e - base);
    return p.neg ? acc - term : acc + term;
  }, 0n);
  return toDouble(sum, BigInt(xs.length), base);
}

/** Python `statistics.median`: the middle value, or the mean of the two middle values. */
export function median(xs: number[]): number {
  if (xs.length === 0) throw new Error("no median for empty data");
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // Python computes the even case as (a + b) / 2 in float arithmetic, not the exact mean.
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Python `sum` over floats, which since 3.12 carries a Neumaier compensation, so a plain loop of `+` can land a bit away. */
export function sum(xs: number[]): number {
  if (xs.length === 0) return 0;
  // Python starts from the int 0, which turns a leading -0.0 into 0.0.
  let f = xs[0]! + 0;
  let c = 0;
  for (const x of xs.slice(1)) {
    const t = f + x;
    c += Math.abs(f) >= Math.abs(x) ? f - t + x : x - t + f;
    f = t;
  }
  return c !== 0 && Number.isFinite(c) ? f + c : f;
}

/** Python `repr(x)` of a float: the shortest digits, `.0` on a whole number, an exponent from 1e16 and below 1e-4. */
export function repr(x: number): string {
  if (!Number.isFinite(x)) return nonFinite(x);
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const sign = x < 0 ? "-" : "";
  // With no argument toExponential gives the shortest digits that read back as x, as repr does.
  const [m, e] = Math.abs(x).toExponential().split("e") as [string, string];
  const digits = m.replace(".", "");
  const exp = Number(e);
  if (exp < -4 || exp >= 16) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${mantissa}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  if (exp < 0) return `${sign}0.${"0".repeat(-exp - 1)}${digits}`;
  if (digits.length <= exp + 1) return `${sign}${digits.padEnd(exp + 1, "0")}.0`;
  return `${sign}${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}`;
}
