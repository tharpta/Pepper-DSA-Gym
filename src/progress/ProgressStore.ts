import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { CodeRep, EvaluationResult, LessonRep, LoadedLesson } from '../lessons/types';

export interface RepHistory {
  seen: number;
  attempts: number;
  firstTryCorrect: number;
  wrongCount: number;
  failedThreeTimes: number;
  gaveUp: boolean;
  completedOnce: boolean;
  weak: boolean;
  lastSeenAt?: string;
  lastAttemptedAt?: string;
  lastResult?: string;
}

export interface StageProgress {
  completed: boolean;
  streak: number;
  attempts: number;
  failures: number;
  recentSeenRepIds: string[];
  recentCountedRepIds: string[];
  currentRepId?: string;
  lastAttemptedAt?: string;
}

export interface LessonProgress {
  completed: boolean;
  lastAttemptedAt?: string;
  stages: Record<string, StageProgress>;
  reps: Record<string, RepHistory>;
}

export interface ProgressState {
  version: 2;
  lessons: Record<string, LessonProgress>;
}

interface AttemptRecord {
  timestamp: string;
  lessonId: string;
  stageId: string;
  repId: string;
  type: string;
  passed: boolean;
  status: string;
  message: string;
}

const RECENT_COUNT_GUARD = 3;
const RECENT_SEEN_LIMIT = 8;

const defaultRepHistory = (): RepHistory => ({
  seen: 0,
  attempts: 0,
  firstTryCorrect: 0,
  wrongCount: 0,
  failedThreeTimes: 0,
  gaveUp: false,
  completedOnce: false,
  weak: false
});

