import * as vscode from 'vscode';
import { DrillService } from '../commands/DrillService';
import { LessonLoader } from '../lessons/LessonLoader';
import { LessonStep, LoadedLesson } from '../lessons/types';
import { ProgressStore } from '../progress/ProgressStore';
import { PythonRunner } from '../runner/PythonRunner';

export class LessonPanel {
  private static current: LessonPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private lesson: LoadedLesson;
  private currentStepId: string;
  private dailyMode = false;

  static async openLesson(
    context: vscode.ExtensionContext,
    loader: LessonLoader,
    progress: ProgressStore,
    drillService: DrillService,
    runner: PythonRunner,
    lessonId?: string
  ): Promise<LessonPanel> {
    const lesson = (lessonId ? loader.getLesson(lessonId) : loader.getFirstLesson()) ?? loader.getFirstLesson();
    if (!lesson) {
      throw new Error('No Pepper DSA lessons were found.');
    }

    if (LessonPanel.current) {
      LessonPanel.current.dailyMode = false;
      await LessonPanel.current.setLesson(lesson);
      LessonPanel.current.panel.reveal(vscode.ViewColumn.One);
      return LessonPanel.current;
    }

    LessonPanel.current = new LessonPanel(context, loader, progress, drillService, runner, lesson);
    await LessonPanel.current.postState();
    return LessonPanel.current;
  }

  static async openDailyGym(
    context: vscode.ExtensionContext,
    loader: LessonLoader,
    progress: ProgressStore,
    drillService: DrillService,
    runner: PythonRunner
  ): Promise<LessonPanel | undefined> {
    const weak = await progress.pickWeakStep(loader.getAll());
    if (!weak) {
      void vscode.window.showInformationMessage('No worked patterns yet. Open a lesson and do a few reps first.');
      return undefined;
    }

    const panel = await LessonPanel.openLesson(context, loader, progress, drillService, runner, weak.lesson.id);
    panel.dailyMode = true;
    panel.currentStepId = weak.step.id;
    await panel.prepareStep(weak.lesson, weak.step);
    await panel.postState();
    return panel;
  }

