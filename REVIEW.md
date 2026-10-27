# Review rules

What a reviewer checks here beyond the gate. Each rule is one sentence that is true of
correct code, where it applies, a check whose output is the violations, and what goes
wrong when it is broken.

## An environment variable read with a fallback treats the empty string as unset
Applies to: `src/**/*.mts`
Check: `rg -n 'env\.[A-Z_]+ \?\?' src` prints the violations; the fallback is `||`.
Why: the XDG base directory spec says an empty `XDG_*` is unset, and `??` keeps the empty
string, so `XDG_DATA_HOME=` made the install path the relative `jig` and `doctor` told
the person to clone into the current directory.

## A child process never inherits git's location variables
Applies to: `src/lib/proc.mts`, and every file that starts a process
Check: `rg -n 'spawn|execFile' src --glob '!src/lib/proc.mts'` prints nothing, so every child goes through the lib; and `rg -n 'GIT_DIR' src/lib/proc.mts` finds the list it strips.
Why: git exports `GIT_DIR` and `GIT_WORK_TREE` to its hooks. The pre-push hook ran the tests, and every git command the eval's tests ran in their temporary repositories acted on this repository instead: it emptied the index, deleted every ref, expired the reflog and removed the remote. A verb acts on the directory it names, never on the repository a parent happened to set.
