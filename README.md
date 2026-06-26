# Pepper DSA Gym

Private VS Code extension for drilling Python DSA patterns through deterministic reps.

This MVP ships one complete vertical slice:

- Activity Bar container: **Pepper DSA**
- Tree View for modules, levels, and lessons
- Webview lesson panel with quizzes, prompts, progress, feedback, hints, and details
- Workspace drill generation under `pepper-dsa/drills/`
- Deterministic evaluation with Python syntax checks, pytest, and AST/code-shape validation
- Local progress and attempt logs under `.pepper-dsa/`

No AI, backend, accounts, payments, or cloud sync are included.

## Development

```bash
npm install
npm run compile
```

Open this folder in VS Code and press `F5` to launch an Extension Development Host.
