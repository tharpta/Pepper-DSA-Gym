import * as vscode from 'vscode';
import { DrillService } from '../commands/DrillService';
import { LessonLoader } from '../lessons/LessonLoader';
import { CodeRep, LessonRep, LoadedLesson } from '../lessons/types';
import { ProgressStore } from '../progress/ProgressStore';
import { PythonRunner } from '../runner/PythonRunner';

export class LessonPanel {
  private static current: LessonPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private lesson: LoadedLesson;
  private currentStageId: string;
  private currentRep: LessonRep | undefined;
  private currentTry = 1;
  private awaitingNext = false;
  private codeMeaningfulAttempts = 0;
  private feedback: WebviewFeedback | undefined;
  private dailyMode = false;

  static async openLesson(
    context: vscode.ExtensionContext,
    loader: LessonLoader,
    progress: ProgressStore,
    drillService: DrillService,
    runner: PythonRunner,
    lessonId?: string,
    stageId?: string
  ): Promise<LessonPanel> {
    const lesson = (lessonId ? loader.getLesson(lessonId) : loader.getFirstLesson()) ?? loader.getFirstLesson();
    if (!lesson) {
      throw new Error('No Pepper DSA lessons were found.');
    }

    if (LessonPanel.current) {
      LessonPanel.current.dailyMode = false;
      if (LessonPanel.current.lesson.id === lesson.id) {
        if (stageId) {
          await LessonPanel.current.openStage(stageId);
        } else {
          await LessonPanel.current.postState();
        }
      } else {
        await LessonPanel.current.setLesson(lesson, stageId);
      }
      LessonPanel.current.panel.reveal(vscode.ViewColumn.One);
      return LessonPanel.current;
    }

    LessonPanel.current = new LessonPanel(context, loader, progress, drillService, runner, lesson, stageId);
    await LessonPanel.current.ensureStageReady();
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
    const weak = await progress.pickWeakRep(loader.getAll());
    if (!weak) {
      void vscode.window.showInformationMessage('No weak reps yet. Do some practice first.');
      return undefined;
    }

    const panel = await LessonPanel.openLesson(context, loader, progress, drillService, runner, weak.lesson.id, weak.rep.stageId);
    panel.dailyMode = true;
    panel.currentRep = weak.rep;
    panel.resetLocalRepState();
    await panel.prepareRep(weak.rep);
    await panel.postState({ message: 'Weak rep loaded. Fix it.', passed: false });
    return panel;
  }

