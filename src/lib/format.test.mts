// format.test.mts: every number printer against what Python printed for the same literal.

import assert from "node:assert/strict";
import { test } from "node:test";
import { fixed, general, mean, median, repr, roundHalfEven, sum } from "./format.mts";

// Each expectation is python3's output for the same literal: format(x, f".{d}f").
const FIXED: [number, number, string][] = [
  [0.5, 0, "0"],
  [1.5, 0, "2"],
  [2.5, 0, "2"],
  [-2.5, 0, "-2"],
  [12.25, 1, "12.2"],
  [0.125, 2, "0.12"],
  [2.675, 2, "2.67"],
  [1.005, 2, "1.00"],
  [-0.001, 2, "-0.00"],
  [-0.0, 1, "-0.0"],
  [0.0, 3, "0.000"],
  [12.0, 0, "12"],
  [1e23, 2, "99999999999999991611392.00"],
  [5e-324, 3, "0.000"],
  [123456.789, 4, "123456.7890"],
  [2 / 3, 10, "0.6666666667"],
  [-1.25, 1, "-1.2"],
  [0.045, 2, "0.04"],
];

test("fixed prints what Python's .Nf prints", () => {
  for (const [x, d, want] of FIXED) assert.equal(fixed(x, d), want, `fixed(${x}, ${d})`);
});

test("fixed spells what has no digits as Python does, and refuses a negative digit count", () => {
  assert.equal(fixed(Infinity, 2), "inf");
  assert.equal(fixed(-Infinity, 2), "-inf");
  assert.equal(fixed(NaN, 2), "nan");
  assert.throws(() => fixed(1, -1), RangeError);
});

// Each expectation is python3's output for the same literal: round(x, d), and
// float(round(x)) for d = 0, since round(x) is an int there and an int has no -0.
const ROUND: [number, number, number][] = [
  [0.5, 0, 0.0],
  [1.5, 0, 2.0],
  [2.5, 0, 2.0],
  [3.5, 0, 4.0],
  [-2.5, 0, -2.0],
  [-0.4, 0, 0.0],
  [12.25, 1, 12.2],
  [0.125, 2, 0.12],
  [2.675, 2, 2.67],
  [1.005, 2, 1.0],
  [-0.001, 2, -0.0],
  [0.0, 2, 0.0],
  [1e300, 2, 1e300],
  [1234.5, -2, 1200.0],
  [1250.0, -2, 1200.0],
  [5e-324, 3, 0.0],
  [2 / 3, 5, 0.66667],
];

test("roundHalfEven gives what Python's round gives, -0 included", () => {
  for (const [x, d, want] of ROUND)
    assert.equal(roundHalfEven(x, d), want, `roundHalfEven(${x}, ${d})`);
  assert.equal(roundHalfEven(2.5), 2, "digits default to 0");
});

// Each expectation is python3's output for the same literal: format(x, "g").
const GENERAL: [number, string][] = [
  [113, "113"],
  [0.5, "0.5"],
  [2 / 3, "0.666667"],
  [98082931, "9.80829e+07"],
  [0.00001, "1e-05"],
  [0.0, "0"],
  [-0.0, "-0"],
  [-2.5, "-2.5"],
  [1e300, "1e+300"],
  [5e-324, "4.94066e-324"],
  [999999.5, "1e+06"],
  [123456.5, "123456"],
  [0.0001, "0.0001"],
  [0.000123456789, "0.000123457"],
  [1234567.0, "1.23457e+06"],
  [100000.0, "100000"],
  [1e16, "1e+16"],
  [-0.000012345, "-1.2345e-05"],
];

test("general prints what Python's g prints", () => {
  for (const [x, want] of GENERAL) assert.equal(general(x), want, `general(${x})`);
});

// python3: statistics.mean and statistics.median on the same lists.
test("mean is the exact mean, rounded once, and an empty list throws", () => {
  assert.equal(mean([0.1, 0.2, 0.3]), 0.2);
  assert.equal(mean([1e16, 1.0, -1e16]), 0.3333333333333333);
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  // The exact sum spans over a thousand bits when a zero or a wide range is in the list.
  assert.equal(mean([0, 1, 2]), 1);
  assert.equal(mean([5, 0]), 2.5);
  assert.equal(mean([1e300, 1e-300]), 5e299);
  assert.equal(mean(Array.from({ length: 1_000_000 }, (_, i) => i)), 499999.5);
  assert.equal(mean([1e308, 1e308, -Infinity]), -Infinity);
  assert.throws(() => mean([]), Error);
});

test("median is the middle value, or the two middle values' float mean, and an empty list throws", () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([7]), 7);
  assert.equal(median([1, 3, 2, 4]), 2.5);
  assert.equal(median([0.1, 0.2]), 0.15000000000000002);
  assert.throws(() => median([]), Error);
});

// Each expectation is python3's output for the same literal: repr(x).
const REPR: [number, string][] = [
  [0.1, "0.1"],
  [4.7, "4.7"],
  [7.0, "7.0"],
  [1e-5, "1e-05"],
  [0.0001, "0.0001"],
  [1.5e-7, "1.5e-07"],
  [1e16, "1e+16"],
  [9999999999999998.0, "9999999999999998.0"],
  [1e22, "1e+22"],
  [123456789012345.6, "123456789012345.6"],
  [-2.5, "-2.5"],
  [5e-324, "5e-324"],
  [-0.0, "-0.0"],
  [Infinity, "inf"],
  [NaN, "nan"],
];

test("repr prints what Python's repr prints for a float", () => {
  for (const [x, want] of REPR) assert.equal(repr(x), want, `repr(${x})`);
});

// Each expectation is python3's sum() of the same list; the first three differ from a
// plain loop of +, which gives 0.9999999999999999, 0.6000000000000001 and 1.0.
const SUM: [number[], number][] = [
  [Array.from({ length: 10 }, () => 0.1), 1.0],
  [[0.1, 0.2, 0.3], 0.6],
  [[1e100, 1.0, -1e100, 1.0], 2.0],
  [[1.1, 2.2, 3.3], 6.6],
  [[0.5, 2, 0.25], 2.75],
  [[-0.0], 0.0],
  [[], 0],
];

test("sum is Python's compensated sum, and a lone -0.0 sums to 0.0 as it does there", () => {
  for (const [xs, want] of SUM) assert.equal(sum(xs), want, `sum(${JSON.stringify(xs)})`);
  assert.ok(Object.is(sum([-0.0]), 0));
});
