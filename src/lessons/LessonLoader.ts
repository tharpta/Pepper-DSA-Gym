import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { CodeRep, LessonManifest, LessonRep, LoadedLesson } from './types';

export class LessonLoader {
  private lessons = new Map<string, LoadedLesson>();

  constructor(private readonly context: vscode.ExtensionContext) {}

  async loadAll(): Promise<LoadedLesson[]> {
    this.lessons.clear();
    const root = vscode.Uri.joinPath(this.context.extensionUri, 'lessons');

    let modules: string[];
    try {
      modules = await fs.readdir(root.fsPath);
    } catch {
      return [];
    }

    for (const moduleName of modules) {
      const modulePath = path.join(root.fsPath, moduleName);
      const moduleStat = await safeStat(modulePath);
      if (!moduleStat?.isDirectory()) {
        continue;
      }

      const lessonDirs = await fs.readdir(modulePath);
      for (const lessonDir of lessonDirs) {
        const lessonPath = path.join(modulePath, lessonDir);
        const lessonStat = await safeStat(lessonPath);
        if (!lessonStat?.isDirectory()) {
          continue;
        }

        const manifestPath = path.join(lessonPath, 'lesson.json');
        const manifestStat = await safeStat(manifestPath);
        if (!manifestStat?.isFile()) {
          continue;
        }

        const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as LessonManifest;
        const folderUri = vscode.Uri.file(lessonPath);
        const explanationMarkdown = await fs.readFile(path.join(lessonPath, manifest.files.explanation), 'utf8');
        const reps = await this.loadReps(lessonPath, folderUri, manifest.files.reps);
        const loaded: LoadedLesson = {
          ...manifest,
          folderUri,
          explanationMarkdown,
          reps
        };
        this.lessons.set(loaded.id, loaded);
      }
    }

    return this.getAll();
  }

  getAll(): LoadedLesson[] {
    return [...this.lessons.values()].sort((a, b) => {
      return (
        a.module.order - b.module.order ||
        a.level.order - b.level.order ||
        a.order - b.order ||
        a.title.localeCompare(b.title)
      );
    });
  }

  getLesson(id: string): LoadedLesson | undefined {
    return this.lessons.get(id);
  }

  getFirstLesson(): LoadedLesson | undefined {
    return this.getAll()[0];
  }

  private async loadReps(lessonPath: string, folderUri: vscode.Uri, repFiles: string[]): Promise<LessonRep[]> {
    const reps: LessonRep[] = [];
    for (const repFile of repFiles) {
      const bankPath = path.join(lessonPath, repFile);
      const bank = JSON.parse(await fs.readFile(bankPath, 'utf8')) as { reps: LessonRep[] };
      for (const rep of bank.reps) {
        if (rep.type === 'code') {
          reps.push(await this.loadCodeRep(lessonPath, folderUri, rep as CodeRep));
        } else {
          reps.push(rep);
        }
      }
    }
    return reps;
  }

  private async loadCodeRep(lessonPath: string, folderUri: vscode.Uri, rep: CodeRep): Promise<CodeRep> {
    const assetPath = path.join(lessonPath, rep.assetDir);
    const checksUri = vscode.Uri.joinPath(folderUri, rep.assetDir, 'checks.json');
    return {
      ...rep,
      starter: await fs.readFile(path.join(assetPath, 'starter.py'), 'utf8'),
      visibleTests: await fs.readFile(path.join(assetPath, 'visible_tests.py'), 'utf8'),
      hiddenTests: await fs.readFile(path.join(assetPath, 'hidden_tests.py'), 'utf8'),
      checks: JSON.parse(await fs.readFile(checksUri.fsPath, 'utf8')),
      checksUri
    };
  }
}

async function safeStat(filePath: string): Promise<import('fs').Stats | undefined> {
  try {
    return await fs.stat(filePath);
  } catch {
    return undefined;
  }
}
