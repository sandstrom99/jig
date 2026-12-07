// stats.test.mts: the comparator on sets whose answer can be reasoned out by hand, the
// truth where the truth is known. How often an interval holds a planted difference over
// thousands of draws is too slow for the gate; docs/design.md §12 has those counts and
// the day they were made.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type Compared,
  compare,
  comparePaired,
  compareRatio,
  enough,
  interval,
  more,
  places,
  signed,
  still,
  tQuantile,
} from "./stats.mts";

/** Twelve numbers with a spread of about 2, and no pattern a test leans on. */
const TWELVE = [7, 9, 6, 8, 10, 7, 5, 9, 8, 6, 11, 8];
const plus = (xs: number[], d: number): number[] => xs.map((x) => x + d);
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

describe("Student's t, as the tables print it", () => {
  test("the end of a 95% interval", () => {
    const table: [number, number][] = [
      [1, 12.7062],
      [2, 4.3027],
      [5, 2.5706],
      [10, 2.2281],
      [30, 2.0423],
      [120, 1.9799],
    ];
    for (const [df, want] of table)
      assert.ok(Math.abs(tQuantile(0.975, df) - want) < 5e-5, `df ${df}`);
  });

  test("the 4 in 5, and the normal it comes to", () => {
    assert.ok(Math.abs(tQuantile(0.8, 1) - 1.3764) < 5e-5);
    assert.ok(Math.abs(tQuantile(0.8, 10) - 0.8791) < 5e-5);
    assert.ok(Math.abs(tQuantile(0.975, 1e9) - 1.959964) < 1e-6);
  });

  test("it has no step where the fraction hands over to the expansion", () => {
    assert.ok(Math.abs(tQuantile(0.975, 1000) - tQuantile(0.975, 1000.5)) < 1e-5);
    assert.ok(Math.abs(tQuantile(0.8, 1000) - tQuantile(0.8, 1000.5)) < 1e-5);
  });
});

describe("the floor", () => {
  test("two loose sets tell nothing until they can be dealt 40 ways", () => {
    const sizes: [number, number, boolean][] = [
      [2, 2, false],
      [3, 3, false],
      [2, 7, false],
      [3, 4, false],
      [4, 4, true],
      [3, 5, true],
      [2, 8, true],
      [1, 60, false],
    ];
    for (const [a, b, want] of sizes) {
      assert.equal(enough(a, b), want, `${a} and ${b}`);
      assert.equal(enough(b, a), want, `${b} and ${a}`);
    }
  });

  test("two runs a side read too few whatever they are", () => {
    for (const after of [
      [11, 11],
      [0, 0],
      [-400, 9000],
    ])
      assert.equal(compare([11, 11], after).verdict, "too few");
    // Even apart with no spread at all, three against three could be chance 1 time in 10.
    const apart = compare([5, 5, 5], [3, 3, 3]);
    assert.deepEqual(
      [apart.verdict, apart.low, apart.high, apart.need],
      ["too few", -2, -2, [4, 4]],
    );
  });

  test("five pairs read too few, and six that all moved read moved", () => {
    const five = comparePaired([1, 1, 1, 1, 1], [0, 0, 0, 0, 0]);
    assert.deepEqual([five.verdict, five.need], ["too few", [6, 6]]);
    assert.equal(comparePaired([1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0]).verdict, "moved");
  });
});

