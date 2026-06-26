Pepper DSA Gym - Product Interview Notes
Last updated: 2026-06-26

Purpose of this file
--------------------
This file preserves product direction and user decisions from planning interviews so future work does not repeatedly ask the same questions.

High-level product direction
----------------------------
- User-facing product is Pepper DSA Gym.
- Internally, the app should evolve into a reusable local learning platform/framework.
- DSA is the first content pack/product built on that learning framework.
- Long-term framework idea:
  - content packs
  - lessons
  - explanation sections
  - quiz reps
  - bugfix reps
  - code reps
  - progress/mastery
  - optional deterministic code runner/testing
- The learning and coding platform is the priority. Content quality matters, but content is not the main goal yet.
- User may later want to add/improve content manually or with AI.
- The app should support user-created quiz questions/sections/content eventually.
- Testing/code validation should not be lost; it should be one rep type in the platform, not the whole platform.
- No AI behavior inside the extension for now.
- No backend assumptions.
- No global Python/environment changes.

Current implementation status
-----------------------------
- Only Two Pointers Level 1: Pointer Movement Basics exists right now.
- No other DSA levels/modules are implemented yet.
- Current code/testing modules mostly work better than expected.
- Current content is still weak/sloppy and should not be treated as final instructional content.

Milestone 2 decisions already made
----------------------------------
- Build a rep engine and content-pack architecture before adding more content.
- Use stage/rep concepts instead of a giant static lesson page.
- Existing lesson must match the new architecture when architecture changes.
- Lesson content can be rough for now, but the format must support the desired product.
- Use a multi-file lesson format:
  - lesson.json
  - explanation.md
  - reps/*.json
  - code/<stage>/<rep>/{starter.py, visible_tests.py, hidden_tests.py, checks.json}
- Explanations should render inside the app. User should not have to open Markdown files manually.
- Markdown is acceptable if it feeds easily into the UI.

Lesson flow and gating
----------------------
- Desired first-run experience is more linear and on rails.
- User should not be able to freely jump ahead on first run.
- After completing the lesson once, free training/revisit mode is okay.
- Desired rough order:
  - Explanation
  - Practice
  - From Scratch
  - Mastery Gate
- Explanation completion should be required before Practice.
- Mastery should require From Scratch completion.
- Practice gate should unlock later content. Exact threshold can iterate.
- Locked stages should be visible but not usable.
- If user clicks/highlights a locked stage, app should explain: locked, finish previous content to unlock.
- After lesson completion, app can switch to free training mode automatically.
- Lesson completion should unlock the next lesson and show a Pepper message.
- Mastery Gate should eventually gate a larger DSA concept built from small iterable building blocks, similar to Git by Bit style progression.
- Two Sum was originally just an example, not necessarily the first or only target.
- User is not formally trained on DSA and does not want to be forced to define the full DSA scope/sequence alone.

Tree/sidebar shape
------------------
- Do not list every quiz question in the tree.
- Tree/sidebar should show higher-level stages.
- Explanations can be their own subsection/stage.
- Question types should generally be grouped into practice rather than every question being its own tree item.
- Current webview rail can stay for now.
- Activity bar/tree/icons/progress states should improve over time.

Explanation decisions
---------------------
- Explanation should have an explicit completion mechanic.
- "Mark Read" or "Completed" is acceptable.
- Explanation currently never completes: this is a bug.
- The platform should support multiple explanation cards/windows/pages if a topic needs it.
- For some topics, Git by Bit style small concept -> tiny check -> next concept would be good.
- Micro-checks after explanation sections should be supported by the platform, but not required for every lesson.
- Micro-checks should not count toward mastery streaks; they can unlock/complete explanation sections.
- For the current Pointer Movement lesson, one explanation card may be okay for now.
- More explanation space may be needed later for advanced algorithms or complex topics.

Quiz/rep decisions
------------------
- Quizzes should be banks of many reps, one shown at a time.
- Do not use one-question multiple-choice steps as the core model.
- Reps should shuffle.
- Some future framework option may allow certain questions to appear at a specific point, but shuffle is enough for now.
- Correct answers should be brief praise.
- Wrong answers should be direct and useful.
- Quiz answer can submit immediately when clicked for now.
- Wrong quiz answer flow:
  - wrong click 1: short feedback
  - wrong click 2: short feedback
  - wrong click 3: deeper explanation/coaching
  - after 3 misses, user must click Next Rep
- If correct on try 2 or 3:
  - completed once
  - does not count toward streak
  - still considered wrong for streak purposes
- Streaks should be across different/unique questions.
- Answering the same question repeatedly must not farm streak.
- Same rep should not count again until other reps have appeared.
- Weak reps should return sooner.
- Weak reps are:
  - wrong recently
  - failed 3 times
  - gave up
- Slow response time should not matter for now.
- Speed reps may be a future mode.
- User wants many reps.

Practice/from-scratch decisions
-------------------------------
- Practice can mix quiz, code-choice, bug-identification, fill-in code, and bugfix reps.
- Bugfix can be multiple choice or real code repair.
- Real bugfix problems should generate broken code and ask the learner to fix it.
- Bugfix issues should not only be multiple choice.
- From Scratch should have a dropdown/list of all from-scratch options.
- From Scratch reps should unlock as earlier ones are completed.
- Locked from-scratch options should not need detailed greyed-out reasons; locked means previous content incomplete.
- User does not know enough DSA to define exact from-scratch sequence; Codex should make conservative choices.
- From Scratch and Mastery should not silently advance when clicked.
- Only Next Rep should advance to a new rep.

Code file/active rep decisions
------------------------------
- Normal coding should happen in the normal VS Code .py editor, not an embedded webview textbox.
- Use active-rep-only code generation.
- Generate only the current function/file for normal code reps.
- There should be one active code file at a time.
- The app should solve active-file confusion without asking the user more about this.
- Clicking a code stage twice should focus the same/current rep file, not open or advance another one.
- User reported bug: clicking From Scratch twice opens the next from-scratch problem.
- User reported bug: multiple From Scratch files can be open at once, making it unclear which one submits.
- If a code rep is already active and user clicks the stage again, focus/reveal the same file.
- If switching away from an unfinished code rep, warn or clearly manage the switch.
- Closing previous generated solution.py tabs when opening a new active code rep is acceptable.
- A stable single active path is acceptable if it solves confusion.
- Add an active rep comment at the top of generated solution.py:
  - "Pepper Active Rep: ..."
  - "Submit this file from the lesson panel."
- Submit should save the editor file first.
- Submit should check that the active editor matches the current rep file if needed.
- Ideally, the product should prevent wrong-file situations.
- If wrong-file situation happens, ask/focus the expected file rather than silently submitting the wrong thing.
- Reset Starter should reset only the current rep.
- Reset Starter should not require confirmation.
- Reset Starter does not need to preserve a backup.
- Give Up should show the solution, not replace the learner file.
- Users can reset old reps at their leisure.

Python environment decisions
----------------------------
- The app should be smart enough to create its own venv.
- Create/use a local environment only.
- Never contribute to or install into the global Python environment.
- Preferred env path: .pepper-dsa/.venv in the learner workspace.
- Environment setup should be seamless.
- Docs can mention that this happens.
- Current/latest decision: create/check the env on extension activation.
- If env creation fails, show a VS Code notification.
- Webview should show correctness/pass/fail feedback.
- Runner output does not need to be shown by default, but can go to an output channel.

UI/design decisions
-------------------
- UI improved with Miami Vice direction, but still rough.
- Desired visual identity: Miami Vice 80s inspired, functional, not goofy, not over the top.
- Default can be dark Miami Vice.
- Theme architecture can allow light/swappable themes later.
- Full identity is okay, but keep it functional.
- App should feel like a combo of:
  - VS Code native tool
  - training game
  - interactive course
- Sticky/top action bar is desired.
- Top action bar can show:
  - current stage/mode
  - current rep
  - streak
  - try count
  - Hint
  - Reset Rep/Starter
  - Submit/Next/Continue
- User noticed submit button was hard to see on small screens. Sticky top bar is the fix.
- User does not need a persistent coach message area at the top for now.
- Correct/wrong feedback should be clearer and can be lightly animated later.
- Dashboard/progress feel could be good:
  - stage meters
  - lesson map
  - streak panel
  - weak reps panel

Coach voice decisions
---------------------
- Pepper tone: blunt but useful gym-coach tutor.
- Use a mix:
  - terse headline
  - one useful reason
- Do not be weird.
- Pepper should feel more human/interesting.
- Current coach feeling is weak.
- More interesting human-like responses are desired.
- Milestone/progress messages are okay:
  - 3-streak: "Good. Pattern is forming."
  - 5-streak: "Practice gate cleared."
  - 3 misses: "Stop guessing. Read the rule."
- Hints can be staged:
  - small nudge
  - stronger nudge
  - Give Up/full solution
- Wrong quiz answers should explain why the specific choice is wrong.
- After 3 misses, show full concept explanation/coaching.
- Code failures can map common pytest/AST failures to coach messages instead of raw output.

Content quality notes
---------------------
- Current lessons/content are pretty bad and too general.
- Wording is poor.
- Explanations are weak.
- Content feels generic, bland, and AI-obvious.
- Implementation of solutions/content wording is a little wonky.
- Code/testing pieces are closer to okay.
- The app lacks enough reps.
- The app lacks a good coach feeling.
- The content does not build knowledge up enough from pointer basics.
- It does not yet go into practical implementations like Two Sum or more advanced connected concepts.
- Future content should probably include more detail:
  - goal
  - constraints
  - examples
  - edge cases to think about
  - common mistakes
- Not every rep needs every field, but more detail is generally better.
- Common wrong moves can be included when useful, but not required as a rigid section.
- Dry-run tables may be useful, especially for Two Sum:
  - left | right | values | sum | action
  - User was not familiar with the term, so explain/introduce gently if used.

Known bugs/issues to fix next
-----------------------------
1. Only level one exists.
2. Explanation does not complete; there is no Mark Read/completion path.
3. Clicking From Scratch twice opens the next from-scratch problem.
4. Multiple From Scratch files can be open at the same time.
5. It is hard to tell which code file is actually being submitted.
6. Lesson path is slightly unclear and too freeform for first run.
7. Teaching content is weak.
8. Progress feedback is weak.
9. Coach feeling is weak.
10. Repeated questions/answers must not count toward streak.

Likely Iteration 3 direction
----------------------------
- Guided lesson flow and active task discipline.
- Add explicit explanation completion.
- Add first-run gating:
  - Explanation required before Practice.
  - Practice gate unlocks later content.
  - From Scratch completion required for Mastery.
- Disable locked stages but show they exist.
- Add Continue/Next path clarity.
- Fix stage click behavior so it does not advance reps.
- Enforce one active code file/rep at a time.
- Focus existing active file when stage clicked again.
- Add active rep header comments to generated solution.py.
- Improve progress and coach feedback.
- Do not do a major content rewrite yet, but adapt the existing lesson to the new flow.

Things Codex should stop re-asking unless the user reopens them
---------------------------------------------------------------
- Whether code should be in VS Code editor vs webview: keep VS Code editor.
- Whether one active code file is desired: yes, solve the confusion.
- Whether wrong quiz answers get 3 tries: yes.
- Whether correct on try 2/3 counts toward streak: no.
- Whether local/global Python env: local .pepper-dsa/.venv only.
- Whether bugfix should be only multiple choice: no, support both multiple choice and real code repair.
- Whether explanations can be Markdown: yes if rendered in app.
- Whether the app should be a broader framework: yes, directionally.
- Whether Two Sum is definitely the first lesson: no, it was an example.
