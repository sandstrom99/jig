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
