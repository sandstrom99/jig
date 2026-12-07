// stats.test.mts: the bootstrap on differences whose interval can be reasoned out by hand.

import assert from "node:assert/strict";
import { test } from "node:test";
import { boot } from "./stats.mts";

test("differences that are all alike have that mean and an interval of no width", () => {
  assert.deepEqual(boot([0, 0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(boot([-0.5, -0.5]), [-0.5, -0.5, -0.5]);
});

test("the interval holds the mean and stays inside the differences", () => {
  const deltas = [-1, -1, 0, -1 / 3, 0, -2 / 3];
  const [mean, low, high] = boot(deltas);
  assert.ok(Math.abs(mean - -0.5) < 1e-12);
  assert.ok(low <= mean && mean <= high);
  assert.ok(low >= -1 && high <= 0);
});

test("a drop on every case is an interval below zero, and a mixed one spans it", () => {
  assert.ok(boot([-1, -2 / 3, -1, -1 / 3, -1, -2 / 3])[2] < 0);
  const [, low, high] = boot([1 / 3, -1 / 3, 0, 1 / 3, -1 / 3, 0]);
  assert.ok(low < 0 && high > 0);
});

test("the draws are seeded, so the same differences give the same interval", () => {
  const deltas = [0.2, -0.1, 0.4, 0, 0.3, -0.2, 0.1];
  assert.deepEqual(boot(deltas), boot([...deltas]));
});
