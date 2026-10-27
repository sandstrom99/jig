# Security

`jig` runs on the machine that installed it, reads the harness's session transcripts
when asked, and ships a Claude Code plugin whose hooks run in every session that
enables it. Anything that lets a verb or a hook run a command the person did not ask
for, read a file outside what the verb names, or print the content of a transcript or
a secret into a session is a security problem.

Report one privately through
[GitHub's private vulnerability reporting](https://github.com/sandstrom99/jig/security/advisories/new),
never as a public issue. Include what you ran, what it printed and which commit you were
on. You will hear back within a week.

jig has no releases yet, so a fix lands on `main`, and an install takes it with
`git -C ~/.local/share/jig pull --ff-only`.
