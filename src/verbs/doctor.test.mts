// doctor.test.mts: every row of `jig doctor`, and `--fix`, against a fake machine. The
// helper builds a world where the install is whole, and each test breaks one thing in it,
// so no test reads ~/.local, PATH, a remote or the real `claude`.

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { UsageError } from "../lib/cli.mts";
import type { ProcResult } from "../lib/proc.mts";
import { type Row, type World, diagnose, repair, run } from "./doctor.mts";

const HOME = "/home/test";
const INST = join(HOME, ".local", "share", "jig");
const BIN = join(HOME, ".local", "bin");
const LINK = join(BIN, "jig");
const WANT = join(INST, "bin", "jig");
const STATE = join(HOME, ".local", "state");
const STATE_DIR = join(STATE, "jig");
const FOLDER = join(INST, "plugins", "jig");
const COPY = join(HOME, ".claude", "plugins", "cache", "jig", "jig", "0.1.0");
const MINE = "1".repeat(40);
const THEIRS = "2".repeat(40);

const ok = (stdout = ""): ProcResult => ({ status: 0, stdout, stderr: "" });
const no = (stderr: string, status: number | null = 1): ProcResult => ({
  status,
  stdout: "",
  stderr,
});
const listed = (entries: unknown[]): ProcResult => ok(JSON.stringify(entries));

/** What git says of the install, by subcommand; a whole one is on main at origin's commit. */
type Git = Partial<Record<"log" | "symbolic-ref" | "ls-remote" | "merge-base", ProcResult>>;
const GIT: Required<Git> = {
  log: ok(`${MINE} 2026-12-07\n`),
  "symbolic-ref": ok("main\n"),
  "ls-remote": ok(`${MINE}\trefs/heads/main\n`),
  "merge-base": no("", 1),
};

/** The plugin as a current Claude Code lists it when its marketplace is the install. */
const FROM_INSTALL = { id: "jig@jig", scope: "user", enabled: true, installPath: COPY };
const WHOLE = listed([{ ...FROM_INSTALL, readFromFolder: FOLDER }]);

/** `run` for a world: `claude plugin list` answers `plugins`, and git answers `git` over a whole install. */
const answers =
  (plugins: ProcResult = WHOLE, git: Git = {}): World["run"] =>
  (cmd, args) => {
    if (cmd === "claude") return plugins;
    // Every git call here is `git -C <install> <subcommand> …`.
    const sub = args[2] as keyof Git;
    return (cmd === "git" && (git[sub] ?? GIT[sub])) || no(`${cmd} ${args.join(" ")}: not faked`);
  };

/**
 * A machine with a whole install; `over` replaces what a test breaks. `canWrite` is what
 * this user may write, and only what exists is writable, so no test can make a missing
 * directory pass as one.
 */
function world(over: Partial<World> = {}, canWrite: string[] = [STATE_DIR]): World {
  const files = new Set([
    join(INST, ".git"),
    WANT,
    FOLDER,
    BIN,
    LINK,
    STATE_DIR,
    STATE,
    join(HOME, ".local"),
    HOME,
    "/home",
    "/",
  ]);
  const w: World = {
    env: {
      HOME,
      XDG_DATA_HOME: join(HOME, ".local", "share"),
      XDG_STATE_HOME: join(HOME, ".local", "state"),
    },
    nodeVersion: "24.22.0",
    root: INST,
    exists: (p) => files.has(p),
    linkTarget: (p) => (p === LINK ? WANT : null),
    realpath: (p) => (p === LINK ? WANT : files.has(p) || p === INST ? p : null),
    which: (cmd) => (cmd === "jig" ? LINK : cmd === "claude" ? "/usr/bin/claude" : null),
    run: answers(),
    skills: () => ["retro", "draw"],
    sameFile: () => true,
    writable: (p) => w.exists(p) && canWrite.includes(p),
    ...over,
  };
  return w;
}

/** The row with `id`, which every diagnosis has. */
function row(rows: Row[], id: string): Row {
  const found = rows.find((r) => r.id === id);
  assert.ok(found, `no ${id} row`);
  return found;
}

/** `fn` with stdout and stderr captured, so a test reads what was printed and what was said. */
function captured<T>(fn: () => T): { value: T; out: string[]; err: string[] } {
  const [out, err]: string[][] = [[], []];
  const [log, error] = [console.log, console.error];
  console.log = (l: string) => out.push(l);
  console.error = (l: string) => err.push(l);
  try {
    return { value: fn(), out, err };
  } finally {
    [console.log, console.error] = [log, error];
  }
}

