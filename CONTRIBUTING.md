# Contributing

jig is early. `docs/design.md` is the design, and every decision in it is a decision; a
change that contradicts it changes the document in the same pull request, or does not
happen.

## Reporting a problem

Open a GitHub issue with:

- what you ran, and what it printed, pasted rather than described;
- the output of `jig doctor`;
- your OS, `node --version`, and the commit of your install
  (`git -C ~/.local/share/jig rev-parse --short HEAD`).

A problem with a skill's behaviour in a session is a problem too: say which skill, what
you asked, and what the session did instead.

## Proposing a change

Open an issue first and say what would be different for someone using it. Pull requests
are open to collaborators only while jig is this early.

## Working in the repository

`AGENTS.md` says how. In short: never in the install, `npm run verify` before anything is
called working, Conventional Commits, squash-merge.
