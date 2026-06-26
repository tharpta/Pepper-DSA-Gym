import * as vscode from 'vscode';

export type StepKind = 'explanation' | 'quiz' | 'coding' | 'masteryGate';
export type QuizKind = 'recognition' | 'codeChoice' | 'bugFinding';
export type SkillKey = 'recognition' | 'correctCodeSelection' | 'bugFinding' | 'fillInCode' | 'fromScratch' | 'masteryGate';

export interface MasteryThresholds {
  recognition: number;
  correctCodeSelection: number;
  bugFinding: number;
  fillInCode: number;
  fromScratch: number;
  masteryGate?: number;
}

export interface QuizChoice {
  id: string;
  text: string;
  correct: boolean;
  feedback: string;
}

export interface LessonStep {
  id: string;
  kind: StepKind;
  title: string;
  prompt?: string;
  body?: string;
  quizKind?: QuizKind;
  skillKey?: SkillKey;
  choices?: QuizChoice[];
  starterFocus?: string;
  hints?: string[];
  solution?: string;
}

export interface LessonManifest {
  id: string;
  title: string;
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
  explanation: string;
  masteryThresholds: MasteryThresholds;
  steps: LessonStep[];
}

export interface LoadedLesson extends LessonManifest {
  folderUri: vscode.Uri;
  starter: string;
  visibleTests: string;
  hiddenTests: string;
  checks: unknown;
  checksUri: vscode.Uri;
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
