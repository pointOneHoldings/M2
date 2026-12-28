---
name: makes-sense
description: Steps back and judges whether the approach behind a change, feature or subsystem is right, using a fresh reviewer agent that sees only the goal and the code, and gives one verdict - keep, improve or rebuild. Use when the user asks "does this make sense", "sanity check this design", "should we rebuild this", "is this the right approach", "step back" or wants the "100,000 ft view", or when review rounds keep patching the previous fix. Not a bug hunt (use code-review) and not a cleanup pass (use simplify).
---

# Does it make sense?

Goal: find out if the approach is right, simple to follow and reason about, and
not already done elsewhere. The answer is one of three: keep, improve, or rebuild.

Not this skill: finding bugs → `/code-review`; tidying code → `/simplify`.

## 1. Pick the scope

Use what the user named. Nothing named: the current branch against
`<base>`, the repo's default branch (`git remote show origin`, "HEAD branch").
If `<base>` is the current branch, do not diff: ask the user for a commit range
or a list of files. Do not fall back to `main` while it holds only a README: that
diff is the whole app.

| Scope                  | What the reviewer gets                                                |
| ---------------------- | --------------------------------------------------------------------- |
| Whole branch (default) | `git diff origin/<base>...HEAD` (run `git fetch origin <base>` first) |
| Work not committed yet | `git diff HEAD`, plus the paths of new untracked files                |
| One commit             | `git show --format= <sha>`                                            |
| A commit range         | `git diff <from>..<to>`                                               |
| One file or function   | the path, and the function name                                       |
| A feature or subsystem | the list of its main files and folders                                |

If the branch also has uncommitted work, give both commands. If the scope is
empty, ask the user what to review.

## 2. Write the goal

One or two lines, in user terms: what should be true afterwards. Not what the
code does.

- Not given? Work it out from the user's request, the PR body (`gh pr view`)
  or the commit messages, and mark it `(inferred)`.
- Cannot work it out? Ask the user. No goal, no review.
- Strip out the solution. Keep only the outcome:
  - Bad: "Add a null check to the price function."
  - Good: "A part we can't measure never gets an instant price."

## 3. Run a fresh reviewer

Start a NEW agent with the Agent tool: `subagent_type: general-purpose`,
`model: opus`. Never a fork: a fork has read this whole conversation.

The prompt is this and nothing more:

```
Goal: <outcome, one or two lines> <(inferred), if so>
Scope: <command, or list of files>

Read and follow .claude/skills/makes-sense/REVIEWER.md.
```

Do NOT pass:

- why this approach was picked, or what else was tried
- findings from earlier reviews
- the PR link, its body or its comments
- your own opinion, or the answer you expect
- a hint like "we keep patching this"

The reviewer is only useful if nobody told it what to think.

## 4. Report

- First give the verdict, why, the next step and what would change it. Say there
  is more detail, and give the rest only if the user asks.
- Do not soften the verdict or argue with it. If you disagree, say so in one
  separate line, marked as yours.
- Then stop. Change no code until the user says so, whatever the verdict.