const runCaptured = (argv: string[], w: World): { code: number; out: string[] } => {
  const { value, out } = captured(() => run(argv, w));
  return { code: value, out };
};

test("diagnose returns the seven rows in order", () => {
  assert.deepEqual(
    diagnose(world()).map((r) => r.id),
    ["node", "install", "origin", "link", "path", "state", "plugin"],
  );
});

test("a whole install passes every row, and run returns 0", () => {
  for (const r of diagnose(world())) assert.equal(r.status, "pass", `${r.id}: ${r.message}`);
  const { code, out } = runCaptured([], world());
  assert.equal(code, 0);
  assert.equal(out.length, 7, "one line per row, and no fix lines");
  assert.match(out[0], /^✓ node     Node 24\.22\.0$/);
});

test("--json prints the rows as JSON and nothing else", () => {
  const { code, out } = runCaptured(["--json"], world());
  assert.equal(code, 0);
  const rows = JSON.parse(out.join("\n")) as Row[];
  assert.equal(rows.length, 7);
});

test("Node before 24 fails the node row, and run returns 1", () => {
  const w = world({ nodeVersion: "22.1.0" });
  const r = row(diagnose(w), "node");
  assert.equal(r.status, "fail");
  assert.equal(r.message, "Node 22.1.0; jig needs 24 or later");
  assert.equal(r.fix, undefined);
  const { code, out } = runCaptured([], w);
  assert.equal(code, 1);
  assert.match(out[0], /^✗ node /);
});

test("no clone at the install fails the install row with the clone", () => {
  const base = world();
  const r = row(
    diagnose(world({ exists: (p) => p !== join(INST, ".git") && base.exists(p) })),
    "install",
  );
  assert.equal(r.status, "fail");
  assert.equal(r.message, `no install at ${INST}`);
  assert.deepEqual(r.fix, [`git clone https://github.com/sandstrom99/jig ${INST}`]);
  assert.deepEqual(r.steps, [["git", "clone", "https://github.com/sandstrom99/jig", INST]]);
});

test("a fix line quotes what a shell would split, and its step keeps the argument whole", () => {
  const spaced = "/home/a b";
  const base = world();
  const r = row(
    diagnose(
      world({
        env: { HOME: spaced },
        exists: (p) => !p.startsWith(spaced) && base.exists(p),
      }),
    ),
    "install",
  );
  const inst = join(spaced, ".local", "share", "jig");
  assert.deepEqual(r.fix, [`git clone https://github.com/sandstrom99/jig '${inst}'`]);
  assert.equal(r.steps?.[0]?.at(-1), inst);
});

test("running from another clone warns on the install row", () => {
  const r = row(diagnose(world({ root: "/home/test/code/jig" })), "install");
  assert.equal(r.status, "warn");
  assert.equal(r.message, `running from /home/test/code/jig, not the install at ${INST}`);
});

/** The origin row of a whole world whose git answers `git` instead. */
const origin = (git: Git): Row => row(diagnose(world({ run: answers(WHOLE, git) })), "origin");

test("an install at origin's main passes with its commit and that commit's date", () => {
  assert.deepEqual(row(diagnose(world()), "origin"), {
    id: "origin",
    status: "pass",
    message: "the install is at origin's main, 1111111 of 2026-12-07",
  });
});

test("an install origin has moved past warns with the pull", () => {
  const r = origin({
    log: ok(`${MINE} 2026-10-27\n`),
    "ls-remote": ok(`${THEIRS}\trefs/heads/main\n`),
    // origin's commit is not here yet, so git cannot place it.
    "merge-base": no("fatal: Not a valid commit name", 128),
  });
  assert.equal(r.status, "warn");
  assert.equal(r.message, "the install is behind origin's main, at 1111111 of 2026-10-27");
  assert.deepEqual(r.fix, [`git -C ${INST} pull --ff-only`]);
  assert.deepEqual(r.steps, [["git", "-C", INST, "pull", "--ff-only"]]);
});

test("an install with commits of its own warns, and has no command to run", () => {
  const r = origin({ "ls-remote": ok(`${THEIRS}\trefs/heads/main\n`), "merge-base": ok() });
  assert.equal(r.status, "warn");
  assert.equal(r.message, "the install has commits origin's main lacks, 1111111 of 2026-12-07");
  assert.equal(r.fix, undefined);
});