  static async submitCurrent(): Promise<void> {
    await LessonPanel.current?.submitCode();
  }

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly loader: LessonLoader,
    private readonly progress: ProgressStore,
    private readonly drillService: DrillService,
    private readonly runner: PythonRunner,
    lesson: LoadedLesson,
    stageId?: string
  ) {
    this.lesson = lesson;
    this.currentStageId = stageId ?? lesson.stages[0]?.id ?? 'explanation';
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

  private async setLesson(lesson: LoadedLesson, stageId?: string): Promise<void> {
    this.lesson = lesson;
    this.currentStageId = stageId ?? lesson.stages[0]?.id ?? 'explanation';
    this.currentRep = undefined;
    this.feedback = undefined;
    this.resetLocalRepState();
    await this.ensureStageReady();
    await this.postState();
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        await this.postState();
        return;
      case 'openStage':
        await this.openStage(message.stageId);
        return;
      case 'markExplanationComplete':
        await this.markExplanationComplete();
        return;
      case 'chooseChoice':
        await this.chooseChoice(message.choiceId);
        return;
      case 'submitCode':
        await this.submitCode();
        return;
      case 'nextRep':
        await this.nextRep();
        return;
      case 'requestHint':
        await this.showHint();
        return;
      case 'giveUp':
        await this.giveUp();
        return;
      case 'resetLesson':
        await this.resetLesson();
        return;
      case 'resetRep':
        await this.resetRep();
        return;
    }
  }

  private async openStage(stageId: string): Promise<void> {
    const progress = await this.progress.getLessonProgress(this.lesson);
    const lockReason = this.progress.getStageLockReason(this.lesson, progress, stageId);
    if (lockReason) {
      await this.postState({ message: lockReason, passed: false });
      return;
    }

    if (stageId === this.currentStageId) {
      if (this.currentRep?.type === 'code') {
        await this.drillService.focusDrill(this.lesson, this.currentRep);
      }
      await this.postState();
      return;
    }

    if (this.currentRep?.type === 'code' && !this.awaitingNext) {
      const answer = await vscode.window.showWarningMessage(
        'Switching reps will leave the current code rep. Continue?',
        { modal: false },
        'Switch Rep'
      );
      if (answer !== 'Switch Rep') {
        await this.postState({ message: 'Still on the current rep. Finish it or use Give Up.', passed: false });
        return;
      }
    }

    this.currentStageId = stageId;
    this.currentRep = undefined;
    this.feedback = undefined;
    this.resetLocalRepState();
    await this.ensureStageReady();
    await this.postState();
  }

  private async ensureStageReady(): Promise<void> {
    const stage = this.currentStage();
    if (!stage || stage.kind === 'explanation') {
      return;
    }
    const progress = await this.progress.getLessonProgress(this.lesson);
    const lockReason = this.progress.getStageLockReason(this.lesson, progress, stage.id);
    if (lockReason) {
      return;
    }

    if (this.currentRep?.stageId === stage.id) {
      await this.prepareRep(this.currentRep);
      return;
    }

    const currentRepId = progress.stages[stage.id]?.currentRepId;
    const currentRep = currentRepId ? this.lesson.reps.find((rep) => rep.id === currentRepId && rep.stageId === stage.id) : undefined;
    if (currentRep) {
      this.currentRep = currentRep;
      await this.prepareRep(currentRep);
    } else {
      await this.nextRep(undefined, false);
    }
  }

  private async nextRep(feedback?: WebviewFeedback, post = true): Promise<void> {
    const stage = this.currentStage();
    if (!stage || stage.kind === 'explanation') {
      await this.postState({ message: 'Finish the explanation first. Mark it read when ready.', passed: false });
      return;
    }
    if (post && this.currentRep && !this.awaitingNext) {
      await this.postState({ message: 'Finish this rep first. Submit an answer, or use Give Up.', passed: false });
      return;
    }
    const progress = await this.progress.getLessonProgress(this.lesson);
    const lockReason = this.progress.getStageLockReason(this.lesson, progress, stage.id);
    if (lockReason) {
      await this.postState({ message: lockReason, passed: false });
      return;
    }

    const selected = await this.progress.selectNextRep(this.lesson, this.currentStageId, this.currentRep?.id);
    this.currentRep = selected;
    this.feedback = feedback;
    this.resetLocalRepState();
    if (selected) {
      await this.prepareRep(selected);
    }
    if (post) {
      await this.postState(feedback ?? { message: 'Next rep. Eyes up.', passed: false });
    }
  }

  private async prepareRep(rep: LessonRep): Promise<void> {
    if (rep.type === 'code') {
      await this.drillService.createOrOpenDrill(this.lesson, rep);
    }
  }

  private async markExplanationComplete(): Promise<void> {
    const stage = this.currentStage();
    if (!stage || stage.kind !== 'explanation') {
      await this.postState({ message: 'This action only completes explanation sections.', passed: false });
      return;
    }
    await this.progress.markStageComplete(this.lesson, stage.id, 'Explanation marked read.');
    await this.postState({
      message: 'Explanation complete. Practice unlocked.',
      passed: true,
      countedForStreak: true
    });
  }

  private async chooseChoice(choiceId: string): Promise<void> {
    const rep = this.currentRep;
    if (!rep || rep.type !== 'quiz' || this.awaitingNext) {
      return;
    }
    const choice = rep.choices.find((candidate) => candidate.id === choiceId);
    if (!choice) {
      return;
    }

    if (choice.correct) {
      const result = await this.progress.recordQuizAnswer(
        this.lesson,
        rep,
        true,
        this.currentTry,
        false,
        choice.feedback
      );
      const counted = result.countedForStreak;
      this.awaitingNext = true;
      await this.postState({
        message: counted
          ? rep.successFeedback ?? 'Correct. Good rep.'
          : 'Correct, but not first try. Completed once. Streak unchanged.',
        details: choice.feedback,
        passed: true,
        countedForStreak: counted
      });
      return;
    }

    const exhausted = this.currentTry >= 3;
    const result = await this.progress.recordQuizAnswer(
      this.lesson,
      rep,
      false,
      this.currentTry,
      exhausted,
      choice.feedback
    );
    if (exhausted) {
      this.awaitingNext = true;
      await this.postState({
        message: 'No. Three misses. Read the coaching, then take the next rep.',
        details: rep.teachingAfterThreeMisses ?? choice.feedback,
        passed: false,
        countedForStreak: false,
        streak: result.stage.streak
      });
      return;
    }

    this.currentTry += 1;
    await this.postState({
      message: choice.feedback,
      details: `Try ${this.currentTry} of 3. First try is already gone, so this rep cannot add to your streak.`,
      passed: false,
      countedForStreak: false,
      streak: result.stage.streak
    });
  }

  private async submitCode(): Promise<void> {
    const rep = this.currentRep;
    if (!rep || rep.type !== 'code') {
      await this.postState({ message: 'This stage is not on a code rep right now.', passed: false });
      return;
    }

    const result = await this.runner.evaluate(this.lesson, rep);
    const meaningful = result.passed || result.status === 'visibleFailed' || result.status === 'hiddenFailed' || result.status === 'patternFailed';
    const firstMeaningfulAttempt = this.codeMeaningfulAttempts === 0;
    if (meaningful) {
      this.codeMeaningfulAttempts += 1;
    }
    const progress = await this.progress.recordCodeSubmission(this.lesson, rep, result, firstMeaningfulAttempt);
    if (result.passed) {
      this.awaitingNext = true;
    }
    await this.postState({
      message: result.passed && !progress.countedForStreak
        ? 'Correct, but not first meaningful try. Completed once. Streak unchanged.'
        : result.message,
      details: result.details,
      passed: result.passed,
      countedForStreak: progress.countedForStreak,
      streak: progress.stage.streak
    });
  }

  private async showHint(): Promise<void> {
    const rep = this.currentRep;
    if (!rep) {
      await this.postState({ message: 'No hint here. Read the explanation.', passed: false });
      return;
    }
    await this.postState({ message: rep.hint ?? 'No hint for this rep. Do the work.', passed: false });
  }

  private async giveUp(): Promise<void> {
    const rep = this.currentRep;
    if (!rep) {
      return;
    }
    await this.progress.recordGiveUp(this.lesson, rep, 'Gave up. Rep marked weak.');
    this.awaitingNext = true;
    await this.postState({
      message: 'Gave up. This rep is marked weak and will come back.',
      details: rep.solution ?? rep.teachingAfterThreeMisses ?? 'No bundled solution for this rep yet.',
      passed: false
    });
  }

  private async resetLesson(): Promise<void> {
    await this.progress.resetLesson(this.lesson);
    this.currentStageId = this.lesson.stages[0]?.id ?? 'explanation';
    this.currentRep = undefined;
    this.feedback = undefined;
    this.resetLocalRepState();
    await this.ensureStageReady();
    await this.postState({ message: 'Lesson progress reset.', passed: false });
  }

  private async resetRep(): Promise<void> {
    const rep = this.currentRep;
    if (rep?.type !== 'code') {
      await this.postState({ message: 'Reset Starter only applies to code reps.', passed: false });
      return;
    }
    await this.drillService.resetDrillFile(this.lesson, rep);
    this.resetLocalRepState();
    await this.postState({ message: 'Starter restored. Try the rep clean.', passed: false });
  }

  private resetLocalRepState(): void {
    this.currentTry = 1;
    this.awaitingNext = false;
    this.codeMeaningfulAttempts = 0;
  }

  private async postState(feedback?: WebviewFeedback): Promise<void> {
    if (feedback) {
      this.feedback = feedback;
    }
    const progress = await this.progress.getLessonProgress(this.lesson);
    const stageLocks = Object.fromEntries(
      this.lesson.stages.map((stage) => [
        stage.id,
        this.progress.getStageLockReason(this.lesson, progress, stage.id) ?? null
      ])
    );
    this.panel.title = this.dailyMode ? 'Pepper Daily Gym' : this.lesson.title;
    await this.panel.webview.postMessage({
      type: 'state',
      state: {
        lesson: sanitizeLesson(this.lesson),
        progress,
        currentStageId: this.currentStageId,
        currentRep: this.currentRep ? sanitizeRep(this.currentRep) : undefined,
        stageLocks,
        currentTry: this.currentTry,
        awaitingNext: this.awaitingNext,
        dailyMode: this.dailyMode,
        feedback: this.feedback
      }
    });
  }

  private currentStage() {
    return this.lesson.stages.find((stage) => stage.id === this.currentStageId);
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
      color-scheme: dark;
      --bg: #090b1f;
      --panel: #11142f;
      --panel-2: #171a3a;
      --text: #f8fbff;
      --muted: #a7b0d8;
      --cyan: #37f3ff;
      --pink: #ff4fd8;
      --orange: #ff9f43;
      --green: #35f29a;
      --red: #ff4b6e;
      --border: rgba(55, 243, 255, 0.22);
      --shadow: rgba(255, 79, 216, 0.2);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--text);
      background:
        linear-gradient(135deg, rgba(255, 79, 216, 0.08), transparent 32%),
        linear-gradient(315deg, rgba(55, 243, 255, 0.1), transparent 36%),
        var(--bg);
    }
    button {
      border: 1px solid var(--border);
      border-radius: 6px;
      min-height: 34px;
      padding: 7px 12px;
      font: inherit;
      color: var(--text);
      background: linear-gradient(180deg, rgba(55, 243, 255, 0.16), rgba(255, 79, 216, 0.1));
      cursor: pointer;
    }
    button:hover {
      border-color: var(--cyan);
      box-shadow: 0 0 0 1px rgba(55, 243, 255, 0.2), 0 0 18px var(--shadow);
    }
    button:disabled {
      opacity: 0.48;
      cursor: default;
      box-shadow: none;
    }
    button.secondary { background: rgba(255, 255, 255, 0.04); }
    .shell {
      display: grid;
      grid-template-columns: minmax(190px, 260px) minmax(0, 1fr);
      min-height: 100vh;
    }
    .rail {
      border-right: 1px solid var(--border);
      background: rgba(9, 11, 31, 0.82);
      padding: 14px 12px;
    }
    .brand {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-bottom: 14px;
    }
    .brand h1 {
      margin: 0;
      font-size: 16px;
      line-height: 1.2;
      letter-spacing: 0;
    }
    .brand .sub { color: var(--muted); font-size: 12px; }
    .stages { display: flex; flex-direction: column; gap: 7px; }
    .stage {
      display: grid;
      grid-template-columns: 18px minmax(0, 1fr) auto;
      gap: 8px;
      align-items: center;
      width: 100%;
      background: rgba(255, 255, 255, 0.035);
      text-align: left;
    }
    .stage.active {
      border-color: var(--pink);
      background: rgba(255, 79, 216, 0.11);
    }
    .stage.locked {
      opacity: 0.58;
      border-color: rgba(167, 176, 216, 0.22);
      background: rgba(255, 255, 255, 0.025);
    }
    .stage.locked:hover {
      border-color: var(--orange);
      box-shadow: none;
    }
    .dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      border: 1px solid var(--cyan);
      box-shadow: 0 0 12px rgba(55, 243, 255, 0.25);
    }
    .complete .dot { background: var(--green); border-color: var(--green); }
    .locked .dot { border-color: var(--orange); box-shadow: none; }
    .stage-name { overflow-wrap: anywhere; }
    .stage-score { color: var(--muted); font-size: 11px; }
    main {
      min-width: 0;
      padding: 0 22px 28px;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 5;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 0;
      backdrop-filter: blur(14px);
      background: linear-gradient(180deg, rgba(9, 11, 31, 0.96), rgba(9, 11, 31, 0.78));
      border-bottom: 1px solid rgba(55, 243, 255, 0.12);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      min-width: 0;
    }
    .chip {
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 5px 9px;
      color: var(--muted);
      background: rgba(255, 255, 255, 0.04);
      font-size: 12px;
      white-space: nowrap;
    }
    .chip.hot { color: var(--text); border-color: var(--pink); }
    .top-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .hero {
      padding: 22px 0 12px;
    }
    .meta {
      color: var(--cyan);
      font-size: 12px;
      text-transform: uppercase;
      font-weight: 700;
    }
    h2 {
      margin: 7px 0 8px;
      font-size: 26px;
      line-height: 1.18;
      letter-spacing: 0;
    }
    .summary { color: var(--muted); line-height: 1.45; max-width: 820px; }
    .panel {
      border: 1px solid var(--border);
      border-radius: 8px;
      background: linear-gradient(180deg, rgba(17, 20, 47, 0.96), rgba(23, 26, 58, 0.92));
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.24);
      padding: 18px;
      max-width: 920px;
    }
    .panel-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }
    .prompt {
      margin: 0 0 16px;
      white-space: pre-wrap;
      line-height: 1.55;
    }
    .choices {
      display: grid;
      gap: 9px;
    }
    .choice {
      color: var(--text);
      background: rgba(255, 255, 255, 0.05);
      min-height: 44px;
      white-space: normal;
      text-align: left;
    }
    .feedback {
      margin-top: 16px;
      border-left: 3px solid var(--orange);
      border-radius: 6px;
      background: rgba(255, 159, 67, 0.11);
      padding: 12px 13px;
      line-height: 1.45;
      max-width: 920px;
    }
    .feedback.good {
      border-left-color: var(--green);
      background: rgba(53, 242, 154, 0.1);
    }
    .feedback.bad {
      border-left-color: var(--red);
      background: rgba(255, 75, 110, 0.1);
    }
    .markdown {
      max-width: 860px;
      line-height: 1.58;
      color: #e7ebff;
    }
    .markdown h1, .markdown h2, .markdown h3 {
      color: var(--text);
      letter-spacing: 0;
    }
    .markdown code, pre {
      background: rgba(0, 0, 0, 0.28);
      border: 1px solid rgba(55, 243, 255, 0.16);
      border-radius: 6px;
    }
    .markdown code { padding: 1px 4px; }
    pre {
      overflow: auto;
      padding: 12px;
      white-space: pre-wrap;
    }
    details { margin-top: 10px; }
    summary { cursor: pointer; color: var(--cyan); }
    @media (max-width: 760px) {
      .shell { grid-template-columns: 1fr; }
      .rail { border-right: 0; border-bottom: 1px solid var(--border); }
      main { padding: 0 14px 22px; }
      .topbar { align-items: stretch; flex-direction: column; }
      .top-actions { justify-content: flex-start; }
    }
  </style>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let state;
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
      const stage = lesson.stages.find((candidate) => candidate.id === state.currentStageId) || lesson.stages[0];
      const rep = state.currentRep;
      const lockReason = stageLock(stage.id);
      const stageProgress = state.progress.stages[stage.id] || {};
      const required = stage.threshold || lesson.masteryThresholds[stage.id] || 1;
      document.getElementById('app').innerHTML = \`
        <div class="shell">
          <aside class="rail">
            <div class="brand">
              <h1>\${escapeHtml(lesson.title)}</h1>
              <div class="sub">\${escapeHtml(lesson.module.title)} / \${escapeHtml(lesson.level.title)}</div>
            </div>
            <div class="stages">\${lesson.stages.map((item) => stageButton(item)).join('')}</div>
          </aside>
          <main>
            \${topbar(stage, rep, stageProgress, required, lockReason)}
            <section class="hero">
              <div class="meta">\${escapeHtml(stage.title)}</div>
              <h2>\${escapeHtml(rep ? rep.title : lesson.title)}</h2>
              <div class="summary">\${escapeHtml(lockReason || (rep ? rep.prompt : lesson.summary))}</div>
            </section>
            \${lockReason ? lockedPanel(lockReason) : (stage.kind === 'explanation' ? explanationPanel(lesson, stageProgress) : repPanel(rep))}
            \${feedbackBlock(state.feedback)}
          </main>
        </div>\`;
      bindActions(rep);
    }

    function stageButton(stage) {
      const progress = state.progress.stages[stage.id] || {};
      const required = stage.threshold || state.lesson.masteryThresholds[stage.id] || 1;
      const locked = Boolean(stageLock(stage.id));
      const score = locked ? 'Locked' : (stage.kind === 'explanation' ? (progress.completed ? 'Done' : '') : \`\${progress.streak || 0}/\${required}\`);
      return \`<button class="stage \${stage.id === state.currentStageId ? 'active' : ''} \${progress.completed ? 'complete' : ''} \${locked ? 'locked' : ''}" data-stage="\${escapeAttr(stage.id)}" title="\${escapeAttr(stageLock(stage.id) || stage.summary || stage.title)}" aria-disabled="\${locked}">
        <span class="dot"></span>
        <span class="stage-name">\${escapeHtml(stage.title)}</span>
        <span class="stage-score">\${escapeHtml(score)}</span>
      </button>\`;
    }

    function topbar(stage, rep, progress, required, lockReason) {
      const isCode = rep && rep.type === 'code';
      const explanationDone = stage.kind === 'explanation' && progress.completed;
      return \`<div class="topbar">
        <div class="chips">
          <span class="chip hot">\${escapeHtml(stage.title)}</span>
          \${lockReason ? \`<span class="chip">Locked</span>\` : ''}
          \${rep ? \`<span class="chip">Active: \${escapeHtml(rep.title)}</span>\` : ''}
          \${isCode ? '<span class="chip">File pepper-dsa/current/solution.py</span>' : ''}
          \${stage.kind === 'explanation' ? \`<span class="chip">\${explanationDone ? 'Read' : 'Unread'}</span>\` : \`<span class="chip">Streak \${progress.streak || 0}/\${required}</span><span class="chip">Try \${state.currentTry}/3</span>\`}
        </div>
        <div class="top-actions">
          \${lockReason ? '' : explanationAction(stage, explanationDone)}
          \${!lockReason && isCode ? '<button data-action="submitCode">Submit</button><button class="secondary" data-action="resetRep">Reset Starter</button>' : ''}
          \${!lockReason && rep ? repActions() : ''}
          <button class="secondary" data-action="resetLesson">Reset Lesson</button>
        </div>
      </div>\`;
    }

    function explanationAction(stage, explanationDone) {
      if (stage.kind !== 'explanation') return '';
      return explanationDone
        ? '<button data-action="openPractice">Start Practice</button>'
        : '<button data-action="markExplanationComplete">Mark Read</button>';
    }

    function repActions() {
      return \`<button class="secondary" data-action="hint">Hint</button><button class="secondary" data-action="giveUp">Give Up</button><button data-action="nextRep" \${state.awaitingNext ? '' : 'disabled title="Finish this rep first"'}>Next Rep</button>\`;
    }

    function explanationPanel(lesson, progress) {
      return \`<section class="panel markdown">
        \${markdownToHtml(lesson.explanationMarkdown)}
        <div class="panel-actions">
          \${progress.completed ? '<button data-action="openPractice">Start Practice</button>' : '<button data-action="markExplanationComplete">Mark Read</button>'}
        </div>
      </section>\`;
    }

    function lockedPanel(reason) {
      return \`<section class="panel">
        <p class="prompt">\${escapeHtml(reason)}</p>
        <p class="summary">Stay on the rail. Finish the unlocked stage before this one opens.</p>
      </section>\`;
    }

    function repPanel(rep) {
      if (!rep) return '<section class="panel"><p>No reps in this stage yet.</p></section>';
      if (rep.type === 'quiz') {
        return \`<section class="panel">
          <p class="prompt">\${escapeHtml(rep.prompt)}</p>
          <div class="choices">\${rep.choices.map((choice) => \`<button class="choice" data-choice="\${escapeAttr(choice.id)}">\${escapeHtml(choice.text)}</button>\`).join('')}</div>
        </section>\`;
      }
      return \`<section class="panel">
        <p class="prompt">\${escapeHtml(rep.prompt)}</p>
        <p class="summary">Your active rep file is open in VS Code. Edit the Python file, then use Submit in the top bar.</p>
        <div class="panel-actions">
          <button data-action="submitCode">Submit</button>
          <button class="secondary" data-action="resetRep">Reset Starter</button>
        </div>
      </section>\`;
    }

    function feedbackBlock(feedback) {
      if (!feedback) return '';
      const details = feedback.details ? \`<details open><summary>Coaching</summary><pre>\${escapeHtml(feedback.details)}</pre></details>\` : '';
      const counted = feedback.countedForStreak ? '<div class="summary">Streak rep counted.</div>' : '';
      return \`<section class="feedback \${feedback.passed ? 'good' : 'bad'}">
        <strong>\${escapeHtml(feedback.message || '')}</strong>
        \${counted}
        \${details}
      </section>\`;
    }

    function bindActions(rep) {
      document.querySelectorAll('[data-stage]').forEach((button) => {
        button.addEventListener('click', () => vscode.postMessage({ type: 'openStage', stageId: button.dataset.stage }));
      });
      document.querySelectorAll('[data-choice]').forEach((button) => {
        button.addEventListener('click', () => vscode.postMessage({ type: 'chooseChoice', choiceId: button.dataset.choice }));
      });
      document.querySelectorAll('[data-action="submitCode"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'submitCode' })));
      document.querySelectorAll('[data-action="nextRep"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'nextRep' })));
      document.querySelectorAll('[data-action="hint"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'requestHint' })));
      document.querySelectorAll('[data-action="giveUp"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'giveUp' })));
      document.querySelectorAll('[data-action="resetLesson"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'resetLesson' })));
      document.querySelectorAll('[data-action="resetRep"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'resetRep' })));
      document.querySelectorAll('[data-action="openPractice"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'openStage', stageId: firstPracticeStageId() })));
      document.querySelectorAll('[data-action="markExplanationComplete"]').forEach((button) => button.addEventListener('click', () => vscode.postMessage({ type: 'markExplanationComplete' })));
    }

    function stageLock(stageId) {
      return state.stageLocks ? state.stageLocks[stageId] : null;
    }

    function firstPracticeStageId() {
      return (state.lesson.stages.find((stage) => stage.kind !== 'explanation') || state.lesson.stages[0]).id;
    }

    function markdownToHtml(markdown) {
      const lines = String(markdown || '').split(/\\r?\\n/);
      let html = '';
      let inList = false;
      let inCode = false;
      for (const line of lines) {
        if (line.startsWith(String.fromCharCode(96, 96, 96))) {
          html += inCode ? '</code></pre>' : '<pre><code>';
          inCode = !inCode;
          continue;
        }
        if (inCode) {
          html += escapeHtml(line) + '\\n';
          continue;
        }
        if (line.startsWith('### ')) html += '<h3>' + escapeHtml(line.slice(4)) + '</h3>';
        else if (line.startsWith('## ')) html += '<h2>' + escapeHtml(line.slice(3)) + '</h2>';
        else if (line.startsWith('# ')) html += '<h1>' + escapeHtml(line.slice(2)) + '</h1>';
        else if (line.startsWith('- ')) {
          if (!inList) { html += '<ul>'; inList = true; }
          html += '<li>' + inlineMarkdown(line.slice(2)) + '</li>';
        } else {
          if (inList) { html += '</ul>'; inList = false; }
          if (line.trim()) html += '<p>' + inlineMarkdown(line) + '</p>';
        }
      }
      if (inList) html += '</ul>';
      if (inCode) html += '</code></pre>';
      return html;
    }

    function inlineMarkdown(value) {
      const tick = String.fromCharCode(96);
      return escapeHtml(value).replace(new RegExp(tick + '([^' + tick + ']+)' + tick, 'g'), '<code>$1</code>');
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
  | { type: 'openStage'; stageId: string }
  | { type: 'markExplanationComplete' }
  | { type: 'chooseChoice'; choiceId: string }
  | { type: 'submitCode' }
  | { type: 'nextRep' }
  | { type: 'requestHint' }
  | { type: 'giveUp' }
  | { type: 'resetLesson' }
  | { type: 'resetRep' };

interface WebviewFeedback {
  message: string;
  details?: string;
  passed: boolean;
  countedForStreak?: boolean;
  streak?: number;
}

function sanitizeLesson(lesson: LoadedLesson): unknown {
  return {
    id: lesson.id,
    title: lesson.title,
    summary: lesson.summary,
    description: lesson.description,
    module: lesson.module,
    level: lesson.level,
    explanationMarkdown: lesson.explanationMarkdown,
    masteryThresholds: lesson.masteryThresholds,
    stages: lesson.stages
  };
}

function sanitizeRep(rep: LessonRep): unknown {
  if (rep.type === 'quiz') {
    return {
      id: rep.id,
      stageId: rep.stageId,
      title: rep.title,
      type: rep.type,
      quizKind: rep.quizKind,
      prompt: rep.prompt,
      hint: rep.hint,
      choices: rep.choices.map((choice) => ({
        id: choice.id,
        text: choice.text
      }))
    };
  }
  return {
    id: rep.id,
    stageId: rep.stageId,
    title: rep.title,
    type: rep.type,
    codeKind: rep.codeKind,
    prompt: rep.prompt,
    hint: rep.hint,
    functionName: rep.functionName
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