describe("two loose sets", () => {
  test("a set against itself is a difference of none, never moved, with no count to wait for", () => {
    const c = compare(TWELVE, TWELVE);
    assert.equal(c.diff, 0);
    assert.equal(c.verdict, "noise");
    assert.ok(c.low! < 0 && c.high! > 0 && near(c.low!, -c.high!));
    assert.equal(c.need, null);
    assert.equal(more(c), null);
  });

  test("a planted difference reads moved, with its size inside the interval", () => {
    for (const d of [6, -6, 2.5]) {
      const c = compare(TWELVE, plus(TWELVE, d));
      assert.ok(near(c.diff, d));
      assert.equal(c.verdict, "moved");
      assert.ok(c.low! < d && d < c.high!);
      assert.deepEqual(c.need, [12, 12]);
      assert.deepEqual(more(c), [0, 0]);
    }
  });

  test("the interval is the difference, give or take t times the standard error", () => {
    // Variances 2.5 and 10 over 5 each: se² 2.5, read at 5 less one degrees of freedom.
    const c = compare([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]);
    assert.ok(near(c.diff, 3));
    const half = tQuantile(0.975, 4) * Math.sqrt(2.5);
    assert.ok(near(c.high! - c.diff, half) && near(c.diff - c.low!, half));
    assert.deepEqual(c.mean, [3, 6]);
    assert.deepEqual(c.n, [5, 5]);
    assert.equal(c.share, false);
  });

  test("the smaller side sets the degrees of freedom, however large the other", () => {
    // Two runs that agree lend no certainty: 2 against 10 is read at one degree of freedom.
    const c = compare([11, 11], [8, 5, 8, 9, 5, 3, 5, 4, 8, 11]);
    assert.deepEqual([c.verdict, c.n], ["noise", [2, 10]]);
    const half = tQuantile(0.975, 1) * Math.sqrt(6.488888888888889 / 10);
    assert.ok(near(c.diff, -4.4) && near(c.high! - c.diff, half));
    // A third run on the side of two, no further from the others, would tell it.
    assert.deepEqual(c.need, [3, 10]);
    assert.equal(compare([11, 11, 11], [8, 5, 8, 9, 5, 3, 5, 4, 8, 11]).verdict, "moved");
  });

  test("a side of one number shows no interval", () => {
    const one = compare([3], [4, 5, 6, 7]);
    assert.deepEqual([one.verdict, one.low, one.high], ["too few", null, null]);
  });

  test("one number a side shows no spread, so no size is named from it", () => {
    const c = compare([5], [7]);
    assert.deepEqual([c.verdict, c.low, c.need], ["too few", null, null]);
    assert.equal(
      still(c),
      "; neither side shows a spread to size by, and 4 a side is the least that tells anything",
    );
    // A yes against a no is one number a side as well.
    assert.equal(compare([0], [1]).need, null);
    // A side of several still lends the side of one its spread.
    assert.deepEqual(compare([5], [7, 8, 9]).need, [4, 4]);
  });

  test("a difference lost in the spread names sizes that then tell it", () => {
    const [a, b] = [TWELVE.slice(0, 4), plus(TWELVE.slice(0, 4), 1)];
    const small = compare(a, b);
    assert.equal(small.verdict, "noise");
    const [n1, n2] = small.need!;
    assert.ok(n1 === n2 && n1 > 4);
    // The same four numbers over and over keep the mean and, near enough, the spread.
    const grown = (xs: number[], n: number): number[] =>
      Array.from({ length: n }, (_, i) => xs[i % 4]!);
    assert.equal(compare(grown(a, n1), grown(b, n2)).verdict, "moved");
    assert.deepEqual(more(small), [n1 - 4, n2 - 4]);
  });

  test("when only the second set can grow, the first keeps its size, and may be too small ever to tell", () => {
    const before = [7, 9, 6, 8, 10, 7, 5, 9, 8, 6, 11, 8, 7, 9, 6, 8, 10, 7, 5, 9, 8, 6, 11, 8];
    const c = compare(before, [10, 9, 11, 8], "after");
    assert.equal(c.need![0], 24);
    assert.ok(c.need![1] >= 4);
    const never = compare([7, 9, 6], [8, 9, 7, 8], "after");
    assert.deepEqual([never.verdict, never.need], ["too few", null]);
  });

  test("an empty set is refused", () => {
    assert.throws(() => compare([], [1]), /holds no number/);
  });
});

describe("two sets of yes and no", () => {
  const yes = (k: number, n: number): number[] => Array.from({ length: n }, (_, i) => +(i < k));

  test("nothing but 0 and 1 on both sides is two shares, and anything else is not", () => {
    assert.equal(compare(yes(3, 4), yes(1, 4)).share, true);
    assert.equal(compare(yes(3, 4), [0, 1, 2, 1]).share, false);
    assert.equal(compare([0.5, 1], [0, 1]).share, false);
  });

  test("four yeses of four are not a certainty", () => {
    // Read as a mean, the four show no spread and 21 of 30 against them would be a move.
    const c = compare(yes(21, 30), yes(4, 4));
    assert.equal(c.verdict, "noise");
    assert.ok(near(c.diff, 0.3) && c.low! < 0 && c.high! > 0.3 && c.high! <= 0.7 + 1e-12);
  });

  test("the interval stays inside what two shares can differ by", () => {
    const all = compare(yes(0, 4), yes(4, 4));
    assert.deepEqual([all.verdict, all.diff, all.high], ["moved", 1, 1]);
    assert.ok(all.low! > 0 && all.low! < 0.5);
    const none = compare(yes(4, 4), yes(0, 4));
    assert.ok(near(none.low!, -1) && near(none.high!, -all.low!));
  });

  test("it is the same read from either side", () => {
    const [c, d] = [compare(yes(7, 10), yes(4, 10)), compare(yes(4, 10), yes(7, 10))];
    assert.ok(near(c.low!, -d.high!) && near(c.high!, -d.low!));
    // And the same when every yes is called a no.
    const e = compare(yes(3, 10), yes(6, 10));
    assert.ok(near(e.low!, -c.high!) && near(e.high!, -c.low!));
  });

  test("a share that reads noise names sizes that then tell it", () => {
    const c = compare(yes(7, 10), yes(4, 10));
    assert.equal(c.verdict, "noise");
    const [n1, n2] = c.need!;
    assert.ok(n1 === n2 && n1 > 10);
    assert.equal(compare(yes(0.7 * 50, 50), yes(0.4 * 50, 50)).verdict, "moved");
    // Only the second side growing takes more, and four yeses still count for some spread.
    const split = compare(yes(21, 30), yes(4, 4), "after");
    assert.equal(split.need![0], 30);
    assert.ok(split.need![1] > 20);
  });
});