test("an install on another branch warns with the checkout, and origin is not asked", () => {
  const asked: string[] = [];
  const base = answers(WHOLE, { "symbolic-ref": ok("feat/x\n") });
  const w = world({ run: (cmd, args, opts) => (asked.push(args[2] ?? ""), base(cmd, args, opts)) });
  const r = row(diagnose(w), "origin");
  assert.equal(r.status, "warn");
  assert.equal(r.message, "the install is on feat/x, not main");
  assert.deepEqual(r.fix, [`git -C ${INST} checkout main`]);
  assert.ok(!asked.includes("ls-remote"));
  const detached = origin({ "symbolic-ref": no("", 1) });
  assert.equal(detached.message, "the install is on no branch, not main");
});

test("an origin that cannot be asked skips the row with git's reason, and is given a bound", () => {
  const refused = origin({ "ls-remote": no("remote: nope\nfatal: Authentication failed", 128) });
  assert.equal(refused.status, "skip");
  assert.equal(refused.message, "could not ask origin: fatal: Authentication failed");
  const slow = origin({ "ls-remote": no("git timed out after 5000 ms", null) });
  assert.equal(slow.status, "skip");
  assert.equal(slow.message, "could not ask origin: git timed out after 5000 ms");
  assert.equal(origin({ "ls-remote": ok("") }).message, "could not ask origin: it has no main");

  const bounds: (number | undefined)[] = [];
  const base = answers();
  const w = world({
    run: (cmd, args, opts) => {
      if (args[2] === "ls-remote") bounds.push(opts?.timeoutMs);
      return base(cmd, args, opts);
    },
  });
  diagnose(w);
  assert.deepEqual(bounds, [5000]);
});

test("no install skips the origin row, and an install git cannot read warns", () => {
  const base = world();
  const none = row(
    diagnose(world({ exists: (p) => p !== join(INST, ".git") && base.exists(p) })),
    "origin",
  );
  assert.equal(none.status, "skip");
  assert.equal(none.message, "no install to compare with its origin");
  const broken = origin({ log: no("fatal: not a git repository", 128) });
  assert.equal(broken.status, "warn");
  assert.equal(broken.message, "git could not read the install: fatal: not a git repository");
});

test("no bin link fails the link row with the ln -s", () => {
  const base = world();
  const r = row(
    diagnose(world({ linkTarget: () => null, exists: (p) => p !== LINK && base.exists(p) })),
    "link",
  );
  assert.equal(r.status, "fail");
  assert.equal(r.message, `no ${LINK}`);
  assert.deepEqual(r.fix, [`ln -s ${WANT} ${LINK}`]);
});

test("a new account, with no directory for the link, gets the mkdir before the ln -s", () => {
  const base = world();
  const r = row(
    diagnose(
      world({ linkTarget: () => null, exists: (p) => p !== LINK && p !== BIN && base.exists(p) }),
    ),
    "link",
  );
  assert.deepEqual(r.fix, [`mkdir -p ${BIN}`, `ln -s ${WANT} ${LINK}`]);
  assert.deepEqual(r.steps, [
    ["mkdir", "-p", BIN],
    ["ln", "-s", WANT, LINK],
  ]);
});

test("a link elsewhere, or a file in its place, warns on the link row", () => {
  const elsewhere = row(diagnose(world({ linkTarget: () => "/opt/jig/bin/jig" })), "link");
  assert.equal(elsewhere.status, "warn");
  assert.equal(elsewhere.message, `${LINK} -> /opt/jig/bin/jig, not the install`);
  const file = row(diagnose(world({ linkTarget: () => null })), "link");
  assert.equal(file.status, "warn");
  assert.equal(file.message, `${LINK} is a file, not a link`);
});

test("jig missing from PATH fails the path row with the line, and no step to run", () => {
  const base = world();
  const r = row(
    diagnose(world({ which: (cmd) => (cmd === "jig" ? null : base.which(cmd)) })),
    "path",
  );
  assert.equal(r.status, "fail");
  assert.equal(
    r.message,
    "jig is not on PATH; this line in your shell's startup file puts it there",
  );
  assert.deepEqual(r.fix, ['export PATH="$HOME/.local/bin:$PATH"']);
  assert.equal(r.steps, undefined);
  assert.equal(dirname(LINK), BIN);
});

