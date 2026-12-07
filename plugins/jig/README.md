# The jig plugin

What a Claude Code session gets when jig is installed: five skills. It
ships from this repository so it versions with the `jig` verbs its skills drive. A skill
is reached by what the person says, in their own words; the slash forms, `/jig:retro`
and the rest, exist and are not the way.

```
.claude-plugin/plugin.json   the manifest
skills/retro/                where a skill, an agent or a tool is slow, expensive or unreliable, and which three edits would help most
skills/impact-recap/         a short recap of what an agent or a routine has done and what it cost, for people outside the work
skills/draw/                 what `jig draw` renders, bars and trees, and what it takes
skills/start/                "we should build a tool for this": where it belongs, which rung of the ladder, what it keeps from its first run
skills/audit/                "is there something jig would improve here": an existing tool held to jig's rules, and three edits
evals/fires/<skill>/         the phrases that should reach each skill and the near-misses that should not, as cases of `claude plugin eval`
```

## Enable it

The repository root is a marketplace (`.claude-plugin/marketplace.json`) that lists this
plugin. `jig doctor --fix` registers it and installs the plugin; by hand it is the two
commands below. Register the install once per machine, the clone kept at `main` that
`jig` runs from too, never a checkout that is worked in.

```bash
claude plugin marketplace add ~/.local/share/jig
```

Then enable it for every repository at user scope:

```bash
claude plugin install jig@jig
```

or for one repository, with `"enabledPlugins": {"jig@jig": true}` in its
`.claude/settings.json`.

Claude Code reads a plugin whose marketplace is a folder from that folder, so a pull in
the install updates the skills with the verbs and nothing is reinstalled:
`claude plugin update jig@jig` answers that the plugin "is read from its folder" and has
nothing to update. A session already open keeps the skills it loaded until it restarts or
runs `/reload-plugins`.

`jig doctor` says when the install is behind its origin, and when the plugin is read from
anywhere but the install, each with the command that fixes it.

## What it writes

One thing, on the machine and nowhere else: `retro` and `audit` put each edit they propose
in a run log, with the number it should move and, once you have answered, whether you took
it or left it. The next look at the same tool reads it and says whether the number moved,
by how much, or how many more runs it would take to tell.
`jig log edits` shows the count from proposed to held, and `jig log edits --by subject` the
same per tool.

## It needs `jig`

The skills call `jig` on PATH: `jig log`, `jig sessions`, `jig cost`, `jig sections`,
`jig compare` and `jig draw bars`. Installing `jig` is the clone and `jig doctor --fix` in
the repository's README; `jig doctor` says what is missing. A skill that finds no `jig`
says so and does what it can by hand.