describe("pairs", () => {
  test("the interval is Student's t on the differences, at pairs less one", () => {
    // Differences 1 to 6: mean 3.5, variance 3.5, and t at five degrees is 2.5706.
    const c = comparePaired([10, 20, 30, 40, 50, 60], [11, 22, 33, 44, 55, 66]);
    const reach = tQuantile(0.975, 5) * Math.sqrt(3.5 / 6);
    assert.ok(near(c.diff, 3.5) && near(c.low!, 3.5 - reach) && near(c.high!, 3.5 + reach));
    assert.ok(Math.abs(reach - 1.9633) < 1e-4);
    assert.deepEqual([c.paired, c.n, c.verdict], [true, [6, 6], "moved"]);
  });

  test("the order of the pairs changes nothing", () => {
    const before = [0.2, 0.9, 0.4, 1, 0.3, 0.8, 0.5];
    const after = [0.4, 0.8, 0.8, 1, 0.6, 0.6, 0.6];
    const [c, r] = [
      comparePaired(before, after),
      comparePaired([...before].reverse(), [...after].reverse()),
    ];
    assert.ok(near(c.low!, r.low!) && near(c.high!, r.high!));
    assert.ok(c.low! < c.diff && c.diff < c.high!);
  });

  test("of six phrases, three that drop read noise and four read moved", () => {
    const six = [1, 1, 1, 1, 1, 1];
    assert.equal(comparePaired(six, [0, 0, 0, 1, 1, 1]).verdict, "noise");
    assert.equal(comparePaired(six, [0, 0, 0, 0, 1, 1]).verdict, "moved");
    // Two lost whole and one lost two runs of three: the interval holds zero.
    const drop = comparePaired(six, [0, 0, 1 / 3, 1, 1, 1]);
    assert.equal(interval(drop), "-0.44 [-0.97,+0.08]");
    assert.deepEqual([drop.verdict, drop.need], ["noise", [13, 13]]);
  });

  test("one pair shows no spread: no interval, and no size named from it", () => {
    const c = comparePaired([5], [7]);
    assert.deepEqual([c.verdict, c.low, c.high, c.need], ["too few", null, null, null]);
    assert.equal(
      still(c),
      "; one pair shows no spread to size by, and 6 pairs are the least that tell anything",
    );
  });

  test("every pair moved alike is an interval of no width, and moved", () => {
    const c = comparePaired(TWELVE, plus(TWELVE, 2.5));
    assert.deepEqual([c.diff, c.low, c.high, c.verdict], [2.5, 2.5, 2.5, "moved"]);
  });

  test("a set against itself has nothing to tell", () => {
    const c = comparePaired(TWELVE, TWELVE);
    assert.deepEqual([c.diff, c.verdict, c.need], [0, "noise", null]);
  });

  test("pairs that read noise need more than they are, by the spread of their differences", () => {
    const before = [1, 1, 1, 1, 1, 1];
    const c = comparePaired(before, [1, 1, 0, 1, 1, 1]);
    assert.equal(c.verdict, "noise");
    // Differences of mean -1/6 and variance 1/6: the first number of pairs that is six
    // times the square of t's two quantiles at that many less one, 8.17 at 49 degrees.
    assert.deepEqual(c.need, [50, 50]);
    assert.ok((tQuantile(0.975, 49) + tQuantile(0.8, 49)) ** 2 * 6 <= 50);
    assert.ok((tQuantile(0.975, 48) + tQuantile(0.8, 48)) ** 2 * 6 > 49);
  });

  test("two sizes, or none, are refused", () => {
    assert.throws(() => comparePaired([1, 2], [1]), /one size/);
    assert.throws(() => comparePaired([], []), /one size/);
  });
});

