---
name: draw
description: How to show a thing in text so the reader sees the point at a glance, and which view fits: a bar panel, a table, a call tree, a file tree, a diff of a shape, a Mermaid diagram, pseudocode. The rules each view follows, and `jig draw` for the ones that need aligning. Use when writing a pull request body, a hand-back, a retro, a recap, a report or any message where a picture would carry the point better than a paragraph, when someone asks for a chart, bars, a diagram, a tree or "something visual", or when a tool's output needs a visual and you are about to lay one out by hand.
disable-model-invocation: false
---

# Draw

Showing beats describing, and the smallest view that makes the point wins. This is
the one place that says which view fits what, so a pull request body, a hand-back, a
retro and a recap draw from the same rules instead of each carrying its own. Nothing
here is required of any tool: it is there for the one that benefits.

## 1. Pick the view

| The point is | Show | How |
|---|---|---|
| a split of one count, or a before and an after | a bar panel | `jig draw bars`, §3 |
| numbers in rows a reader will compare | a Markdown table, numbers right-aligned, units in the header | by hand, §4 |
| logic or an algorithm | pseudocode, in a fenced block | by hand |
| runtime control flow | a call tree: names, indented by who calls whom | `jig draw tree`, §5 |
| UI structure | a component tree, with the state and module boundaries that matter | `jig draw tree`, §5 |
| which file owns what, or a broad refactor | a shallow file tree, one comment per entry | `jig draw tree`, §5 |
| what moved inside a shape that already exists | the same view in a `diff` block | `jig draw tree --diff`, §5 |
| components talking to each other, or data flow | a Mermaid diagram, which GitHub renders | by hand, §6 |

One view is usual and two is sometimes right. A view sits next to the sentence it
supports, never in a gallery at the end. A change whose real diff is a few lines needs
none: the diff is already the smallest view. A number a sentence says as well gets no
picture.

## 2. Rules every view follows

- **Keep only what the reader needs.** The calls, files, states and boundaries the
  point rests on, and nothing else. A sketch of the shape, not the real thing again.
- **Mark an estimate with `~`.** In a bar's value, a table cell, a tree's comment.
- **Fit a phone.** The longest bar is about 24 blocks, a table about six columns, a
  tree about a dozen lines. More than that is two views or a smaller point.
- **A scale, a unit or a legend goes to the person, not into the picture.** `jig draw
  bars` prints its scale on stderr for that reason.
- **Terminal or page?** A reply in a terminal takes code blocks and nothing that needs
  rendering. A pull request body, an issue or a page takes Mermaid too.
- **Say what is not in the picture** when leaving it out could mislead: the one outlier
  dropped from an average, the branch the tree does not show.

## 3. Bars

`jig draw bars` renders panels from stdin, aligned so the columns line up. One panel per
block, blocks separated by a blank line; a block's first line is its title, every other
line is `label value`, and a value may open with `~`.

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
`--per` fixes one scale for every panel, which is right when the panels compare. The
scale used goes to stderr; tell the person, not the post. A positive value is never
drawn as nothing. The panels are the shape `jig sessions --bars`, `jig log <name> --bars`
and `jig sections` print, so those pipe straight in.

## 4. Tables

A Markdown table when the reader will compare numbers across rows: a column per
measure, numbers right-aligned by their own width, the unit once in the header, the
rows in the order the point needs (largest first, or the order of time), a blank cell
rather than a zero that was not measured. Six columns at most; past that, two tables or
a bar panel of the one column that matters.

```
| variant | found | fixed | $/run |
|---|---:|---:|---:|
| four lenses | 1.00 | 0.70 | 1.22 |
| plus knowledge | 1.00 | 0.80 | 1.17 |
```

## 5. Trees and diffs of a shape

`jig draw tree` lays out every tree below from indented lines on stdin: any consistent
indent in, two spaces a level out, and the comment after a run of two or more spaces
aligned in one column. Write the tree roughly and pipe it through; its output drawn
again is unchanged. A blank line starts a second tree.

A call tree is names indented by who calls whom, nothing else:

```
submitForm
  createSession
    persistPrompt
    launchAgent
```

A file tree is shallow, with one comment per entry saying what the entry owns, not
what it contains:

```
src/
  verbs/        one file per verb, its test beside it
  lib/          what two verbs need; imports only node: and other lib files
plugins/jig/    the skills and agents the verbs serve
```

When the shape already exists and the point is what moved, the same view goes in a
`diff` block, `+` and `-` on the lines that changed and the unchanged lines kept for
bearings. `jig draw tree --diff` reads the first column of every line as that marker, a
space on an unchanged line, and keeps it there:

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

The real diff of a change is not this view: a sketch keeps the lines a reviewer needs
and nothing else.

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
```

## 6. Mermaid

For components talking to each other or data flowing between them, on a page that
renders it: a pull request body, an issue, a document. Never in a terminal reply, where
it is a wall of text. Eight nodes or fewer; past that the diagram is two, or the point
is smaller than it looks. Label the arrows with what travels, not with verbs.

```mermaid
flowchart LR
  skill -->|jig log append| log[(log/name.tsv)]
  log -->|jig log name| retro
  session -.->|transcript| sessions[jig sessions]
  sessions --> retro
```

## 7. Where a view goes

- **A pull request body:** under *What changed*, beside the sentence it supports, as
  the sketch of the change. The before and after under *Verification* are evidence,
  not a view: the same command on both sides, pasted.
- **A hand-back or a report:** one view at most, the split that carries the top
  finding.
- **A retro or a recap:** one code block of bars, one or two panels.
- **A reply in a terminal:** code blocks only; a table or bars, never Mermaid.

## 8. Drawing from your own tool

A tool that has a split, a ranking or a before and an after to show does not align
blocks itself. It prints the panels of §3 to stdout under a `--bars` flag, one block per
panel, and leaves the drawing to `jig draw bars`, so every tool's bars look the same, fit
a phone, and carry their scale on stderr where the person sees it and the post does not.
A tool with a hierarchy to show prints it indented, comments after two spaces, and pipes
it through `jig draw tree` the same way.
That is what `jig sessions --bars`, `jig log <name> --bars` and `jig sections` do, and
their skills say `… --bars | jig draw bars`. A tool that lives in another repository does
the same: print the shape, name the pipe in its skill, and never ship a renderer of its
own. The `start` skill asks this of every new tool, and the `audit` skill checks it of an
existing one.

## What `jig draw` will grow

A kind of drawing lands in `jig draw` when two skills would hand-align the same thing:
a table with right-aligned numbers is the likely next. Until then the hand rules above
are the way, and a kind is a few dozen lines in one file, never a verb of its own.
Pseudocode and Mermaid stay by hand: neither has a column to align.
