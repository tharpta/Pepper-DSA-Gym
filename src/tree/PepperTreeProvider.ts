import * as vscode from 'vscode';
import { LessonLoader } from '../lessons/LessonLoader';
import { LessonStage, LoadedLesson } from '../lessons/types';
import { ProgressStore } from '../progress/ProgressStore';

type TreeNode =
  | { kind: 'module'; id: string; title: string; order: number }
  | { kind: 'level'; id: string; moduleId: string; title: string; order: number }
  | { kind: 'lesson'; lesson: LoadedLesson }
  | { kind: 'stage'; lesson: LoadedLesson; stage: LessonStage };

export class PepperTreeProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly changedEmitter = new vscode.EventEmitter<TreeNode | undefined | null | void>();
  readonly onDidChangeTreeData = this.changedEmitter.event;

  constructor(
    private readonly lessonLoader: LessonLoader,
    private readonly progressStore: ProgressStore
  ) {
    this.progressStore.onDidChange(() => this.refresh());
  }

  refresh(): void {
    this.changedEmitter.fire();
  }

  async getTreeItem(element: TreeNode): Promise<vscode.TreeItem> {
    if (element.kind === 'module') {
      const item = new vscode.TreeItem(element.title, vscode.TreeItemCollapsibleState.Expanded);
      item.contextValue = 'pepperDsaModule';
      item.iconPath = new vscode.ThemeIcon('layers-active');
      return item;
    }

    if (element.kind === 'level') {
      const item = new vscode.TreeItem(element.title, vscode.TreeItemCollapsibleState.Expanded);
      item.contextValue = 'pepperDsaLevel';
      item.iconPath = new vscode.ThemeIcon('pulse');
      return item;
    }

    if (element.kind === 'lesson') {
      const progress = await this.progressStore.getLessonProgress(element.lesson);
      const item = new vscode.TreeItem(element.lesson.title, vscode.TreeItemCollapsibleState.Expanded);
      item.description = progress.completed ? 'Complete' : undefined;
      item.tooltip = `${element.lesson.title}\n${element.lesson.description}`;
      item.contextValue = 'pepperDsaLesson';
      item.iconPath = new vscode.ThemeIcon(progress.completed ? 'verified-filled' : 'flame');
      item.command = {
        command: 'pepperDsa.openLesson',
        title: 'Open Lesson',
        arguments: [element.lesson.id]
      };
      return item;
    }

    const progress = await this.progressStore.getLessonProgress(element.lesson);
    const stageProgress = progress.stages[element.stage.id];
    const required = this.progressStore.requiredStreak(element.lesson, element.stage.id);
    const lockReason = this.progressStore.getStageLockReason(element.lesson, progress, element.stage.id);
    const item = new vscode.TreeItem(element.stage.title, vscode.TreeItemCollapsibleState.None);
    item.description = lockReason
      ? 'Locked'
      : element.stage.kind === 'explanation'
        ? (stageProgress?.completed ? 'Complete' : undefined)
        : `${stageProgress?.streak ?? 0}/${required}`;
    item.tooltip = lockReason ?? element.stage.summary ?? element.stage.title;
    item.contextValue = 'pepperDsaStage';
    item.iconPath = new vscode.ThemeIcon(lockReason ? 'lock' : (stageProgress?.completed ? 'check' : stageIcon(element.stage.kind)));
    item.command = {
      command: 'pepperDsa.openLesson',
      title: 'Open Stage',
      arguments: [element.lesson.id, element.stage.id]
    };
    return item;
  }

  getChildren(element?: TreeNode): TreeNode[] {
    const lessons = this.lessonLoader.getAll();

    if (!element) {
      const modules = new Map<string, TreeNode & { kind: 'module' }>();
      for (const lesson of lessons) {
        modules.set(lesson.module.id, {
          kind: 'module',
          id: lesson.module.id,
          title: lesson.module.title,
          order: lesson.module.order
        });
      }
      return [...modules.values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    }

    if (element.kind === 'module') {
      const levels = new Map<string, TreeNode & { kind: 'level' }>();
      for (const lesson of lessons.filter((candidate) => candidate.module.id === element.id)) {
        levels.set(lesson.level.id, {
          kind: 'level',
          id: lesson.level.id,
          moduleId: lesson.module.id,
          title: lesson.level.title,
          order: lesson.level.order
        });
      }
      return [...levels.values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    }

    if (element.kind === 'level') {
      return lessons
        .filter((lesson) => lesson.module.id === element.moduleId && lesson.level.id === element.id)
        .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
        .map((lesson) => ({ kind: 'lesson', lesson }));
    }

    if (element.kind === 'lesson') {
      return element.lesson.stages
        .sort((a, b) => a.order - b.order)
        .map((stage) => ({ kind: 'stage', lesson: element.lesson, stage }));
    }

    return [];
  }
}

function stageIcon(kind: LessonStage['kind']): string {
  switch (kind) {
    case 'explanation':
      return 'book';
    case 'practice':
      return 'symbol-event';
    case 'fromScratch':
      return 'code';
    case 'mastery':
      return 'target';
  }
}
