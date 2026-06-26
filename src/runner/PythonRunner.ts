import * as cp from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { DrillService } from '../commands/DrillService';
import { EvaluationResult, LessonStep, LoadedLesson } from '../lessons/types';

interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export class PythonRunner {
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly drillService: DrillService
  ) {}

  async evaluate(lesson: LoadedLesson, step: LessonStep): Promise<EvaluationResult> {
    let drillUri: vscode.Uri;
    try {
      drillUri = this.drillService.getDrillUri(lesson);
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
        message: 'No drill file found. Open the drill file, do the rep, then submit.'
      };
    }

    await this.drillService.saveDrillIfOpen(drillUri);

    const python = await this.findPython();
    if (!python) {
      return {
        status: 'environmentError',
        passed: false,
        message: 'No Python interpreter found. Install Python, then run the rep again.',
        details: 'Pepper looked for .venv/bin/python, .venv/Scripts/python.exe, python3, and python.'
      };
    }

    const syntax = await execFile(python, ['-m', 'py_compile', drillUri.fsPath], { cwd: path.dirname(drillUri.fsPath) });
    if (syntax.code !== 0) {
      return {
        status: 'syntaxError',
        passed: false,
        syntaxError: true,
        message: 'Syntax error. This does not count as solving the drill, but it also does not mean your algorithm idea is wrong. Fix the typo and submit again.',
        details: trimDetails(syntax.stderr || syntax.stdout),
        stdout: syntax.stdout,
        stderr: syntax.stderr
      };
    }

    const pytestAvailable = await execFile(python, ['-m', 'pytest', '--version'], { cwd: path.dirname(drillUri.fsPath) });
    if (pytestAvailable.code !== 0) {
      return {
        status: 'environmentError',
        passed: false,
        message: 'pytest is not installed. Run "Pepper DSA: Create Python Environment" and then submit again.',
        details: trimDetails(pytestAvailable.stderr || pytestAvailable.stdout)
      };
    }

    const runDir = await this.createRunDir(lesson, step, drillUri);
    const env = {
      ...process.env,
      PYTHONPATH: runDir,
      PEPPER_DSA_STEP: step.id
    };

    const visible = await execFile(python, ['-m', 'pytest', '-q', 'test_visible.py'], { cwd: runDir, env });
    if (visible.code !== 0) {
      return {
        status: 'visibleFailed',
        passed: false,
        message: this.failureMessage(step),
        details: trimDetails(`${visible.stdout}\n${visible.stderr}`),
        stdout: visible.stdout,
        stderr: visible.stderr
      };
    }

    const hidden = await execFile(python, ['-m', 'pytest', '-q', 'test_hidden.py'], { cwd: runDir, env });
    if (hidden.code !== 0) {
      return {
        status: 'hiddenFailed',
        passed: false,
        message: this.failureMessage(step),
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
      lesson.checksUri.fsPath,
      '--step',
      step.id
    ], { cwd: path.dirname(drillUri.fsPath) });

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
      message: this.successMessage(step),
      details: trimDetails(`${visible.stdout}\n${hidden.stdout}`)
    };
  }

  async createPythonEnv(): Promise<void> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) {
      throw new Error('Open a workspace folder before creating a Python environment.');
    }
    const python = await this.findSystemPython();
    if (!python) {
      throw new Error('No Python interpreter found. Install Python first.');
    }

    const venvPath = path.join(root.fsPath, '.venv');
    await execFile(python, ['-m', 'venv', venvPath], { cwd: root.fsPath, timeout: 120_000 });
    const venvPython = await this.findPython();
    if (!venvPython) {
      throw new Error('Created .venv, but could not find its Python executable.');
    }
    await execFile(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip', 'pytest'], { cwd: root.fsPath, timeout: 120_000 });
  }

  private async createRunDir(lesson: LoadedLesson, step: LessonStep, drillUri: vscode.Uri): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    const base = root ? path.join(root.fsPath, '.pepper-dsa', 'runs') : os.tmpdir();
    const safeStep = step.id.replace(/[^a-z0-9_-]/gi, '-');
    const runDir = path.join(base, `${Date.now()}-${safeStep}`);
    await fs.mkdir(runDir, { recursive: true });
    await fs.copyFile(drillUri.fsPath, path.join(runDir, 'solution.py'));
    await fs.writeFile(path.join(runDir, 'test_visible.py'), lesson.visibleTests, 'utf8');
    await fs.writeFile(path.join(runDir, 'test_hidden.py'), lesson.hiddenTests, 'utf8');
    return runDir;
  }

  private async findPython(): Promise<string | undefined> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (root) {
      const candidates = process.platform === 'win32'
        ? [path.join(root.fsPath, '.venv', 'Scripts', 'python.exe')]
        : [path.join(root.fsPath, '.venv', 'bin', 'python')];
      for (const candidate of candidates) {
        try {
          await fs.access(candidate);
          return candidate;
        } catch {
          // Keep looking.
        }
      }
    }
    return this.findSystemPython();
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

  private failureMessage(step: LessonStep): string {
    if (step.id.includes('palindrome')) {
      return 'No. Walk the string from both ends. Compare first, then move both pointers inward.';
    }
    if (step.id.includes('reverse')) {
      return 'No. This drill is for pointer movement. Swap left and right, then move inward.';
    }
    return 'No. Fix the pattern and try again.';
  }

  private successMessage(step: LessonStep): string {
    if (step.kind === 'masteryGate') {
      return 'Clean. Gate rep counts.';
    }
    return ['Correct. Good rep.', 'Clean. That one counts.', 'Good. Again.'][Math.floor(Math.random() * 3)];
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