describe("a ratio of sums", () => {
  test("over ones it is the mean, and reads as the mean does", () => {
    const ones = (xs: number[]): [number, number][] => xs.map((x) => [x, 1]);
    const [a, b] = [TWELVE, plus(TWELVE, 1.5)];
    const [r, m] = [compareRatio(ones(a), ones(b))!, compare(a, b)];
    for (const key of ["diff", "low", "high"] as const) assert.ok(near(r[key]!, m[key]!), key);
    assert.deepEqual([r.verdict, r.n], [m.verdict, m.n]);
  });

  test("it is the sums' ratio, not the mean of each row's", () => {
    const c = compareRatio(
      [
        [1, 2],
        [9, 10],
      ],
      [
        [2, 2],
        [10, 10],
      ],
    )!;
    assert.ok(near(c.mean[0], 10 / 12) && near(c.mean[1], 1));
  });

  test("a side whose second sums to nothing has no ratio", () => {
    assert.equal(compareRatio([[1, 0]], [[1, 2]]), null);
    assert.equal(compareRatio([], [[1, 2]]), null);
  });
});

describe("the answer in words", () => {
  const of = (c: Compared): string => `${c.verdict}  ${interval(c)}${still(c)}`;

  test("moved is the difference and its interval and nothing after", () => {
    assert.equal(
      of(compare([41, 38, 44, 40, 39, 43], [31, 35, 29, 33, 30, 34])),
      "moved  -8.8 [-12.3,-5.4]",
    );
    assert.equal(of(compare([1, 1, 1, 1], [0, 0, 0, 0])), "moved  -1.00 [-1.00,-0.15]");
  });

  test("anything else says what it would take", () => {
    assert.equal(
      of(compare([8, 5], [8, 11])),
      "too few  +3.0 [-24.0,+30.0]; about 10 a side would tell a difference this size, 8 more each",
    );
    assert.equal(
      of(compare([3], [4, 5])),
      "too few  +1.5; about 6 a side would tell a difference this size, 5 and 4 more",
    );
    assert.equal(
      of(compare([7, 9, 6, 8, 10, 7, 5, 9], [8, 9])),
      "noise  +0.88 [-9.01,+10.76]; about 37 a side would tell a difference this size, 29 and 35 more",
    );
    assert.equal(
      of(comparePaired([1, 1, 1, 1, 1, 1], [1, 1, 0, 1, 1, 1])),
      "noise  -0.17 [-0.60,+0.26]; about 50 pairs would tell a difference this size, 44 more",
    );
    // A side already past the size that tells stays as it is, and only the other is named.
    assert.equal(
      of(compare([11, 11], [8, 5, 8, 9, 5, 3, 5, 4, 8, 11])),
      "noise  -4.4 [-14.6,+5.8]; about 3 runs before would tell a difference this size, 1 more",
    );
    const yes = (k: number, n: number): number[] => Array.from({ length: n }, (_, i) => +(i < k));
    assert.equal(
      of(compare(yes(21, 30), yes(4, 4), "after")),
      "noise  +0.30 [-0.32,+0.50]; about 75 runs after would tell a difference this size, 71 more",
    );
    // Ten before are too few for any number after to tell three in ten.
    assert.match(of(compare(yes(7, 10), yes(4, 4), "after")), /; no number of runs within reach/);
    assert.match(
      of(compare(TWELVE, TWELVE)),
      /; the means are equal, so no number of runs tells them apart$/,
    );
    assert.match(of(comparePaired(TWELVE, TWELVE)), /no number of pairs tells them apart$/);
  });

  test("the digits show two figures of the interval, and one more for a smaller difference", () => {
    assert.equal(places(compare([11, 11], [8, 5])), 1);
    assert.equal(interval(compare([11, 11], [8, 5])), "-4.5 [-23.6,+14.6]");
    // A difference lost in its interval is not spelled out to its own two figures.
    assert.equal(interval(compare([5, 3], [5, 4])), "+0.5 [-13.7,+14.7]");
    // An interval far narrower than the difference keeps its own figures.
    assert.equal(
      interval(compare([10, 10.01, 10, 10.01], [14, 14.01, 14, 14.01])),
      "+4.000 [+3.987,+4.013]",
    );
    assert.equal(places(compare([1000, 3000, 2000, 4000], [9000, 7000, 8000, 6000])), 0);
    assert.equal(places(comparePaired([0.5, 0.5], [0.5, 0.5])), 2);
  });

  test("a sign on every number, and a zero is +0", () => {
    assert.deepEqual(
      [signed(1.25, 1), signed(-1.25, 1), signed(-0.001, 2)],
      ["+1.2", "-1.2", "+0.00"],
    );
  });
});
