import * as vscode from 'vscode';
import { DrillService } from './commands/DrillService';
import { LessonLoader } from './lessons/LessonLoader';
import { LoadedLesson } from './lessons/types';
import { ProgressStore } from './progress/ProgressStore';
import { PythonRunner } from './runner/PythonRunner';
import { PepperTreeProvider } from './tree/PepperTreeProvider';
import { LessonPanel } from './webview/LessonPanel';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const lessonLoader = new LessonLoader(context);
  await lessonLoader.loadAll();

  const progressStore = new ProgressStore();
  const drillService = new DrillService();
  const runner = new PythonRunner(context, drillService);
  const treeProvider = new PepperTreeProvider(lessonLoader, progressStore);
  void runner.ensurePythonEnv(true).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showWarningMessage(`Pepper could not prepare .pepper-dsa/.venv: ${message}`);
  });

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('pepperDsa.lessonTree', treeProvider),
    vscode.commands.registerCommand('pepperDsa.openLesson', async (lessonId?: string, stageId?: string) => {
      await runCommand(async () => {
        await LessonPanel.openLesson(context, lessonLoader, progressStore, drillService, runner, lessonId, stageId);
      });
    }),
    vscode.commands.registerCommand('pepperDsa.submit', async () => {
      await runCommand(async () => {
        await LessonPanel.submitCurrent();
      });
    }),
    vscode.commands.registerCommand('pepperDsa.resetLesson', async (lessonId?: string) => {
      await runCommand(async () => {
        const lesson = await pickLesson(lessonLoader, lessonId);
        if (!lesson) {
          return;
        }
        await progressStore.resetLesson(lesson);
        treeProvider.refresh();
        void vscode.window.showInformationMessage('Pepper reset the lesson progress.');
      });
    }),
    vscode.commands.registerCommand('pepperDsa.startDailyGym', async () => {
      await runCommand(async () => {
        await LessonPanel.openDailyGym(context, lessonLoader, progressStore, drillService, runner);
      });
    }),
    vscode.commands.registerCommand('pepperDsa.createPythonEnv', async () => {
      await runCommand(async () => {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
              title: 'Pepper DSA: creating .pepper-dsa/.venv and installing pytest',
              cancellable: false
            },
          async () => runner.ensurePythonEnv(false)
        );
        void vscode.window.showInformationMessage('Pepper local Python environment ready. pytest is installed.');
      });
    })
  );
}

export function deactivate(): void {
  // Nothing to clean up.
}

async function pickLesson(loader: LessonLoader, lessonId?: string): Promise<LoadedLesson | undefined> {
  if (lessonId) {
    const lesson = loader.getLesson(lessonId);
    if (lesson) {
      return lesson;
    }
  }

  const lessons = loader.getAll();
  if (lessons.length === 0) {
    void vscode.window.showErrorMessage('No Pepper DSA lessons were found.');
    return undefined;
  }
  if (lessons.length === 1) {
    return lessons[0];
  }

  const picked = await vscode.window.showQuickPick(
    lessons.map((lesson) => ({
      label: lesson.title,
      description: `${lesson.module.title} / ${lesson.level.title}`,
      lesson
    })),
    { placeHolder: 'Pick a lesson to reset' }
  );
  return picked?.lesson;
}

async function runCommand(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(message);
  }
}
