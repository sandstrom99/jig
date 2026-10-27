// paths.test.mts: this checkout's root, and the machine's directories read from the env
// handed in, never from the one the test runs under.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT, binLink, configDir, installDir, stateDir } from "./paths.mts";

test("ROOT is the repository root, the directory that holds package.json and src/", () => {
  assert.ok(existsSync(join(ROOT, "package.json")), ROOT);
  assert.ok(existsSync(join(ROOT, "src", "lib", "paths.mts")), ROOT);
});

test("stateDir, configDir and installDir follow XDG_STATE_HOME, XDG_CONFIG_HOME and XDG_DATA_HOME", () => {
  const env = {
    HOME: "/h",
    XDG_STATE_HOME: "/x/state",
    XDG_CONFIG_HOME: "/x/config",
    XDG_DATA_HOME: "/x/data",
  };
  assert.equal(stateDir(env), "/x/state/jig");
  assert.equal(configDir(env), "/x/config/jig");
  assert.equal(installDir(env), "/x/data/jig");
  assert.equal(binLink(env), "/h/.local/bin/jig", "XDG does not move the bin link");
});

test("without XDG, the directories fall back under the HOME handed in", () => {
  const env = { HOME: "/h" };
  assert.equal(stateDir(env), "/h/.local/state/jig");
  assert.equal(configDir(env), "/h/.config/jig");
  assert.equal(installDir(env), "/h/.local/share/jig");
  assert.equal(binLink(env), "/h/.local/bin/jig");
});

test("with no HOME either, they fall back under the home of the account", () => {
  assert.equal(stateDir({}), join(homedir(), ".local", "state", "jig"));
  assert.equal(configDir({}), join(homedir(), ".config", "jig"));
  assert.equal(installDir({}), join(homedir(), ".local", "share", "jig"));
  assert.equal(binLink({}), join(homedir(), ".local", "bin", "jig"));
});
