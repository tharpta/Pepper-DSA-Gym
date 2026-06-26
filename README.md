# Pepper DSA Gym

Private VS Code extension for drilling Python DSA patterns through deterministic reps.

The internals now use a small learning-framework shape: lessons are content packs made of stages, shuffled rep banks, optional code assets, local progress, and deterministic runners. The first product built on the framework is the DSA pack.

This MVP ships one complete vertical slice:

- Activity Bar container: **Pepper DSA**
- Tree View for modules, levels, lessons, and stage progress
- Webview lesson panel with stage navigation, shuffled reps, feedback, hints, give-up flow, and a sticky action bar
- Workspace drill generation under `pepper-dsa/drills/` with one active code rep per file
- Deterministic evaluation with Python syntax checks, pytest, and AST/code-shape validation
- Local progress and attempt logs under `.pepper-dsa/`
- Automatic local Python env under `.pepper-dsa/.venv`

No AI, backend, accounts, payments, or cloud sync are included.

## Development

```bash
npm install
npm run compile
```

Open this folder in VS Code and press `F5` to launch an Extension Development Host.

Pepper creates `.pepper-dsa/.venv` inside the learner workspace and installs pytest there. It never installs pytest into the global Python environment.

## Lesson Pack Shape

```text
lessons/<module>/<lesson>/
  lesson.json
  explanation.md
  reps/
    mixed.json
    from-scratch.json
    mastery.json
  code/
    <stage>/<rep>/
      starter.py
      visible_tests.py
      hidden_tests.py
      checks.json
```

Quiz reps live in JSON banks. Code reps reference an asset folder. The runner generates only the active code rep into the learner workspace.
