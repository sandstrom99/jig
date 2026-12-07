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
plugin. Register the install once per machine, the clone kept at `main` that `jig` runs
from too, never a checkout that is worked in.

```bash
claude plugin marketplace add ~/.local/share/jig
```

Then enable it for every repository at user scope:

```bash
claude plugin install jig@jig
```

or for one repository, with `"enabledPlugins": {"jig@jig": true}` in its
`.claude/settings.json`.

Claude Code copies the plugin into its own cache, keyed by the version in `plugin.json`,
so a pull in the install updates the verbs at once and the skills not at all while the
version stays the same: `claude plugin update jig@jig` answers "already at the latest
version" and keeps the old copy. After every pull, reinstall, which is the only thing that
copies again. A setup script of your own can run the same line:

```bash
claude plugin uninstall jig@jig --keep-data && claude plugin install jig@jig
```

A session already open keeps the skills it loaded until it restarts.

## It needs `jig`

The skills call `jig` on PATH: `jig log`, `jig sessions`, `jig cost`, `jig sections` and
`jig draw bars`. Installing `jig` is the clone and the link in the repository's README;
`jig doctor` says what is missing. A skill that finds no `jig` says so and does what it
can by hand.
