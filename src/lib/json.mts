// json.mts: JSON written the way the Python scripts the verbs replaced wrote it, so a port's output and its state files diff clean against theirs.
//
//   import { toJson } from "../lib/json.mts";
//   toJson(new Map([["b", 1], ["1", 2]]))                                        // `{\n "b": 1,\n "1": 2\n}`
//   toJson(spec, { asciiOnly: true, sortKeys: true, floatRepr: true })     // json.dumps(spec, indent=1, sort_keys=True)
//
// `JSON.stringify` moves an integer-like key such as `1` ahead of every other key of an
// object and spells a float its own way, where Python's json.dumps keeps a dict in
// insertion order and writes a float as `repr` does. So what has to keep its order goes in
// a Map, written in its own order; a plain object is written in `Object.entries` order.
// The layout is Python's indent format: each item on its own line, `indent` spaces deeper
// per level, a `,` ending every item but the last, `": "` between key and value.
// `asciiOnly` escapes every character from U+007F up, as `ensure_ascii` does; `sortKeys`
// orders keys by code unit, as `sort_keys` does; `floatRepr` writes a number that is not
// whole through `repr`. With none of them it is `JSON.stringify(x, null, indent)` with
// Maps kept in order. It replaced the writer `jig log --json` had for its tally and the
// one `jig eval` had for its state files.
//
// No dependencies: a fresh machine has no node_modules, and the verbs still run.

import { repr } from "./format.mts";

export type JsonOpts = {
  indent?: number;
  asciiOnly?: boolean;
  sortKeys?: boolean;
  floatRepr?: boolean;
};

/** A string as JSON, every unit from U+007F up as `\uXXXX` when `asciiOnly`. */
function quoted(s: string, asciiOnly: boolean): string {
  const json = JSON.stringify(s);
  if (!asciiOnly) return json;
  return json.replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function toJson(value: unknown, opts: JsonOpts = {}): string {
  const { indent = 1, asciiOnly = false, sortKeys = false, floatRepr = false } = opts;
  const write = (v: unknown, depth: number): string => {
    const pad = (d: number): string => `\n${" ".repeat(d * indent)}`;
    if (Array.isArray(v)) {
      if (v.length === 0) return "[]";
      return `[${v.map((x) => pad(depth + 1) + write(x, depth + 1)).join(",")}${pad(depth)}]`;
    }
    let entries: [unknown, unknown][] | null =
      v instanceof Map ? [...v] : v !== null && typeof v === "object" ? Object.entries(v) : null;
    if (entries === null) {
      if (typeof v === "string") return quoted(v, asciiOnly);
      if (typeof v === "number" && floatRepr && !Number.isInteger(v)) return repr(v);
      return JSON.stringify(v) ?? "null";
    }
    if (sortKeys) {
      const key = (e: [unknown, unknown]): string => String(e[0]);
      entries = entries.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    }
    if (entries.length === 0) return "{}";
    const body = entries.map(
      ([k, x]) => `${pad(depth + 1)}${quoted(String(k), asciiOnly)}: ${write(x, depth + 1)}`,
    );
    return `{${body.join(",")}${pad(depth)}}`;
  };
  return write(value, 0);
}
