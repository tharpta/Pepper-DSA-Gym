import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { LessonManifest, LoadedLesson } from './types';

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
        const checksUri = vscode.Uri.joinPath(folderUri, 'checks.json');
        const loaded: LoadedLesson = {
          ...manifest,
          folderUri,
          starter: await fs.readFile(path.join(lessonPath, 'starter.py'), 'utf8'),
          visibleTests: await fs.readFile(path.join(lessonPath, 'visible_tests.py'), 'utf8'),
          hiddenTests: await fs.readFile(path.join(lessonPath, 'hidden_tests.py'), 'utf8'),
          checks: JSON.parse(await fs.readFile(checksUri.fsPath, 'utf8')),
          checksUri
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
}

async function safeStat(filePath: string): Promise<import('fs').Stats | undefined> {
  try {
    return await fs.stat(filePath);
  } catch {
    return undefined;
  }
}
