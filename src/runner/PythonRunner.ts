import * as cp from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { DrillService } from '../commands/DrillService';
import { CodeRep, EvaluationResult, LoadedLesson } from '../lessons/types';

interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export class PythonRunner {
  private readonly output = vscode.window.createOutputChannel('Pepper DSA');

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly drillService: DrillService
  ) {
    this.context.subscriptions.push(this.output);
  }

  async ensurePythonEnv(showProgress = false): Promise<void> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) {
      return;
    }

    const work = async (): Promise<void> => {
      const python = await this.findPepperPython();
      if (!python) {
        await this.createPythonEnv();
        return;
      }

      const pytest = await execFile(python, ['-m', 'pytest', '--version'], { cwd: root.fsPath });
      if (pytest.code !== 0) {
        await this.installPytest(python, root.fsPath);
      }
    };

    if (showProgress) {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'Pepper DSA: preparing local Python env',
          cancellable: false
        },
        work
      );
    } else {
      await work();
    }
  }

  async evaluate(lesson: LoadedLesson, rep: CodeRep): Promise<EvaluationResult> {
    let drillUri: vscode.Uri;
    try {
      drillUri = this.drillService.getDrillUri(lesson, rep);
    } catch (error) {
      return {
        status: 'notADrill',
        passed: false,
        message: error instanceof Error ? error.message : 'Open a workspace folder before submitting.'
      };
    }

    try {
      await fs.access(drillUri.fsPath);
    } catch {
      return {
        status: 'notADrill',
        passed: false,
        message: 'No drill file found. Open the rep file, do the work, then submit.'
      };
    }

    if (!this.drillService.isActiveEditorExpected(lesson, rep)) {
      await this.drillService.focusDrill(lesson, rep);
      return {
        status: 'notADrill',
        passed: false,
        message: 'Pepper focused the active rep file. Submit again from that file.'
      };
    }

    await this.drillService.saveDrillIfOpen(drillUri);

    try {
      await this.ensurePythonEnv(false);
    } catch (error) {
      return {
        status: 'environmentError',
        passed: false,
        message: 'Pepper could not create the local Python environment.',
        details: error instanceof Error ? error.message : String(error)
      };
    }

    const python = await this.findPepperPython();
    if (!python) {
      return {
        status: 'environmentError',
        passed: false,
        message: 'Pepper could not find .pepper-dsa/.venv. Create the local env and try again.'
      };
    }

    const syntax = await execFile(python, ['-m', 'py_compile', drillUri.fsPath], { cwd: path.dirname(drillUri.fsPath) });
    this.log('syntax', syntax);
    if (syntax.code !== 0) {
      return {
        status: 'syntaxError',
        passed: false,
        syntaxError: true,
        message: 'Syntax error. Fix the typo. This does not reset your concept streak.',
        details: trimDetails(syntax.stderr || syntax.stdout),
        stdout: syntax.stdout,
        stderr: syntax.stderr
      };
    }

    const runDir = await this.createRunDir(rep, drillUri);
    const env = {
      ...process.env,
      PYTHONPATH: runDir,
      PEPPER_DSA_REP: rep.id
    };

    const visible = await execFile(python, ['-m', 'pytest', '-q', 'test_visible.py'], { cwd: runDir, env });
    this.log('visible tests', visible);
    if (visible.code !== 0) {
      return {
        status: 'visibleFailed',
        passed: false,
        message: rep.wrongFeedback ?? 'No. The output is wrong. Fix the rep and submit again.',
        details: trimDetails(`${visible.stdout}\n${visible.stderr}`),
        stdout: visible.stdout,
        stderr: visible.stderr
      };
    }

    const hidden = await execFile(python, ['-m', 'pytest', '-q', 'test_hidden.py'], { cwd: runDir, env });
    this.log('hidden tests', hidden);
    if (hidden.code !== 0) {
      return {
        status: 'hiddenFailed',
        passed: false,
        message: rep.wrongFeedback ?? 'No. Hidden edge cases failed. Check empty, one-item, odd, and even inputs.',
        details: trimDetails(`${hidden.stdout}\n${hidden.stderr}`),
        stdout: hidden.stdout,
        stderr: hidden.stderr
      };
    }

    const validator = vscode.Uri.joinPath(this.context.extensionUri, 'src', 'validation', 'python_validator.py');
    const shape = await execFile(python, [
      validator.fsPath,
      '--file',
      drillUri.fsPath,
      '--checks',
      rep.checksUri.fsPath,
      '--step',
      rep.id
    ], { cwd: path.dirname(drillUri.fsPath) });
    this.log('shape checks', shape);

    if (shape.code !== 0) {
      const parsed = parseValidatorOutput(shape.stdout);
      return {
        status: 'patternFailed',
        passed: false,
        patternFailure: true,
        message: parsed.message ?? 'No. That may produce answers, but it does not show the pointer pattern for this drill.',
        details: parsed.details ?? trimDetails(`${shape.stdout}\n${shape.stderr}`),
        stdout: shape.stdout,
        stderr: shape.stderr
      };
    }

    return {
      status: 'passed',
      passed: true,
      message: rep.successFeedback ?? 'Correct. Good rep.',
      details: trimDetails(`${visible.stdout}\n${hidden.stdout}`)
    };
  }

  async createPythonEnv(): Promise<void> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) {
      throw new Error('Open a workspace folder before creating a Python environment.');
    }
    const systemPython = await this.findSystemPython();
    if (!systemPython) {
      throw new Error('No Python interpreter found. Install Python first.');
    }

    const venvPath = this.venvPath(root.fsPath);
    await fs.mkdir(path.dirname(venvPath), { recursive: true });
    this.output.appendLine(`Creating local venv at ${venvPath}`);
    const created = await execFile(systemPython, ['-m', 'venv', venvPath], { cwd: root.fsPath, timeout: 120_000 });
    this.log('create venv', created);
    if (created.code !== 0) {
      throw new Error(trimDetails(created.stderr || created.stdout || 'venv creation failed'));
    }

    const pepperPython = await this.findPepperPython();
    if (!pepperPython) {
      throw new Error('Created .pepper-dsa/.venv, but could not find its Python executable.');
    }
    await this.installPytest(pepperPython, root.fsPath);
  }

  private async installPytest(python: string, cwd: string): Promise<void> {
    this.output.appendLine('Installing pytest in local Pepper env');
    const installed = await execFile(python, ['-m', 'pip', 'install', '--upgrade', 'pip', 'pytest'], { cwd, timeout: 120_000 });
    this.log('install pytest', installed);
    if (installed.code !== 0) {
      throw new Error(trimDetails(installed.stderr || installed.stdout || 'pytest installation failed'));
    }
  }

  private async createRunDir(rep: CodeRep, drillUri: vscode.Uri): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    const base = root ? path.join(root.fsPath, '.pepper-dsa', 'runs') : os.tmpdir();
    const safeRep = rep.id.replace(/[^a-z0-9_-]/gi, '-');
    const runDir = path.join(base, `${Date.now()}-${safeRep}`);
    await fs.mkdir(runDir, { recursive: true });
    await fs.copyFile(drillUri.fsPath, path.join(runDir, 'solution.py'));
    await fs.writeFile(path.join(runDir, 'test_visible.py'), rep.visibleTests, 'utf8');
    await fs.writeFile(path.join(runDir, 'test_hidden.py'), rep.hiddenTests, 'utf8');
    return runDir;
  }

  private async findPepperPython(): Promise<string | undefined> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) {
      return undefined;
    }
    const candidates = process.platform === 'win32'
      ? [path.join(this.venvPath(root.fsPath), 'Scripts', 'python.exe')]
      : [path.join(this.venvPath(root.fsPath), 'bin', 'python')];
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        // Keep looking.
      }
    }
    return undefined;
  }

  private async findSystemPython(): Promise<string | undefined> {
    const candidates = process.platform === 'win32' ? ['python'] : ['python3', 'python'];
    for (const candidate of candidates) {
      const result = await execFile(candidate, ['--version']);
      if (result.code === 0) {
        return candidate;
      }
    }
    return undefined;
  }

  private venvPath(rootFsPath: string): string {
    return path.join(rootFsPath, '.pepper-dsa', '.venv');
  }

  private log(label: string, result: ExecResult): void {
    this.output.appendLine(`\n[${label}] exit=${result.code}`);
    if (result.stdout.trim()) {
      this.output.appendLine(result.stdout.trim());
    }
    if (result.stderr.trim()) {
      this.output.appendLine(result.stderr.trim());
    }
  }
}

function execFile(command: string, args: string[], options: cp.ExecFileOptions = {}): Promise<ExecResult> {
  return new Promise((resolve) => {
    cp.execFile(command, args, { timeout: 30_000, maxBuffer: 1024 * 1024, ...options }, (error, stdout, stderr) => {
      resolve({
        code: typeof (error as cp.ExecFileException | null)?.code === 'number'
          ? ((error as cp.ExecFileException).code as number)
          : error
            ? 1
            : 0,
        stdout: stdout?.toString() ?? '',
        stderr: stderr?.toString() ?? ''
      });
    });
  });
}

function trimDetails(details: string): string {
  return details.trim().slice(0, 6000);
}

function parseValidatorOutput(stdout: string): { message?: string; details?: string } {
  try {
    const parsed = JSON.parse(stdout) as { message?: string; failures?: string[] };
    return {
      message: parsed.message,
      details: parsed.failures?.join('\n')
    };
  } catch {
    return {};
  }
}
