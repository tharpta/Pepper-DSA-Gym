import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { CodeRep, LoadedLesson } from '../lessons/types';

export class DrillService {
  getDrillUri(lesson: LoadedLesson, rep: CodeRep): vscode.Uri {
    const root = this.requireWorkspaceRoot();
    void lesson;
    void rep;
    return vscode.Uri.file(path.join(root.fsPath, 'pepper-dsa', 'current', 'solution.py'));
  }

  async createOrOpenDrill(lesson: LoadedLesson, rep: CodeRep): Promise<vscode.Uri> {
    const drillUri = this.getDrillUri(lesson, rep);
    await fs.mkdir(path.dirname(drillUri.fsPath), { recursive: true });

    const active = await this.readActiveRep();
    if (active?.repId !== rep.id || active?.lessonId !== lesson.id) {
      await this.saveDrillIfOpen(drillUri);
      await fs.writeFile(drillUri.fsPath, withHeader(lesson, rep), 'utf8');
      await this.writeActiveRep(lesson, rep, drillUri);
    } else {
      try {
        await fs.access(drillUri.fsPath);
      } catch {
        await fs.writeFile(drillUri.fsPath, withHeader(lesson, rep), 'utf8');
      }
    }

    const document = await vscode.workspace.openTextDocument(drillUri);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: false,
      preview: false
    });
    return drillUri;
  }

  async resetDrillFile(lesson: LoadedLesson, rep: CodeRep): Promise<vscode.Uri> {
    const drillUri = this.getDrillUri(lesson, rep);
    await fs.mkdir(path.dirname(drillUri.fsPath), { recursive: true });
    await this.saveDrillIfOpen(drillUri);
    await fs.writeFile(drillUri.fsPath, withHeader(lesson, rep), 'utf8');
    await this.writeActiveRep(lesson, rep, drillUri);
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

  async focusDrill(lesson: LoadedLesson, rep: CodeRep): Promise<void> {
    const drillUri = this.getDrillUri(lesson, rep);
    const document = await vscode.workspace.openTextDocument(drillUri);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: false,
      preview: false
    });
  }

  isActiveEditorExpected(lesson: LoadedLesson, rep: CodeRep): boolean {
    const active = vscode.window.activeTextEditor?.document.uri.fsPath;
    return active === this.getDrillUri(lesson, rep).fsPath;
  }

  getPepperDir(): vscode.Uri {
    const root = this.requireWorkspaceRoot();
    return vscode.Uri.file(path.join(root.fsPath, '.pepper-dsa'));
  }

  private requireWorkspaceRoot(): vscode.Uri {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) {
      throw new Error('Open a workspace folder before using Pepper DSA.');
    }
    return root;
  }

  private async readActiveRep(): Promise<{ lessonId: string; repId: string } | undefined> {
    const file = this.activeRepFile();
    try {
      return JSON.parse(await fs.readFile(file.fsPath, 'utf8')) as { lessonId: string; repId: string };
    } catch {
      return undefined;
    }
  }

  private async writeActiveRep(lesson: LoadedLesson, rep: CodeRep, drillUri: vscode.Uri): Promise<void> {
    const file = this.activeRepFile();
    await fs.mkdir(path.dirname(file.fsPath), { recursive: true });
    await fs.writeFile(file.fsPath, `${JSON.stringify({
      lessonId: lesson.id,
      repId: rep.id,
      stageId: rep.stageId,
      title: rep.title,
      file: drillUri.fsPath,
      updatedAt: new Date().toISOString()
    }, null, 2)}\n`, 'utf8');
  }

  private activeRepFile(): vscode.Uri {
    const root = this.requireWorkspaceRoot();
    return vscode.Uri.file(path.join(root.fsPath, '.pepper-dsa', 'active-rep.json'));
  }
}

function withHeader(lesson: LoadedLesson, rep: CodeRep): string {
  return [
    `# Pepper Active Rep: ${rep.title}`,
    `# Lesson: ${lesson.title}`,
    `# Rep ID: ${rep.id}`,
    '# Submit this file from the Pepper lesson panel.',
    '',
    rep.starter.trimEnd(),
    ''
  ].join('\n');
}
