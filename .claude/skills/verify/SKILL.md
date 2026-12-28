---
name: verify
description: Take finished work on a branch to a merged PR. Use when the work is done and the owner says "verify", "ship it", "open a PR" or "finish this". Four steps: use every UI change as a real user, get a fresh code review and fix it, open the PR and clear CI and review bots with autofix, then give the owner a short summary and wait for their sign-off to merge and close any related tickets.
---

# Verify

Goal: a change the owner can merge without re-checking it. Do the four steps
in order.

- **This repo is public.** Anyone can read its commits, PRs and comments.
- **Images stay local.** Never upload screenshots to a PR or any service
  without the owner's explicit consent for those images and that place.
  Describe visual checks in text.

## 1. Use the change as a user (only if the diff touches UI)

1. Run the app locally as `README.md` says (it needs Postgres and
   `.env.local`) and open http://localhost:3000 in a real browser. With
   `CAD_READER_URL` empty, measurements are canned samples, not the real file:
   do not judge them as right or wrong. The real reader runs on port 8000.
2. Use each change end to end, as a customer with a DXF or STEP file who wants
   a metal part priced and ordered. Who they are and what they expect:
   `.claude/skills/product-context.md`. Check:
   - Is it obvious what to do? Few steps?
   - Is it fast? Note slow loads and typing lag.
   - Does every number and label make sense to that customer?
   - Units, scale and overall size are shown and right.
   - Thickness, holes and bends (angle, direction) are right.
   - The preview matches the file.
   - Warnings are plain and say what to do.
   - Empty and error states: unreadable file, empty file, over 50 MB, missing
     or assumed units, unsupported part (goes to a custom quote), reader
     timeout.
   - Desktop size. Phone layouts and a dark theme are not decided yet.
3. Fix what fails, then walk it again.

The bar is "phenomenal", not "no bugs". Check only what is built. Skip this step
when no UI changed. Say you skipped it; never fake it.

## 2. Fresh code review

1. If you are on the repo's default branch
   (`gh repo view --json defaultBranchRef`), create a work branch for the PR
   first. Today the default branch is also the working branch, and `main`
   holds only a README. Ask the owner which one the PR should target.
2. Start a new subagent or thread that has not seen how the work was built.
   Give it the diff, not your conclusions. Diff against the PR's base branch,
   or `origin/<default branch>` if there is no PR yet.
3. Fix every real finding.
4. Drop false positives with a one-line reason each.
5. Rerun the checks the fixes touch.

## 3. Open the PR and clear review

1. Before the push, run what CI runs (`.github/workflows/ci.yml`): `pnpm check`
   (format, lint, types, contracts, tests), `pnpm exec drizzle-kit check` and
   `pnpm test:e2e` (builds the store). Tests need Postgres running.
2. Push once and open the PR with this body. Keep it factual: never claim a
   check that was not run.

   ```markdown
   ## Request

   <What was asked for and why it matters.>

   ## Implementation

   <What changed and how it behaves now.>

   ## Verification

   - `<command>`: <result>
   - <what was checked by hand, and what was not checked>
   ```

3. Wait for the CI workflow and every review bot that shows up on the PR to
   finish.
4. Collect all findings of a round, fix them all, push once per round.
5. Reply in each review thread: fixed, or why not.

Done when the checks on the PR pass and the reviewers have nothing more.

## 4. Sign-off and merge

1. Once all reviews are done (user walk, fresh code review, CI and review
   bots), give the owner a concise summary of the changes. Progressive
   disclosure:
   - Short answer first, a few lines: what changed, what was checked, what
     was not checked.
   - One topic at a time.
   - More detail only when the owner asks.
2. **Do not merge without the owner's explicit sign-off in chat.**
3. After sign-off:
   - Merge the PR.
   - Close related tickets, if any. List them to the owner.
   - Remove the local worktree if one was used.