const defaultStageProgress = (): StageProgress => ({
  completed: false,
  streak: 0,
  attempts: 0,
  failures: 0,
  recentSeenRepIds: [],
  recentCountedRepIds: []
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
      return { version: 2, lessons: {} };
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    try {
      const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as Partial<ProgressState>;
      if (parsed.version !== 2 || !parsed.lessons) {
        return { version: 2, lessons: {} };
      }
      return parsed as ProgressState;
    } catch {
      return { version: 2, lessons: {} };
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

  async markStageComplete(lesson: LoadedLesson, stageId: string, message: string): Promise<StageProgress> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stage = this.ensureStageProgress(lessonProgress, stageId);
    const now = new Date().toISOString();

    stage.completed = true;
    stage.streak = Math.max(stage.streak, this.requiredStreak(lesson, stageId));
    stage.lastAttemptedAt = now;
    lessonProgress.lastAttemptedAt = now;
    lessonProgress.completed = this.isLessonComplete(lesson, lessonProgress);

    await this.writeState(state);
    await this.appendAttempt({
      timestamp: now,
      lessonId: lesson.id,
      stageId,
      repId: stageId,
      type: 'stage',
      passed: true,
      status: 'stage-complete',
      message
    });
    this.changedEmitter.fire();
    return stage;
  }

  async selectNextRep(lesson: LoadedLesson, stageId: string, excludeRepId?: string): Promise<LessonRep | undefined> {
    const reps = lesson.reps.filter((rep) => rep.stageId === stageId);
    if (reps.length === 0) {
      return undefined;
    }

    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stage = this.ensureStageProgress(lessonProgress, stageId);
    const selected = chooseRep(reps, lessonProgress, stage, excludeRepId);
    const history = this.ensureRepHistory(lessonProgress, selected.id);
    const now = new Date().toISOString();

    history.seen += 1;
    history.lastSeenAt = now;
    stage.currentRepId = selected.id;
    stage.recentSeenRepIds = pushRecent(stage.recentSeenRepIds, selected.id, RECENT_SEEN_LIMIT);

    await this.writeState(state);
    this.changedEmitter.fire();
    return selected;
  }

  async recordQuizAnswer(
    lesson: LoadedLesson,
    rep: LessonRep,
    correct: boolean,
    tryNumber: number,
    exhausted: boolean,
    message: string
  ): Promise<{ stage: StageProgress; rep: RepHistory; countedForStreak: boolean }> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stage = this.ensureStageProgress(lessonProgress, rep.stageId);
    const history = this.ensureRepHistory(lessonProgress, rep.id);
    const now = new Date().toISOString();
    let countedForStreak = false;

    stage.attempts += 1;
    history.attempts += 1;
    stage.lastAttemptedAt = now;
    history.lastAttemptedAt = now;
    lessonProgress.lastAttemptedAt = now;

    if (correct) {
      history.completedOnce = true;
      history.lastResult = tryNumber === 1 ? 'firstTryCorrect' : 'lateCorrect';
      if (tryNumber === 1 && canCountRep(stage, rep.id)) {
        stage.streak += 1;
        history.firstTryCorrect += 1;
        history.weak = false;
        stage.recentCountedRepIds = pushRecent(stage.recentCountedRepIds, rep.id, RECENT_COUNT_GUARD);
        countedForStreak = true;
      } else if (tryNumber > 1) {
        history.weak = true;
      }
    } else {
      history.wrongCount += 1;
      history.lastResult = exhausted ? 'failedThreeTimes' : 'wrong';
      if (tryNumber === 1) {
        stage.streak = 0;
      }
      if (exhausted) {
        stage.failures += 1;
        history.failedThreeTimes += 1;
        history.weak = true;
      }
    }

    stage.completed = stage.streak >= this.requiredStreak(lesson, rep.stageId);
    lessonProgress.completed = this.isLessonComplete(lesson, lessonProgress);
    await this.writeState(state);
    await this.appendAttempt({
      timestamp: now,
      lessonId: lesson.id,
      stageId: rep.stageId,
      repId: rep.id,
      type: rep.type,
      passed: correct,
      status: correct ? (countedForStreak ? 'passed-counted' : 'passed-late') : (exhausted ? 'failed' : 'wrong'),
      message
    });
    this.changedEmitter.fire();
    return { stage, rep: history, countedForStreak };
  }

  async recordCodeSubmission(
    lesson: LoadedLesson,
    rep: CodeRep,
    result: EvaluationResult,
    firstMeaningfulAttempt: boolean
  ): Promise<{ stage: StageProgress; rep: RepHistory; countedForStreak: boolean }> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stage = this.ensureStageProgress(lessonProgress, rep.stageId);
    const history = this.ensureRepHistory(lessonProgress, rep.id);
    const now = new Date().toISOString();
    let countedForStreak = false;

    stage.attempts += 1;
    history.attempts += 1;
    stage.lastAttemptedAt = now;
    history.lastAttemptedAt = now;
    lessonProgress.lastAttemptedAt = now;

    if (result.passed) {
      history.completedOnce = true;
      history.lastResult = firstMeaningfulAttempt ? 'firstTryCorrect' : 'lateCorrect';
      if (firstMeaningfulAttempt && canCountRep(stage, rep.id)) {
        stage.streak += 1;
        history.firstTryCorrect += 1;
        history.weak = false;
        stage.recentCountedRepIds = pushRecent(stage.recentCountedRepIds, rep.id, RECENT_COUNT_GUARD);
        countedForStreak = true;
      } else {
        history.weak = true;
      }
    } else if (resetsConceptStreak(result.status)) {
      stage.streak = 0;
      stage.failures += 1;
      history.wrongCount += 1;
      history.weak = true;
      history.lastResult = result.status;
    } else {
      history.lastResult = result.status;
    }

    stage.completed = stage.streak >= this.requiredStreak(lesson, rep.stageId);
    lessonProgress.completed = this.isLessonComplete(lesson, lessonProgress);
    await this.writeState(state);
    await this.appendAttempt({
      timestamp: now,
      lessonId: lesson.id,
      stageId: rep.stageId,
      repId: rep.id,
      type: rep.type,
      passed: result.passed,
      status: result.status,
      message: result.message
    });
    this.changedEmitter.fire();
    return { stage, rep: history, countedForStreak };
  }

  async recordGiveUp(lesson: LoadedLesson, rep: LessonRep, message: string): Promise<{ stage: StageProgress; rep: RepHistory }> {
    const state = await this.getState();
    const lessonProgress = this.ensureLessonProgress(state, lesson);
    const stage = this.ensureStageProgress(lessonProgress, rep.stageId);
    const history = this.ensureRepHistory(lessonProgress, rep.id);
    const now = new Date().toISOString();

    stage.streak = 0;
    stage.failures += 1;
    stage.lastAttemptedAt = now;
    history.gaveUp = true;
    history.weak = true;
    history.lastAttemptedAt = now;
    history.lastResult = 'gaveUp';
    lessonProgress.lastAttemptedAt = now;

    await this.writeState(state);
    await this.appendAttempt({
      timestamp: now,
      lessonId: lesson.id,
      stageId: rep.stageId,
      repId: rep.id,
      type: rep.type,
      passed: false,
      status: 'gaveUp',
      message
    });
    this.changedEmitter.fire();
    return { stage, rep: history };
  }

  async getWorkedLessonIds(): Promise<string[]> {
    const state = await this.getState();
    return Object.entries(state.lessons)
      .filter(([, progress]) => Boolean(progress.lastAttemptedAt))
      .sort((a, b) => (b[1].lastAttemptedAt ?? '').localeCompare(a[1].lastAttemptedAt ?? ''))
      .map(([lessonId]) => lessonId);
  }

  async pickWeakRep(lessons: LoadedLesson[]): Promise<{ lesson: LoadedLesson; rep: LessonRep } | undefined> {
    const state = await this.getState();
    const worked = new Set(await this.getWorkedLessonIds());
    const candidates = lessons
      .filter((lesson) => worked.has(lesson.id))
      .flatMap((lesson) => lesson.reps.map((rep) => ({
        lesson,
        rep,
        history: state.lessons[lesson.id]?.reps[rep.id]
      })))
      .filter((candidate) => candidate.history?.weak);

    if (candidates.length === 0) {
      return undefined;
    }

    candidates.sort((a, b) => {
      const aHistory = a.history ?? defaultRepHistory();
      const bHistory = b.history ?? defaultRepHistory();
      return (
        Number(bHistory.gaveUp) - Number(aHistory.gaveUp) ||
        bHistory.failedThreeTimes - aHistory.failedThreeTimes ||
        bHistory.wrongCount - aHistory.wrongCount ||
        (aHistory.lastSeenAt ?? '').localeCompare(bHistory.lastSeenAt ?? '')
      );
    });

    return { lesson: candidates[0].lesson, rep: candidates[0].rep };
  }

  requiredStreak(lesson: LoadedLesson, stageId: string): number {
    const stage = lesson.stages.find((candidate) => candidate.id === stageId);
    return stage?.threshold ?? lesson.masteryThresholds[stageId as keyof typeof lesson.masteryThresholds] ?? 1;
  }

  getStageLockReason(lesson: LoadedLesson, progress: LessonProgress, stageId: string): string | undefined {
    if (progress.completed) {
      return undefined;
    }
    const ordered = [...lesson.stages].sort((a, b) => a.order - b.order);
    const index = ordered.findIndex((stage) => stage.id === stageId);
    if (index <= 0) {
      return undefined;
    }

    for (const prior of ordered.slice(0, index)) {
      if (!progress.stages[prior.id]?.completed) {
        return `Locked. Finish ${prior.title} first.`;
      }
    }
    return undefined;
  }

  private ensureLessonProgress(state: ProgressState, lesson: LoadedLesson): LessonProgress {
    const existing = state.lessons[lesson.id];
    if (existing) {
      for (const stage of lesson.stages) {
        this.ensureStageProgress(existing, stage.id);
      }
      return existing;
    }
    const fresh: LessonProgress = { completed: false, stages: {}, reps: {} };
    for (const stage of lesson.stages) {
      this.ensureStageProgress(fresh, stage.id);
    }
    state.lessons[lesson.id] = fresh;
    return fresh;
  }

  private ensureStageProgress(lessonProgress: LessonProgress, stageId: string): StageProgress {
    lessonProgress.stages[stageId] ??= defaultStageProgress();
    return lessonProgress.stages[stageId];
  }

  private ensureRepHistory(lessonProgress: LessonProgress, repId: string): RepHistory {
    lessonProgress.reps[repId] ??= defaultRepHistory();
    return lessonProgress.reps[repId];
  }

  private isLessonComplete(lesson: LoadedLesson, progress: LessonProgress): boolean {
    return lesson.stages
      .every((stage) => progress.stages[stage.id]?.completed);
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

function chooseRep(reps: LessonRep[], lessonProgress: LessonProgress, stage: StageProgress, excludeRepId?: string): LessonRep {
  const scored = reps.map((rep) => {
    const history = lessonProgress.reps[rep.id] ?? defaultRepHistory();
    const recentIndex = stage.recentSeenRepIds.indexOf(rep.id);
    const recentlySeenPenalty = recentIndex === -1 ? 0 : 20 + (RECENT_SEEN_LIMIT - recentIndex);
    const excludePenalty = rep.id === excludeRepId ? 100 : 0;
    const weakBoost = history.weak ? -40 : 0;
    const neverSeenBoost = history.seen === 0 ? -12 : 0;
    return {
      rep,
      score: recentlySeenPenalty + excludePenalty + weakBoost + neverSeenBoost + Math.random()
    };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored[0].rep;
}

function canCountRep(stage: StageProgress, repId: string): boolean {
  return !stage.recentCountedRepIds.includes(repId);
}

function pushRecent(values: string[], value: string, limit: number): string[] {
  return [value, ...values.filter((candidate) => candidate !== value)].slice(0, limit);
}

function resetsConceptStreak(status: string): boolean {
  return status === 'visibleFailed' || status === 'hiddenFailed' || status === 'patternFailed';
}
