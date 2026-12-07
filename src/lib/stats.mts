// stats.mts: the paired difference a measure reports, with the interval that says whether it is noise.
//
//   import { boot } from "../lib/stats.mts";
//   const [mean, low, high] = boot(deltas);
//
// `boot(deltas)` takes one difference per case, a variant's number less the baseline's on
// the same case, and answers their mean and its 95% bootstrap interval from 5000
// resamples of the cases. The draws come from a seeded generator, so the same differences
// give the same interval on every run. An interval that spans zero is noise. It moved
// here from `jig eval`, which had it alone until `jig fires` compared two results the
// same way.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { sum } from "./format.mts";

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