  static async submitCurrent(): Promise<void> {
    await LessonPanel.current?.submitDrill();
  }

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly loader: LessonLoader,
    private readonly progress: ProgressStore,
    private readonly drillService: DrillService,
    private readonly runner: PythonRunner,
    lesson: LoadedLesson
  ) {
    this.lesson = lesson;
    this.currentStepId = lesson.steps[0]?.id ?? '';
    this.panel = vscode.window.createWebviewPanel(
      'pepperDsa.lesson',
      'Pepper DSA',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true
      }
    );

    this.panel.webview.html = this.html(this.panel.webview);
    this.panel.onDidDispose(() => {
      LessonPanel.current = undefined;
    });
    this.panel.webview.onDidReceiveMessage((message: WebviewMessage) => {
      void this.handleMessage(message);
    });
  }

  private async setLesson(lesson: LoadedLesson): Promise<void> {
    this.lesson = lesson;
    this.currentStepId = await this.firstIncompleteStepId(lesson);
    await this.prepareStep(lesson, this.currentStep());
    await this.postState();
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        await this.postState();
        return;
      case 'openStep': {
        const step = this.lesson.steps.find((candidate) => candidate.id === message.stepId);
        if (!step) {
          return;
        }
        this.currentStepId = step.id;
        await this.prepareStep(this.lesson, step);
        await this.postState();
        return;
      }
      case 'submitQuiz':
        await this.submitQuiz(message.stepId, message.choiceId);
        return;
      case 'submitDrill':
        await this.submitDrill();
        return;
      case 'requestHint':
        await this.showHint(message.stepId);
        return;
      case 'showSolution':
        await this.showSolution(message.stepId);
        return;
      case 'resetLesson':
        await this.resetLesson();
        return;
      case 'nextDaily':
        await this.nextDailyRep();
        return;
    }
  }

  private async prepareStep(lesson: LoadedLesson, step: LessonStep): Promise<void> {
    if (step.kind === 'coding' || step.kind === 'masteryGate') {
      await this.drillService.createOrOpenDrill(lesson);
    }
  }

  private async submitQuiz(stepId: string, choiceId: string): Promise<void> {
    const step = this.lesson.steps.find((candidate) => candidate.id === stepId);
    const choice = step?.choices?.find((candidate) => candidate.id === choiceId);
    if (!step || !choice) {
      return;
    }

    const result = await this.progress.recordQuizResult(this.lesson, step, choice.correct, choice.feedback);
    await this.postState({
      message: choice.correct ? this.quizSuccess(step) : choice.feedback,
      details: choice.feedback,
      passed: choice.correct,
      stepId,
      streak: result.streak
    });
  }

  private async submitDrill(): Promise<void> {
    const step = this.currentStep();
    if (step.kind !== 'coding' && step.kind !== 'masteryGate') {
      await this.postState({
        message: 'This step is not a code drill. Pick an answer or move to a coding rep.',
        passed: false,
        stepId: step.id
      });
      return;
    }

    const result = await this.runner.evaluate(this.lesson, step);
    const progress = await this.progress.recordSubmission(this.lesson, step, result);
    await this.postState({
      message: result.message,
      details: result.details,
      passed: result.passed,
      stepId: step.id,
      streak: progress.streak
    });
  }

  private async showHint(stepId: string): Promise<void> {
    const step = this.lesson.steps.find((candidate) => candidate.id === stepId);
    if (!step) {
      return;
    }
    const progress = await this.progress.recordHint(this.lesson, step);
    const hintIndex = Math.min(progress.hintsUsed - 1, (step.hints?.length ?? 1) - 1);
    await this.postState({
      message: step.hints?.[hintIndex] ?? 'No hint for this rep. Do the work.',
      passed: false,
      stepId
    });
  }

  private async showSolution(stepId: string): Promise<void> {
    const step = this.lesson.steps.find((candidate) => candidate.id === stepId);
    if (!step) {
      return;
    }
    await this.progress.recordSolutionViewed(this.lesson, step);
    await this.postState({
      message: 'Solution viewed. That costs extra reps before mastery.',
      details: step.solution ?? 'No solution text is bundled for this step.',
      passed: false,
      stepId
    });
  }

  private async resetLesson(): Promise<void> {
    await this.progress.resetLesson(this.lesson);
    await this.drillService.resetDrillFile(this.lesson);
    this.currentStepId = this.lesson.steps[0]?.id ?? '';
    await this.postState({ message: 'Lesson reset. Back to the first rep.', passed: false, stepId: this.currentStepId });
  }

  private async nextDailyRep(): Promise<void> {
    const weak = await this.progress.pickWeakStep(this.loader.getAll());
    if (!weak) {
      await this.postState({
        message: 'No Daily Gym reps available yet. Open a lesson and log attempts first.',
        passed: false,
        stepId: this.currentStepId
      });
      return;
    }
    this.lesson = weak.lesson;
    this.currentStepId = weak.step.id;
    await this.prepareStep(weak.lesson, weak.step);
    await this.postState({ message: 'Next rep. No ceremony.', passed: false, stepId: weak.step.id });
  }

  private async postState(feedback?: WebviewFeedback): Promise<void> {
    const progress = await this.progress.getLessonProgress(this.lesson);
    const requiredByStep = Object.fromEntries(
      this.lesson.steps.map((step) => [
        step.id,
        this.progress.requiredStreak(this.lesson, step, progress.steps[step.id])
      ])
    );
    this.panel.title = this.dailyMode ? 'Pepper Daily Gym' : this.lesson.title;
    await this.panel.webview.postMessage({
      type: 'state',
      state: {
        lesson: sanitizeLesson(this.lesson),
        progress,
        requiredByStep,
        currentStepId: this.currentStepId,
        dailyMode: this.dailyMode,
        feedback
      }
    });
  }

  private currentStep(): LessonStep {
    return this.lesson.steps.find((step) => step.id === this.currentStepId) ?? this.lesson.steps[0];
  }

  private async firstIncompleteStepId(lesson: LoadedLesson): Promise<string> {
    const progress = await this.progress.getLessonProgress(lesson);
    return lesson.steps.find((step) => step.kind !== 'explanation' && !progress.steps[step.id]?.completed)?.id
      ?? lesson.steps[0]?.id
      ?? '';
  }

  private quizSuccess(step: LessonStep): string {
    if (step.quizKind === 'recognition') {
      return 'Pattern recognized.';
    }
    return 'Correct. Good rep.';
  }

  private html(webview: vscode.Webview): string {
    const nonce = getNonce();
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`
    ].join('; ');

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <title>Pepper DSA</title>
  <style>
    :root {
      color-scheme: light dark;
      --border: color-mix(in srgb, var(--vscode-foreground) 22%, transparent);
      --muted: color-mix(in srgb, var(--vscode-foreground) 68%, transparent);
      --panel: color-mix(in srgb, var(--vscode-editor-background) 88%, var(--vscode-foreground) 4%);
      --accent: #f97316;
      --good: #22c55e;
      --bad: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
    }
    .shell {
      display: grid;
      grid-template-columns: minmax(180px, 260px) minmax(0, 1fr);
      min-height: 100vh;
    }
    .rail {
      border-right: 1px solid var(--border);
      padding: 14px 12px;
      background: var(--panel);
    }
    .brand {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .brand h1 {
      margin: 0;
      font-size: 16px;
      line-height: 1.2;
      font-weight: 700;
    }
    .daily {
      color: var(--accent);
      font-weight: 700;
      font-size: 12px;
      text-transform: uppercase;
    }
    .steps {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .step {
      display: grid;
      grid-template-columns: 18px minmax(0, 1fr);
      align-items: center;
      gap: 8px;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 8px;
      width: 100%;
      background: transparent;
      color: var(--vscode-foreground);
      text-align: left;
      cursor: pointer;
      min-height: 38px;
    }
    .step:hover, .step.active {
      border-color: var(--border);
      background: color-mix(in srgb, var(--vscode-list-hoverBackground) 80%, transparent);
    }
    .step .name {
      overflow-wrap: anywhere;
      line-height: 1.25;
    }
    .check {
      width: 16px;
      height: 16px;
      border: 1px solid var(--border);
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      color: var(--good);
    }
    .complete .check {
      border-color: var(--good);
    }
    main {
      padding: 24px;
      max-width: 920px;
      width: 100%;
    }
    h2 {
      margin: 0 0 8px;
      font-size: 24px;
      line-height: 1.2;
      letter-spacing: 0;
    }
    .description, .meta, .muted {
      color: var(--muted);
    }
    .lesson-copy {
      margin-top: 20px;
      line-height: 1.55;
      white-space: pre-wrap;
    }
    .panel {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px;
      margin-top: 20px;
      background: color-mix(in srgb, var(--vscode-editor-background) 94%, var(--accent) 3%);
    }
    .prompt {
      white-space: pre-wrap;
      line-height: 1.5;
      margin: 0 0 14px;
    }
    .choices {
      display: grid;
      gap: 8px;
    }
    button {
      border: 1px solid var(--border);
      border-radius: 6px;
      color: var(--vscode-button-foreground);
      background: var(--vscode-button-background);
      min-height: 34px;
      padding: 7px 11px;
      font: inherit;
      cursor: pointer;
    }
    button.secondary {
      color: var(--vscode-foreground);
      background: transparent;
    }
    button.choice {
      color: var(--vscode-foreground);
      background: color-mix(in srgb, var(--vscode-editor-background) 88%, var(--vscode-foreground) 4%);
      text-align: left;
      min-height: 42px;
      white-space: normal;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }
    .feedback {
      border-left: 3px solid var(--accent);
      padding: 10px 12px;
      margin-top: 16px;
      background: color-mix(in srgb, var(--vscode-editor-background) 88%, var(--accent) 8%);
      line-height: 1.4;
    }
    .feedback.good {
      border-left-color: var(--good);
    }
    .feedback.bad {
      border-left-color: var(--bad);
    }
    pre {
      overflow: auto;
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 12px;
      background: color-mix(in srgb, var(--vscode-editor-background) 90%, black 10%);
      white-space: pre-wrap;
    }
    .progress {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 12px;
      color: var(--muted);
      font-size: 12px;
    }
    @media (max-width: 720px) {
      .shell { grid-template-columns: 1fr; }
      .rail { border-right: 0; border-bottom: 1px solid var(--border); }
      main { padding: 18px; }
    }
  </style>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let state = undefined;

    window.addEventListener('message', (event) => {
      if (event.data.type === 'state') {
        state = event.data.state;
        render();
      }
    });
    vscode.postMessage({ type: 'ready' });

    function render() {
      if (!state) return;
      const lesson = state.lesson;
      const step = lesson.steps.find((candidate) => candidate.id === state.currentStepId) || lesson.steps[0];
      const progress = state.progress.steps[step.id] || {};
      const feedback = state.feedback;
      document.getElementById('app').innerHTML = \`
        <div class="shell">
          <aside class="rail">
            <div class="brand">
              <h1>\${escapeHtml(lesson.title)}</h1>
              \${state.dailyMode ? '<span class="daily">Daily Gym</span>' : ''}
            </div>
            <div class="steps">
              \${lesson.steps.map((candidate) => stepButton(candidate)).join('')}
            </div>
            <div class="actions">
              <button class="secondary" data-action="reset">Reset</button>
              \${state.dailyMode ? '<button class="secondary" data-action="nextDaily">Next Rep</button>' : ''}
            </div>
          </aside>
          <main>
            <div class="meta">\${escapeHtml(lesson.module.title)} / \${escapeHtml(lesson.level.title)}</div>
            <h2>\${escapeHtml(step.title)}</h2>
            <div class="description">\${escapeHtml(lesson.description)}</div>
            \${step.kind === 'explanation' ? explanation(step, lesson) : rep(step, progress)}
            \${progressBlock(step, progress)}
            \${feedbackBlock(feedback)}
          </main>
        </div>\`;
      bindActions(step);
    }

    function stepButton(step) {
      const progress = state.progress.steps[step.id] || {};
      const complete = progress.completed;
      return \`<button class="step \${step.id === state.currentStepId ? 'active' : ''} \${complete ? 'complete' : ''}" data-step="\${escapeAttr(step.id)}">
        <span class="check">\${complete ? '&#10003;' : ''}</span>
        <span class="name">\${escapeHtml(step.title)}</span>
      </button>\`;
    }

    function explanation(step, lesson) {
      return \`<section class="lesson-copy">\${escapeHtml(lesson.explanation)}</section>
        <div class="actions"><button data-step="\${escapeAttr(nextStepId(step.id))}">Start Reps</button></div>\`;
    }

    function rep(step, progress) {
      if (step.kind === 'quiz') {
        return \`<section class="panel">
          <p class="prompt">\${escapeHtml(step.prompt || '')}</p>
          <div class="choices">
            \${(step.choices || []).map((choice) => \`<button class="choice" data-choice="\${escapeAttr(choice.id)}">\${escapeHtml(choice.text)}</button>\`).join('')}
          </div>
          <div class="actions">
            <button class="secondary" data-action="hint">Hint</button>
            <button class="secondary" data-action="solution">Show Solution</button>
          </div>
        </section>\`;
      }
      return \`<section class="panel">
        <p class="prompt">\${escapeHtml(step.prompt || '')}</p>
        <div class="actions">
          <button data-action="submit">Submit Active Drill</button>
          <button class="secondary" data-action="hint">Hint</button>
          <button class="secondary" data-action="solution">Show Solution</button>
        </div>
      </section>\`;
    }

    function progressBlock(step, progress) {
      const required = state.requiredByStep[step.id] || 1;
      return \`<div class="progress">
        <span>Streak: \${progress.streak || 0}/\${required}</span>
        <span>Attempts: \${progress.attempts || 0}</span>
        <span>Failures: \${progress.failures || 0}</span>
        <span>Score: \${progress.score ?? 100}</span>
      </div>\`;
    }

    function feedbackBlock(feedback) {
      if (!feedback) return '';
      const details = feedback.details
        ? \`<details><summary>Show details</summary><pre>\${escapeHtml(feedback.details)}</pre></details>\`
        : '';
      return \`<div class="feedback \${feedback.passed ? 'good' : 'bad'}">
        <strong>\${escapeHtml(feedback.message || '')}</strong>
        \${typeof feedback.streak === 'number' ? \`<div class="muted">Current streak: \${feedback.streak}</div>\` : ''}
        \${details}
      </div>\`;
    }

    function bindActions(step) {
      document.querySelectorAll('[data-step]').forEach((button) => {
        button.addEventListener('click', () => vscode.postMessage({ type: 'openStep', stepId: button.dataset.step }));
      });
      document.querySelectorAll('[data-choice]').forEach((button) => {
        button.addEventListener('click', () => vscode.postMessage({ type: 'submitQuiz', stepId: step.id, choiceId: button.dataset.choice }));
      });
      document.querySelector('[data-action="submit"]')?.addEventListener('click', () => vscode.postMessage({ type: 'submitDrill' }));
      document.querySelector('[data-action="hint"]')?.addEventListener('click', () => vscode.postMessage({ type: 'requestHint', stepId: step.id }));
      document.querySelector('[data-action="solution"]')?.addEventListener('click', () => vscode.postMessage({ type: 'showSolution', stepId: step.id }));
      document.querySelector('[data-action="reset"]')?.addEventListener('click', () => vscode.postMessage({ type: 'resetLesson' }));
      document.querySelector('[data-action="nextDaily"]')?.addEventListener('click', () => vscode.postMessage({ type: 'nextDaily' }));
    }

    function nextStepId(currentId) {
      const index = state.lesson.steps.findIndex((step) => step.id === currentId);
      return state.lesson.steps[Math.min(index + 1, state.lesson.steps.length - 1)]?.id || currentId;
    }

    function escapeHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[char]);
    }
    function escapeAttr(value) {
      return escapeHtml(value).replace(new RegExp(String.fromCharCode(96), 'g'), '&#96;');
    }
  </script>
</body>
</html>`;
  }
}

type WebviewMessage =
  | { type: 'ready' }
  | { type: 'openStep'; stepId: string }
  | { type: 'submitQuiz'; stepId: string; choiceId: string }
  | { type: 'submitDrill' }
  | { type: 'requestHint'; stepId: string }
  | { type: 'showSolution'; stepId: string }
  | { type: 'resetLesson' }
  | { type: 'nextDaily' };

interface WebviewFeedback {
  message: string;
  details?: string;
  passed: boolean;
  stepId: string;
  streak?: number;
}

function sanitizeLesson(lesson: LoadedLesson): unknown {
  return {
    id: lesson.id,
    title: lesson.title,
    description: lesson.description,
    module: lesson.module,
    level: lesson.level,
    explanation: lesson.explanation,
    masteryThresholds: lesson.masteryThresholds,
    steps: lesson.steps.map((step) => ({
      id: step.id,
      kind: step.kind,
      title: step.title,
      prompt: step.prompt,
      body: step.body,
      quizKind: step.quizKind,
      skillKey: step.skillKey,
      choices: step.choices?.map((choice) => ({
        id: choice.id,
        text: choice.text
      })),
      starterFocus: step.starterFocus
    }))
  };
}

function getNonce(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i += 1) {
    text += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return text;
}