/** The state row with `absent` removed from a whole world, and `canWrite` writable. */
function stateWith(absent: string[], canWrite: string[]): Row {
  const base = world();
  return row(
    diagnose(world({ exists: (p) => !absent.includes(p) && base.exists(p) }, canWrite)),
    "state",
  );
}

test("a state directory that exists and is writable passes with its path", () => {
  assert.deepEqual(stateWith([], [STATE_DIR]), { id: "state", status: "pass", message: STATE_DIR });
});

test("a state directory that exists and is not writable fails, whatever its parent", () => {
  const r = stateWith([], [STATE]);
  assert.equal(r.status, "fail");
  assert.equal(r.message, `cannot write ${STATE_DIR}`);
});

test("an absent state directory under a writable parent passes, not yet created", () => {
  const r = stateWith([STATE_DIR], [STATE]);
  assert.equal(r.status, "pass");
  assert.equal(r.message, `${STATE_DIR} (not yet created)`);
});

test("a fresh account, no ~/.local/state, passes on a writable ~/.local", () => {
  const r = stateWith([STATE_DIR, STATE], [join(HOME, ".local")]);
  assert.equal(r.status, "pass");
  assert.equal(r.message, `${STATE_DIR} (not yet created)`);
});

test("an absent state directory whose nearest existing ancestor is not writable fails", () => {
  const r = stateWith([STATE_DIR, STATE], [STATE, STATE_DIR]);
  assert.equal(r.status, "fail");
  assert.equal(r.message, `cannot write ${STATE_DIR}`);
});

/** The plugin row of a whole world where `claude plugin list` prints `entries`. */
const plugin = (entries: unknown[]): Row =>
  row(diagnose(world({ run: answers(listed(entries)) })), "plugin");

test("a plugin read from the install passes, and says so beside its scope", () => {
  const r = row(diagnose(world()), "plugin");
  assert.equal(r.status, "pass");
  assert.equal(r.message, "plugin jig@jig enabled (user), read from the install");
});

test("a listing that names no folder and no copy passes on the scope alone", () => {
  assert.equal(
    plugin([{ id: "jig@jig", scope: "user", enabled: true }]).message,
    "plugin jig@jig enabled (user)",
  );
  const several = plugin([
    { id: "jig@jig", scope: "user", enabled: true },
    { id: "jig@jig", scope: "local", enabled: false, projectEnabled: true },
    { id: "jig@jig", scope: "project", enabled: false, projectEnabled: false },
  ]);
  assert.equal(several.status, "pass");
  assert.equal(several.message, "plugin jig@jig enabled (user, local)");
});

test("a plugin read from another folder warns with the marketplace pointed at the install", () => {
  const r = plugin([{ ...FROM_INSTALL, readFromFolder: "/home/test/code/jig/plugins/jig" }]);
  assert.equal(r.status, "warn");
  assert.equal(
    r.message,
    "plugin jig@jig is read from /home/test/code/jig/plugins/jig, not from the install",
  );
  assert.deepEqual(r.fix, [`claude plugin marketplace add ${INST}`]);
  assert.deepEqual(r.steps, [["claude", "plugin", "marketplace", "add", INST]]);
});

test("a plugin Claude Code copied, with no folder it reads, warns the same way", () => {
  const r = plugin([FROM_INSTALL]);
  assert.equal(r.status, "warn");
  assert.equal(r.message, `plugin jig@jig is a copy at ${COPY}, not read from the install`);
  assert.deepEqual(r.fix, [`claude plugin marketplace add ${INST}`]);
});

test("a disabled scope is not held to the install, an enabled one is", () => {
  const elsewhere = { ...FROM_INSTALL, readFromFolder: "/elsewhere/plugins/jig" };
  const off = plugin([
    { ...FROM_INSTALL, readFromFolder: FOLDER },
    { ...elsewhere, scope: "project", enabled: false },
  ]);
  assert.equal(off.status, "pass");
  const on = plugin([
    { ...FROM_INSTALL, readFromFolder: FOLDER },
    { ...elsewhere, scope: "local", enabled: false, projectEnabled: true },
  ]);
  assert.equal(on.status, "warn");
});

test("no claude on PATH skips the plugin row", () => {
  const base = world();
  const r = row(
    diagnose(world({ which: (cmd) => (cmd === "claude" ? null : base.which(cmd)) })),
    "plugin",
  );
  assert.equal(r.status, "skip");
  assert.equal(r.message, "claude is not on PATH");
});

