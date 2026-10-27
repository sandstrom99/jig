// repo.test.mts: the repository name rule on paths alone, and git asked in a repository
// the test made.

import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runSync } from "./proc.mts";
import { commonDir, git, repoName } from "./repo.mts";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "jig-repo-")));
after(() => rmSync(dir, { recursive: true, force: true }));

test("a plain clone, a bare container and a bare clone name the same repository", () => {
  assert.equal(repoName("/code/invyte/.git"), "invyte");
  assert.equal(repoName("/code/invyte/.bare"), "invyte");
  assert.equal(repoName("/srv/invyte.git"), "invyte");
  assert.equal(repoName("/srv/invyte"), "invyte");
});

test("commonDir is absolute and the same from a worktree as from its repository", () => {
  const repo = join(dir, "repo");
  assert.equal(runSync("git", ["init", "-q", repo]).status, 0);
  const common = commonDir(repo);
  assert.equal(common, join(repo, ".git"));
  assert.equal(repoName(common), "repo");
  assert.equal(commonDir(join(repo)), common);
});

test("git throws with git's own words outside a repository", () => {
  const outside = join(dir, "nowhere");
  assert.throws(
    () => git(["rev-parse", "--show-toplevel"], dir),
    (e: Error) => e.message.startsWith("git rev-parse --show-toplevel exited 128: fatal:"),
  );
  assert.throws(() => commonDir(outside), /git rev-parse/);
});
