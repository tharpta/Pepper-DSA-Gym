import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { LoadedLesson } from '../lessons/types';

export class DrillService {
  getDrillUri(lesson: LoadedLesson): vscode.Uri {
    const root = this.requireWorkspaceRoot();
    const [, moduleSlug, lessonSlug] = lesson.id.match(/^([^/]+)\/(.+)$/) ?? ['', lesson.module.id, lesson.id];
    return vscode.Uri.file(path.join(root.fsPath, 'pepper-dsa', 'drills', moduleSlug, lessonSlug, 'solution.py'));
  }

  async createOrOpenDrill(lesson: LoadedLesson): Promise<vscode.Uri> {
    const drillUri = this.getDrillUri(lesson);
    await fs.mkdir(path.dirname(drillUri.fsPath), { recursive: true });

    try {
      await fs.access(drillUri.fsPath);
    } catch {
      await fs.writeFile(drillUri.fsPath, lesson.starter, 'utf8');
    }

    const document = await vscode.workspace.openTextDocument(drillUri);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: false,
      preview: false
    });
    return drillUri;
  }

  async resetDrillFile(lesson: LoadedLesson): Promise<vscode.Uri> {
    const drillUri = this.getDrillUri(lesson);
    await fs.mkdir(path.dirname(drillUri.fsPath), { recursive: true });
    await fs.writeFile(drillUri.fsPath, lesson.starter, 'utf8');
    const document = await vscode.workspace.openTextDocument(drillUri);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: false,
      preview: false
    });
    return drillUri;
  }

  async saveDrillIfOpen(drillUri: vscode.Uri): Promise<void> {
    const openDoc = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === drillUri.fsPath);
    if (openDoc?.isDirty) {
      await openDoc.save();
    }
  }

  private requireWorkspaceRoot(): vscode.Uri {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) {
      throw new Error('Open a workspace folder before using Pepper DSA.');
    }
    return root;
  }
}