test("a disabled plugin warns with the enable", () => {
  const r = plugin([{ id: "jig@jig", enabled: false }]);
  assert.equal(r.status, "warn");
  assert.equal(r.message, "plugin jig@jig is disabled");
  assert.deepEqual(r.fix, ["claude plugin enable jig@jig"]);
});

test("no jig in the plugin list warns with the marketplace and the install", () => {
  const r = plugin([{ id: "other@other", enabled: true }]);
  assert.equal(r.status, "warn");
  assert.equal(r.message, "plugin jig@jig is not installed");
  assert.deepEqual(r.fix, [
    `claude plugin marketplace add ${INST}`,
    "claude plugin install jig@jig",
  ]);
});

test("a failing plugin list warns with the last line of its stderr, and never fails", () => {
  const w = world({ run: answers(no("first\nnot logged in\n")) });
  const r = row(diagnose(w), "plugin");
  assert.equal(r.status, "warn");
  assert.equal(r.message, "claude plugin list failed: not logged in");
  assert.equal(runCaptured([], w).code, 0);
});

/**
 * A machine `--fix` can change: a new account after the clone, run from the install, with
 * no ~/.local/bin, no plugin and an origin one commit ahead. Each command a row names
 * changes what the next reading finds, and `ran` keeps them in order.
 */
function fixable(failing: string[] = []): { w: World; ran: string[] } {
  const ran: string[] = [];
  const made = new Set<string>();
  let head = MINE;
  let installed = false;
  const base = world();
  const w = world({
    exists: (p) => made.has(p) || (p !== BIN && p !== LINK && base.exists(p)),
    linkTarget: (p) => (p === LINK && made.has(LINK) ? WANT : null),
    realpath: (p) => (p === LINK ? (made.has(LINK) ? WANT : null) : base.realpath(p)),
    which: (cmd) => (cmd === "jig" ? null : base.which(cmd)),
    run: (cmd, args) => {
      const line = [cmd, ...args].join(" ");
      if (cmd === "claude" && args[1] === "list")
        return installed ? WHOLE : listed([{ id: "other@other", enabled: true }]);
      if (cmd === "git" && args[2] !== "pull")
        return answers(WHOLE, {
          log: ok(`${head} 2026-12-07\n`),
          "ls-remote": ok(`${THEIRS}\trefs/heads/main\n`),
          "merge-base": no("fatal: Not a valid commit name", 128),
        })(cmd, args);
      ran.push(line);
      if (failing.includes(cmd)) return no(`${cmd}: refused`);
      if (cmd === "git") head = THEIRS;
      if (cmd === "mkdir") made.add(BIN);
      if (cmd === "ln") made.add(LINK);
      if (cmd === "claude" && args[1] === "install") installed = true;
      return ok();
    },
  });
  return { w, ran };
}

test("--fix runs each row's commands in order and prints the rows as they then stand", () => {
  const { w, ran } = fixable();
  const { value, out, err } = captured(() => run(["--fix"], w));
  assert.deepEqual(ran, [
    `git -C ${INST} pull --ff-only`,
    `mkdir -p ${BIN}`,
    `ln -s ${WANT} ${LINK}`,
    `claude plugin marketplace add ${INST}`,
    "claude plugin install jig@jig",
  ]);
  assert.deepEqual(
    err,
    ran.map((line) => `· ${line}`),
    "each command is said before it runs",
  );
  // PATH is the shell's, so its row still fails, with the line and nothing run for it.
  assert.equal(value, 1);
  assert.deepEqual(out, [
    "✓ node     Node 24.22.0",
    `✓ install  install at ${INST}`,
    "✓ origin   the install is at origin's main, 2222222 of 2026-12-07",
    `✓ link     ${LINK} -> ${WANT}`,
    "✗ path     jig is not on PATH; this line in your shell's startup file puts it there",
    '    export PATH="$HOME/.local/bin:$PATH"',
    `✓ state    ${STATE_DIR}`,
    "✓ plugin   plugin jig@jig enabled (user), read from the install",
  ]);
});

test("--fix on a whole install runs nothing", () => {
  const ran: string[] = [];
  const base = answers();
  const w = world({ run: (cmd, args, opts) => (ran.push(args[2] ?? ""), base(cmd, args, opts)) });
  const { value } = captured(() => repair(w));
  assert.ok(value.every((r) => r.status === "pass"));
  assert.ok(!ran.includes("pull"));
});

