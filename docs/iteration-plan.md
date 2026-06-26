# Current Iteration Plan

Last updated: 2026-06-26

## Iteration 3: Guided Flow And Active Task Discipline

### Goal

Make Pepper feel like a guided learning app instead of a freeform rep browser.

This iteration should not be a major DSA content rewrite. It should make the existing lesson behave like the intended platform.

## Problems To Fix

1. Explanation does not complete.
2. First-run lesson path is too unclear/freeform.
3. Clicking From Scratch twice advances to another rep.
4. More than one code rep file can be open, making submission unclear.
5. Locked/completed stage states are not strong enough.
6. Progress feedback is too weak.
7. Pepper coach feedback lacks personality and specificity.

## Desired Behavior

### Guided first run

First run should follow:

```text
Explanation -> Practice -> From Scratch -> Mastery Gate
```

Rules:

- Explanation must be marked complete before Practice unlocks.
- Practice gate unlocks later content.
- From Scratch completion unlocks Mastery.
- Locked stages are visible but disabled/unusable.
- If selected/highlighted, locked stages explain what unlocks them.
- Completed lesson can enter free training/revisit mode.

### Explanation completion

Add a clear `Mark Read` or `Complete Explanation` action.

Completion should:

- update progress
- unlock Practice
- update tree/sidebar state

The platform should later support multiple explanation cards and optional micro-checks, but this iteration can keep one explanation page.

### Active rep discipline

Rules:

- Stage click should focus the current stage/rep, not advance.
- Only `Next Rep` advances.
- Clicking From Scratch twice should not open a new rep.
- One active code file at a time.
- Opening a new code rep should close or replace the previous active code editor where possible.
- Generated code files should include an active rep header comment.
- Top bar should make the active rep obvious.

### Code submission clarity

Rules:

- Submit saves before running.
- Submit should validate/focus the expected active rep file.
- If wrong-file confusion occurs, Pepper should focus the expected file and explain.
- Reset Starter resets current rep only.
- Give Up shows solution only; it does not overwrite the file.

## Acceptance Criteria

- Explanation can be completed.
- Practice is locked until Explanation complete.
- Mastery is locked until From Scratch complete.
- Clicking a stage repeatedly does not advance reps.
- Only Next Rep advances reps.
- Only one active code rep is open/focused at a time.
- The active generated file includes a clear Pepper header comment.
- Top bar shows active stage, active rep, streak, try count, and main action.
- Locked stages display a clear locked message.
- Tree/sidebar progress reflects stage completion.
- `npm run compile` passes.
- Existing code rep tests and AST checks still pass.

## Non-goals For This Iteration

- Do not build many new lessons.
- Do not deeply rewrite all DSA content yet.
- Do not add backend/cloud/accounts.
- Do not add AI behavior inside the extension.
- Do not build a full theme switcher yet.

## Notes

The current content is intentionally rough. Modify it only where the new guided flow requires changes.

The broader platform direction lives in `docs/product-direction.md`.

Raw decision history lives in `docs/interview-notes.md`.
