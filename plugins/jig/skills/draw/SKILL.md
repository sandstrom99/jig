---
name: draw
description: What `jig draw` renders and what it takes: text bars from plain `label value` lines, and a call, file or component tree from indented lines, with `--diff` for a diff of a shape. Use when you are about to line up bars or a tree by hand, when a tool's output would be clearer drawn, or when someone asks for bars, a chart or a tree in text. It says how to draw with the verb. Which picture a point should get, and where it goes, is the person's own and is not decided here.
disable-model-invocation: false
---

# Draw

`jig draw` is an ability, not a style. A session or a tool writes its numbers or its
shape as plain lines, and the verb lines them up. Which picture a point gets, how many,
and where one sits in a message are the person's own choices: said in their own rules,
or asked of them. Nothing here decides that, and nothing here is required of any tool.

The idea underneath is one a tool can take without taking the verb: print the data
plainly and let something else draw it. The same lines then feed an agent, a pipe and a
picture, and a person who wants another look swaps the renderer and keeps the tool.

## 1. Bars

`jig draw bars` renders panels from stdin, aligned so the columns line up. One panel per
block, blocks separated by a blank line; a block's first line is its title, every other
line is `label value`, and a value may open with `~` to mark an estimate.

```bash
jig draw bars --per 2 <<'EOF'
UPDATES MERGED
staging 35
ops 29
production 21

PER MONTH
before 12
now ~45
EOF
```

```
UPDATES MERGED   staging      35  ██████████████████
                 ops          29  ███████████████
                 production   21  ███████████

PER MONTH        before       12  ██████
                 now         ~45  ███████████████████████
```

Each panel is scaled so its longest bar is `--width` blocks, 24 by default, unless
`--per` fixes one scale for every panel, which is what makes two panels comparable. The
scale used goes to stderr, so it reaches whoever ran the command and stays out of what
is piped on. A positive value is never drawn as nothing. The panels are the shape
`jig sessions --bars`, `jig log <name> --bars` and `jig sections` print, so those pipe
straight in.

## 2. Trees, and a diff of a shape

`jig draw tree` lays out a tree from indented lines on stdin: any consistent indent in,
two spaces a level out, and whatever follows a run of two or more spaces on a line set in
one column as that line's comment. Write the tree roughly and pipe it through; its output
drawn again is unchanged. A blank line starts a second tree.

```bash
jig draw tree <<'EOF'
src/
    verbs/  one file per verb, its test beside it
    lib/      what two verbs need
plugins/jig/     the skills the verbs serve
EOF
```

```
src/
  verbs/      one file per verb, its test beside it
  lib/        what two verbs need
plugins/jig/  the skills the verbs serve
```

The lines can be anything that nests: files, calls by who calls whom, the components of
a screen. With `--diff` the first column of every line is a diff marker, `+`, `-` or a
space on an unchanged line, and it stays in that column, so the output goes in a `diff`
block and shows what moved inside a shape that already exists:

```bash
jig draw tree --diff <<'EOF'
 submitForm
   createSession
     persistPrompt
+    expandSkillMention   reads the skill index
     launchAgent
EOF
```

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention  reads the skill index
     launchAgent
```

## 3. From your own tool

A tool with a split, a ranking or a before and an after to show can print the panels of
§1 under a flag of its own and leave the drawing to the pipe. That is what
`jig sessions --bars`, `jig log <name> --bars` and `jig sections` do, and a tool in any
repository can do the same: print the shape, and name the pipe where its use is taught.
A tool with a hierarchy prints it indented and pipes it through `jig draw tree` the same
way.

None has to. A tool that draws its own way, or draws nothing, is not built wrong, and no
jig skill holds one to this.

## What it does not draw

Tables, pseudocode and diagrams are written by hand, the way the person's own rules say
they should look. A kind of drawing lands in `jig draw` when two tools would line up the
same thing by hand: a table with right-aligned numbers is the likely next. A kind is a
few dozen lines in one file, never a verb of its own.
