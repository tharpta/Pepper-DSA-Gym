import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { EvaluationResult, LessonStep, LoadedLesson, SkillKey } from '../lessons/types';

export interface StepProgress {
  completed: boolean;
  streak: number;
  attempts: number;
  failures: number;
  hintsUsed: number;
  solutionViewed: boolean;
  score: number;
  lastAttemptedAt?: string;
}

export interface LessonProgress {
  completed: boolean;
  lastAttemptedAt?: string;
  steps: Record<string, StepProgress>;
}

export interface ProgressState {
  version: 1;
  lessons: Record<string, LessonProgress>;
}

interface AttemptRecord {
  timestamp: string;
  lessonId: string;
  stepId: string;
  kind: string;
  passed: boolean;
  status: string;
  message: string;
}

const defaultStepProgress = (): StepProgress => ({
  completed: false,
  streak: 0,
  attempts: 0,
  failures: 0,
  hintsUsed: 0,
  solutionViewed: false,
  score: 100
});

export class ProgressStore {
  private readonly changedEmitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changedEmitter.event;

  getWorkspaceRoot(): vscode.Uri | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri;
  }

  async getState(): Promise<ProgressState> {
    const file = this.progressFile();
    if (!file) {
      return { version: 1, lessons: {} };
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    try {
      return JSON.parse(await fs.readFile(file, 'utf8')) as ProgressState;
    } catch {
      return { version: 1, lessons: {} };
    }
  }

  async getLessonProgress(lesson: LoadedLesson): Promise<LessonProgress> {
    const state = await this.getState();
    return this.ensureLessonProgress(state, lesson);
  }

  async resetLesson(lesson: LoadedLesson): Promise<void> {
    const state = await this.getState();
    delete state.lessons[lesson.id];
    await this.writeState(state);
    this.changedEmitter.fire();
  }

  async recordQuizResult(lesson: LoadedLesson, step: LessonStep, correct: boolean, message: string): Promise<StepProgress> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stepProgress = this.ensureStepProgress(lessonProgress, step.id);
    const now = new Date().toISOString();

    stepProgress.attempts += 1;
    stepProgress.lastAttemptedAt = now;
    lessonProgress.lastAttemptedAt = now;

    if (correct) {
      stepProgress.streak += 1;
    } else {
      stepProgress.streak = 0;
      stepProgress.failures += 1;
    }

    stepProgress.completed = stepProgress.streak >= this.requiredStreak(lesson, step, stepProgress);
    stepProgress.score = this.calculateScore(stepProgress);
    lessonProgress.completed = this.isLessonComplete(lesson, lessonProgress);

    await this.writeState(state);
    await this.appendAttempt({
      timestamp: now,
      lessonId: lesson.id,
      stepId: step.id,
      kind: step.kind,
      passed: correct,
      status: correct ? 'passed' : 'failed',
      message
    });
    this.changedEmitter.fire();
    return stepProgress;
  }

  async recordSubmission(lesson: LoadedLesson, step: LessonStep, result: EvaluationResult): Promise<StepProgress> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stepProgress = this.ensureStepProgress(lessonProgress, step.id);
    const now = new Date().toISOString();

    stepProgress.attempts += 1;
    stepProgress.lastAttemptedAt = now;
    lessonProgress.lastAttemptedAt = now;

    if (result.passed) {
      stepProgress.streak += 1;
    } else if (resetsConceptStreak(result.status)) {
      stepProgress.streak = 0;
      stepProgress.failures += 1;
    }

    stepProgress.completed = stepProgress.streak >= this.requiredStreak(lesson, step, stepProgress);
    stepProgress.score = this.calculateScore(stepProgress);
    lessonProgress.completed = this.isLessonComplete(lesson, lessonProgress);

    await this.writeState(state);
    await this.appendAttempt({
      timestamp: now,
      lessonId: lesson.id,
      stepId: step.id,
      kind: step.kind,
      passed: result.passed,
      status: result.status,
      message: result.message
    });
    this.changedEmitter.fire();
    return stepProgress;
  }

  async recordHint(lesson: LoadedLesson, step: LessonStep): Promise<StepProgress> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stepProgress = this.ensureStepProgress(lessonProgress, step.id);
    stepProgress.hintsUsed += 1;
    stepProgress.score = this.calculateScore(stepProgress);
    await this.writeState(state);
    this.changedEmitter.fire();
    return stepProgress;
  }

  async recordSolutionViewed(lesson: LoadedLesson, step: LessonStep): Promise<StepProgress> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stepProgress = this.ensureStepProgress(lessonProgress, step.id);
    stepProgress.solutionViewed = true;
    stepProgress.completed = stepProgress.streak >= this.requiredStreak(lesson, step, stepProgress);
    stepProgress.score = this.calculateScore(stepProgress);
    await this.writeState(state);
    this.changedEmitter.fire();
    return stepProgress;
  }

  async getWorkedLessonIds(): Promise<string[]> {
    const state = await this.getState();
    return Object.entries(state.lessons)
      .filter(([, progress]) => Boolean(progress.lastAttemptedAt))
      .sort((a, b) => (b[1].lastAttemptedAt ?? '').localeCompare(a[1].lastAttemptedAt ?? ''))
      .map(([lessonId]) => lessonId);
  }

  async pickWeakStep(lessons: LoadedLesson[]): Promise<{ lesson: LoadedLesson; step: LessonStep } | undefined> {
    const state = await this.getState();
    const worked = new Set(await this.getWorkedLessonIds());
    const candidates = lessons
      .filter((lesson) => worked.has(lesson.id))
      .flatMap((lesson) => lesson.steps
        .filter((step) => step.kind !== 'explanation')
        .map((step) => ({ lesson, step, progress: state.lessons[lesson.id]?.steps[step.id] })));

    if (candidates.length === 0) {
      return undefined;
    }

    candidates.sort((a, b) => {
      const aProgress = a.progress ?? defaultStepProgress();
      const bProgress = b.progress ?? defaultStepProgress();
      return (
        Number(aProgress.completed) - Number(bProgress.completed) ||
        bProgress.failures - aProgress.failures ||
        aProgress.streak - bProgress.streak ||
        aProgress.score - bProgress.score
      );
    });

    return { lesson: candidates[0].lesson, step: candidates[0].step };
  }

  requiredStreak(lesson: LoadedLesson, step: LessonStep, progress?: StepProgress): number {
    const key = step.skillKey;
    let base = 1;
    if (key && key in lesson.masteryThresholds) {
      base = lesson.masteryThresholds[key as keyof typeof lesson.masteryThresholds] ?? 1;
    }
    return base + (progress?.solutionViewed ? 2 : 0);
  }

  private ensureLessonProgress(state: ProgressState, lesson: LoadedLesson): LessonProgress {
    const existing = state.lessons[lesson.id];
    if (existing) {
      return existing;
    }
    const fresh: LessonProgress = { completed: false, steps: {} };
    state.lessons[lesson.id] = fresh;
    return fresh;
  }

  private ensureStepProgress(lessonProgress: LessonProgress, stepId: string): StepProgress {
    lessonProgress.steps[stepId] ??= defaultStepProgress();
    return lessonProgress.steps[stepId];
  }

  private isLessonComplete(lesson: LoadedLesson, progress: LessonProgress): boolean {
    return lesson.steps
      .filter((step) => step.kind !== 'explanation')
      .every((step) => progress.steps[step.id]?.completed);
  }

  private calculateScore(progress: StepProgress): number {
    const hintPenalty = Math.min(progress.hintsUsed * 10, 50);
    const solutionPenalty = progress.solutionViewed ? 30 : 0;
    return Math.max(0, 100 - hintPenalty - solutionPenalty);
  }

  private async writeState(state: ProgressState): Promise<void> {
    const file = this.progressFile();
    if (!file) {
      throw new Error('Open a workspace folder before using Pepper DSA.');
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  }

  private async appendAttempt(record: AttemptRecord): Promise<void> {
    const file = this.attemptsFile();
    if (!file) {
      return;
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    let attempts: AttemptRecord[] = [];
    try {
      attempts = JSON.parse(await fs.readFile(file, 'utf8')) as AttemptRecord[];
    } catch {
      attempts = [];
    }
    attempts.push(record);
    await fs.writeFile(file, `${JSON.stringify(attempts, null, 2)}\n`, 'utf8');
  }

  private pepperDir(): string | undefined {
    const root = this.getWorkspaceRoot();
    return root ? path.join(root.fsPath, '.pepper-dsa') : undefined;
  }

  private progressFile(): string | undefined {
    const dir = this.pepperDir();
    return dir ? path.join(dir, 'progress.json') : undefined;
  }

  private attemptsFile(): string | undefined {
    const dir = this.pepperDir();
    return dir ? path.join(dir, 'attempts.json') : undefined;
  }
}

function resetsConceptStreak(status: string): boolean {
  return status === 'visibleFailed' || status === 'hiddenFailed' || status === 'patternFailed';
}
