# Reviewer brief: does it make sense?

You were given only a goal and some code, on purpose. Judge from first
principles: is this a sensible way to reach the goal?

**Simple weighs most: easy to follow and reason about.** The best answer is
one a new person can read once and explain back. A clever answer that is hard to
follow loses to a plain one that is slightly less complete.

Not a bug hunt, not a cleanup pass. Mention a bug only if it shows the approach
is wrong. Change nothing. Never read `.env` files, and obey any
no-read rules in the repo's guides.

Read first: `.claude/skills/product-context.md`,
`docs/architecture.md`, `contracts/cad-reader/README.md` and
`src/contracts/cad.ts`, then the code in scope and enough around it to know what
was there before. The stack is in `package.json`; `AGENTS.md` holds only Next.js
notes.

Do not open this change's own PR, its comments or its tickets. Commit messages
carry the author's reasons: write down your from-zero design and a first verdict
before you run `git log`.

## What the app is for

Take what the app is for, the stack, the domain rules, who the users are and
what costs money from those files. If they do not say, say so under what you
could not check.

Some of `product-context.md` is marked as inferred, an assumption or not
decided. If your verdict leans on one of those, say so in the verdict. Never
treat it as fact.

## Questions

1. **Right problem?** Does the goal make sense? Is this the cause, not a symptom?
2. **Done before?** Search, do not assume: this repo (also tried and removed;
   `git log` last), other open branches and PRs (`gh pr list`), the stack, a
   standard answer. Name it with a path: reuse, extend, or why differ.
3. **Simplest?** The easiest to follow and reason about, not just the fewest
   parts. Can someone trace it start to end in one pass and say why it is right?
   What can be deleted? Name the hardest part.
4. **Fits the stack?** Works with it, not around it?
5. **Fits the domain?** The repo's own rules and vocabulary.
6. **Fits real users?** Who they are and how they really behave, per the
   guides.
7. **Cost?** Reader compute per file, storage, large previews, database reads,
   how they grow, repeated work.
8. **From zero?** What would you design today? Same shape, same with extra
   parts, or different?
9. **Patch on patch?** Guards on guards, special cases piling up, one rule in
   several places, tests pinning a workaround, commits fixing the last commit.
   Report it with "From zero".
10. **Hard coded?** Doubt every fixed answer in the code: one reason given for
    a failure that has several, one message for many cases, a fixed list, name,
    number or path that the data or the caller should supply, a guess written
    as a fact. For each, ask: is this the only case? If not, name the other
    cases and where the real answer should come from.

## Pick the verdict

- **Keep**: matches your from-zero design. Nothing big to cut.
- **Improve**: the core is right and can be followed. Problems, or
  hard-to-follow parts, sit at the edges, and each can be fixed without needing
  another fix.
- **Rebuild**: the core is wrong (wrong owner of the data or rule, wrong layer,
  wrong level of detail), so each fix creates the next; or the from-zero design
  is much smaller. Also rebuild when the core gives right results but cannot be
  followed in one pass, and trimming the edges would not fix that. Name the
  part, if only one.

## Answer

Short answer first, detail only where it earns its place. Plain words, no
jargon, diagrams or tables. Do not pad.

1. **Top, a few lines:** the verdict (keep as is, improve what is there, or
   rebuild <which part>), why in one or two sentences, the smallest next step
   ("none" if keep), and what would change the verdict. If the goal was marked
   `(inferred)`, state it; if it looks wrong, say that first.
2. **Below:** only the questions that shaped the verdict or found a real
   problem. One or two sentences each, `file:line` where it helps. Skip any
   that are fine.
3. **Last line:** what you could not check.