test("--fix stops at the first command that fails, and says which", () => {
  const { w, ran } = fixable(["ln"]);
  const { value, err } = captured(() => repair(w));
  assert.deepEqual(ran, [
    `git -C ${INST} pull --ff-only`,
    `mkdir -p ${BIN}`,
    `ln -s ${WANT} ${LINK}`,
  ]);
  assert.equal(err.at(-1), `! ln -s ${WANT} ${LINK} failed: ln: refused`);
  assert.equal(row(value, "link").status, "fail");
  assert.equal(row(value, "plugin").message, "plugin jig@jig is not installed");
});

test("--fix tries a row once, so a fix that does not take cannot loop", () => {
  const ran: string[] = [];
  const stuck = answers(listed([FROM_INSTALL]));
  const w = world({
    run: (cmd, args, opts) => {
      if (cmd === "claude" && args[1] === "marketplace") return (ran.push(args.join(" ")), ok());
      return stuck(cmd, args, opts);
    },
  });
  const { value } = captured(() => repair(w));
  assert.deepEqual(ran, [`plugin marketplace add ${INST}`]);
  assert.equal(row(value, "plugin").status, "warn");
});

test("without --fix nothing but the readings runs", () => {
  const { w, ran } = fixable();
  captured(() => run([], w));
  assert.deepEqual(ran, []);
});

test("a positional is a usage error", () => {
  assert.throws(() => run(["extra"], world()), UsageError);
});

test("Codex checks copies too, respects other installers and never overwrites a conflict", () => {
  const base = world();
  const installed = (cmd: string) => (cmd === "codex" ? "/bin/codex" : base.which(cmd));
  const w = world({ which: installed });
  assert.equal(row(diagnose(w), "codex").status, "pass");
  w.sameFile = () => false;
  w.exists = (p) => p.endsWith("/draw") || base.exists(p);
  assert.deepEqual(row(diagnose(w), "codex").steps, [
    ["mkdir", "-p", join(HOME, ".agents", "skills")],
    ["ln", "-s", join(FOLDER, "skills", "retro"), join(HOME, ".agents", "skills", "retro")],
  ]);
  w.linkTarget = (p) => (p.endsWith("/draw") ? "/managed/draw" : base.linkTarget(p));
  assert.equal(row(diagnose(w), "codex").steps, undefined);
  assert.match(row(diagnose(w), "codex").message, /existing skill installer/);
});

test("Antigravity checks skills when agy is on PATH or config dir exists, respecting AGY_CONFIG_DIR", () => {
  const base = world();
  const agyDir = join(HOME, ".gemini", "config");
  const skillsDir = join(agyDir, "skills");

  // Detected via agy on PATH.
  const viaBin = world({ which: (cmd) => (cmd === "agy" ? "/bin/agy" : base.which(cmd)) });
  assert.equal(row(diagnose(viaBin), "antigravity").status, "pass");
  viaBin.sameFile = () => false;
  viaBin.exists = (p) => p.endsWith("/draw") || base.exists(p);
  assert.deepEqual(row(diagnose(viaBin), "antigravity").steps, [
    ["mkdir", "-p", skillsDir],
    ["ln", "-s", join(FOLDER, "skills", "retro"), join(skillsDir, "retro")],
  ]);
  viaBin.linkTarget = (p) => (p.endsWith("/draw") ? "/managed/draw" : base.linkTarget(p));
  assert.equal(row(diagnose(viaBin), "antigravity").steps, undefined);
  assert.match(row(diagnose(viaBin), "antigravity").message, /existing skill installer/);

  // Detected via existing config dir even without agy on PATH, honoring AGY_CONFIG_DIR.
  const custom = join(HOME, "custom-agy-config");
  const viaDir = world({
    env: { ...base.env, AGY_CONFIG_DIR: custom },
    exists: (p) => p === custom || base.exists(p),
    sameFile: () => false,
  });
  const r = row(diagnose(viaDir), "antigravity");
  assert.equal(r.status, "warn");
  assert.deepEqual(r.steps, [
    ["mkdir", "-p", join(custom, "skills")],
    ["ln", "-s", join(FOLDER, "skills", "retro"), join(custom, "skills", "retro")],
    ["ln", "-s", join(FOLDER, "skills", "draw"), join(custom, "skills", "draw")],
  ]);
});
