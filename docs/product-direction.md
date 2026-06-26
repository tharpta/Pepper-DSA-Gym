# Pepper DSA Gym Product Direction

Last updated: 2026-06-26

## What Pepper Is

Pepper DSA Gym is a private VS Code learning app. The user-facing product is focused on learning DSA through repeated, deterministic practice in the editor.

Internally, Pepper should evolve into a reusable local learning framework:

- content packs
- lessons
- explanation sections
- quiz reps
- bugfix reps
- code reps
- progress and mastery gates
- optional deterministic code runners/checkers

DSA is the first content pack. The platform should eventually support user-created content and AI-assisted authoring outside the extension, but the extension itself should not include AI behavior.

## Product Principles

- Learning platform first, DSA content second.
- Real editor work matters. Coding reps happen in normal VS Code `.py` files.
- Deterministic validation only: syntax checks, pytest, and AST/code-shape checks.
- No backend, accounts, payments, or cloud sync.
- Local progress only.
- Never modify global Python environments.
- Content should be easy to author, inspect, and revise.
- The app should guide the learner, not feel like a static JSON viewer.

## Learning Model

Pepper teaches through small reps that build into larger concepts. The desired feeling is closer to Git by Bit than a LeetCode clone:

1. Learn a small concept.
2. Do tiny checks or reps.
3. Practice with repetition.
4. Repair mistakes.
5. Write code from scratch.
6. Pass a mastery gate that combines the building blocks.

First-run lessons should be mostly on rails. After a lesson is completed, the learner can revisit stages more freely.

## Lesson Flow

Default stage sequence:

```text
Explanation -> Practice -> From Scratch -> Mastery Gate
```

Rules:

- Explanation completion is required before Practice.
- Practice should gate later content.
- From Scratch completion is required before Mastery.
- Locked stages should be visible but unusable.
- If a locked stage is selected, Pepper should explain what must be completed first.
- After lesson completion, the app can switch into free training mode.

## Content Pack Format

Preferred lesson shape:

```text
lessons/<module>/<lesson>/
  lesson.json
  explanation.md
  reps/
    mixed.json
    from-scratch.json
    mastery.json
  code/
    <stage>/<rep>/
      starter.py
      visible_tests.py
      hidden_tests.py
      checks.json
```

Markdown explanations should render inside the app. The learner should not have to manually open Markdown files.

The platform should support multiple explanation sections/cards and optional micro-checks, but not every lesson requires them.

## Rep Rules

Practice reps are bank-based. The UI should show one rep at a time.

- Reps should shuffle.
- Repeating the same rep must not farm streak.
- A rep should not count toward streak again until other reps have appeared.
- Weak reps should return sooner.
- Weak means wrong recently, failed three times, or gave up.
- Slow response time should not matter yet.

Quiz flow:

- Click answer to submit for now.
- Wrong click 1: short feedback.
- Wrong click 2: short feedback.
- Wrong click 3: deeper coaching.
- After three misses, require Next Rep.
- Correct on try 2 or 3 completes the rep once but does not count toward streak.
- Streak requires first-try correctness across unique reps.

## Code Rep Rules

Coding happens in a normal VS Code editor tab.

- Generate only the active coding rep.
- There should be one active code file/rep at a time.
- Clicking a code stage twice should focus the current rep, not advance.
- Only Next Rep should advance to a new rep.
- The generated file should include an active rep header comment.
- Submit should save the active file before running.
- The app should prevent wrong-file submission confusion.
- Reset Starter resets the current rep without confirmation.
- Give Up shows the solution but does not replace the learner file.

Bugfix reps can be multiple-choice or real code repair. Real bugfix reps should generate broken code and ask the learner to fix it.

## Python Environment

Pepper should use:

```text
.pepper-dsa/.venv
```

Rules:

- Create/check the env on extension activation.
- Install pytest into the local Pepper env.
- Never install into global Python.
- If env setup fails, show a VS Code notification.
- Runner output can go to a `Pepper DSA` output channel.
- Webview should show pass/fail and coaching feedback.

## UX Direction

Visual identity:

- Dark Miami Vice-inspired default.
- Functional, not goofy.
- Full identity is acceptable.
- Keep VS Code usability.

The app should feel like a mix of:

- VS Code native tool
- training game
- interactive course

Useful UI elements:

- sticky top action bar
- stage progress meters
- streak indicators
- weak rep indicators
- locked/unlocked states
- clear active rep state

Top bar may show:

```text
Stage | Rep | Streak | Try | Hint | Reset Starter | Submit | Next/Continue
```

## Pepper Voice

Pepper is a blunt but useful gym-coach tutor.

Voice pattern:

- terse headline
- one useful reason
- no weird humor

Examples:

- "No. Wrong bound. `len(nums)` points past the last item."
- "Correct. Good rep."
- "Stop guessing. Read the rule, then take the next rep."
- "Clean. Gate rep counts."

Feedback should become more human and specific over time.

## Current Known Problems

- Only one lesson exists.
- Explanation does not have completion.
- Stage clicks can advance reps accidentally.
- Multiple code files can be open, causing active submission confusion.
- Lesson path is too freeform.
- Teaching content is weak.
- Progress feedback is weak.
- Coach feeling is weak.

## Current Strategic Priority

Do not rush into lots of new DSA content yet.

Next work should improve:

1. guided lesson flow
2. active task discipline
3. explanation completion
4. gating/locking
5. active code file clarity
6. progress and coach feedback

Content should be modified only as needed to support the new flow until the platform shape is stronger.
