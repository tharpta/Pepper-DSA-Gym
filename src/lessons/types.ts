import * as vscode from 'vscode';

export type StageKind = 'explanation' | 'practice' | 'fromScratch' | 'mastery';
export type RepKind = 'quiz' | 'code';
export type QuizRepKind = 'recognition' | 'codeChoice' | 'bugFinding';
export type CodeRepKind = 'fillIn' | 'bugfix' | 'fromScratch' | 'mastery';

export interface MasteryThresholds {
  practice: number;
  fromScratch: number;
  mastery: number;
}

export interface LessonStage {
  id: string;
  title: string;
  kind: StageKind;
  order: number;
  threshold?: number;
  summary?: string;
}

export interface QuizChoice {
  id: string;
  text: string;
  correct: boolean;
  feedback: string;
}

interface BaseRep {
  id: string;
  stageId: string;
  title: string;
  prompt: string;
  hint?: string;
  wrongFeedback?: string;
  teachingAfterThreeMisses?: string;
  successFeedback?: string;
  solution?: string;
}

export interface QuizRep extends BaseRep {
  type: 'quiz';
  quizKind: QuizRepKind;
  choices: QuizChoice[];
}

export interface CodeRep extends BaseRep {
  type: 'code';
  codeKind: CodeRepKind;
  assetDir: string;
  functionName: string;
  starter: string;
  visibleTests: string;
  hiddenTests: string;
  checks: unknown;
  checksUri: vscode.Uri;
}

export type LessonRep = QuizRep | CodeRep;

export interface LessonManifest {
  id: string;
  title: string;
  summary: string;
  description: string;
  order: number;
  module: {
    id: string;
    title: string;
    order: number;
  };
  level: {
    id: string;
    title: string;
    order: number;
  };
  stages: LessonStage[];
  masteryThresholds: MasteryThresholds;
  files: {
    explanation: string;
    reps: string[];
  };
}

export interface LoadedLesson extends LessonManifest {
  folderUri: vscode.Uri;
  explanationMarkdown: string;
  reps: LessonRep[];
}

export type EvaluationStatus =
  | 'passed'
  | 'syntaxError'
  | 'visibleFailed'
  | 'hiddenFailed'
  | 'patternFailed'
  | 'environmentError'
  | 'notADrill';

export interface EvaluationResult {
  status: EvaluationStatus;
  passed: boolean;
  message: string;
  details?: string;
  stdout?: string;
  stderr?: string;
  syntaxError?: boolean;
  patternFailure?: boolean;
}
