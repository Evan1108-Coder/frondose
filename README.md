<h1 align="center">
  <img src="public/brand/frondose-frond-icon.png" alt="" width="48" valign="middle" />
  Frondose
</h1>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/readme-work-plan.webp" />
    <source type="image/webp" srcset="docs/images/readme-workflow.webp" />
    <img src="docs/images/readme-work-plan.webp" alt="Frondose screen capture: a project’s To Do List, followed by active tasks and Routes organized in Work Plan" width="960" />
  </picture>
  <br />
  <sub>10-second demo · To Do List → Work Plan · Sample workspace</sub>
</p>

<h2 align="center">Your project, your coding agents, and your Git changes in one workspace.</h2>

<p align="center">
  A task starts on a board, the agent runs in a terminal, and the result ends up in a Git diff. Frondose keeps those pieces together so you can see what’s next, what’s running, and what changed.
</p>

<p align="center">
  <kbd>Local-first</kbd> <kbd>No Frondose account</kbd> <kbd>macOS · Windows · Linux</kbd>
</p>

<p align="center">
  <a href="https://frondose.com/">Website</a> ·
  <a href="https://github.com/Evan1108-Coder/frondose/releases">Releases</a> ·
  <a href="#run-from-source">Run from source</a> ·
  <a href="#agents">Agents</a>
</p>

- **Prioritize without losing the backlog.** Sort to-dos by urgency and importance. Pull active work into Work Plan to decide what’s first, parallel, or later.
- **Give larger tasks a clear brief.** A Route keeps a task’s context and status together, from backlog through review.
- **Run the coding agents you already use.** Open installed tools such as Codex or Claude Code from a new tab and keep their sessions beside the work.
- **Keep project context within reach.** Organize notes, documents, and references by Area or Project. Open files and browser tabs alongside your terminal.
- **Check the result in Git.** Inspect diffs and history, and use worktrees to keep separate lines of work apart.
- **Work locally without another account.** Frondose stores workspace records on your device. Connect external services only when you need them.

## Feature tour

<table>
<tr>
<td width="46%" valign="middle">
<h3>Make a plan you can change</h3>
<p>A priority board tells you what matters. Work Plan gives active to-dos and, optionally, open Routes a separate order. Move work into Do first, In parallel, Tomorrow, or Later without changing its original status or starting an agent.</p>
</td>
<td width="54%">
<img src="docs/images/readme-work-plan.webp" alt="Work Plan's Do first, In parallel, Tomorrow, Later, and Unplanned lanes with task and Route cards" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">
<h3>Take a task from brief to review</h3>
<p>Use a Route when a to-do needs more context or a defined outcome. Track which project it belongs to and whether it’s ready, in progress, or waiting for review. Keep short reminders in To Do List and give larger pieces of work room to breathe.</p>
</td>
<td width="54%">
<img src="docs/images/readme-routes.webp" alt="Routes with statuses including Ready, In progress, In review, and Done" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">
<h3>Keep the brief beside the terminal</h3>
<p>Link a project folder and open its files, project notes, browser references, terminals, and agent sessions as tabs. When an agent finishes, compare its changes in Git without leaving the workspace.</p>
<p><a href="docs/local-git-github.md">Local Git and GitHub guide →</a></p>
</td>
<td width="54%">
<img src="docs/images/readme-workspace.webp" alt="Project brief open next to browser reference, Codex, and Claude tabs in Frondose" width="100%" />
</td>
</tr>
</table>

## Agents

<p>
  <kbd><img src="public/brand/runners/codex.svg" alt="" width="16" valign="middle" /> Codex</kbd>
  <kbd><img src="public/brand/runners/claude.svg" alt="" width="16" valign="middle" /> Claude Code</kbd>
  <kbd><img src="public/brand/runners/gemini.svg" alt="" width="16" valign="middle" /> Gemini CLI</kbd>
  <kbd><img src="public/brand/runners/copilot.svg" alt="" width="16" valign="middle" /> GitHub Copilot</kbd>
  <kbd><img src="public/brand/runners/opencode.svg" alt="" width="16" valign="middle" /> OpenCode</kbd>
</p>

Use Terminal for installed CLIs, whether or not they have a dedicated Chat integration. Structured Chat has provider-specific setup and limits: for example, Codex uses its installed runtime, while Claude Chat requires an API key. Your Claude Code CLI keeps its own sign-in. Frondose does not include a provider account or subscription.

[CLI setup and session history](docs/native-cli-history-status.md) · [Provider connection guide](docs/connection-setup.md)

## Getting Frondose

**Public installers have not been published yet.** Check [GitHub Releases](https://github.com/Evan1108-Coder/frondose/releases) for versioned downloads when they’re available, or run the desktop app from source.

### Run from source

Use Node.js **22.17 or later in the 22.x line, or Node.js 24+**, and the branch for your operating system:

| Platform | Desktop branch |
| --- | --- |
| macOS | `master-mac` |
| Windows | `master-windows` |
| Linux | `master-linux` |

```sh
git clone --branch master-mac https://github.com/Evan1108-Coder/frondose.git
cd frondose
npm ci
npm run build
npm run desktop
```

Replace `master-mac` with the matching branch on Windows or Linux. To open the local web workspace instead, run `npm run local -- --open` after building. Native desktop features aren’t available in that browser view.

### First five minutes

1. Create a workspace and link a project folder when you’re ready.
2. Add a task to To Do List or create a Route for work that needs a brief. Open Work Plan to put the active tasks in order.
3. Open an installed agent from a new tab. When it finishes, look at what changed before committing.

## What stays local

Workspace records are stored on your device. Frondose doesn’t require signing up to organize projects, plan work, or use your local files. Optional providers and integrations can make network requests when you use them, under their own account and credential requirements. [Security policy](SECURITY.md)

## Contributing and support

- [Troubleshooting](TROUBLESHOOTING.md) · [Report an issue](https://github.com/Evan1108-Coder/frondose/issues) · [Report a security issue](SECURITY.md)
- [Contributing guide](CONTRIBUTING.md) · [Implementation notes and known limits](docs/product-expansion-status.md) · [Historical development notes](https://github.com/Evan1108-Coder/frondose/blob/a97a311082d12ca390f216705b677515a4cd4f32/README.md)
- Frondose includes components adapted from [Orca](https://github.com/stablyai/orca). See the [third-party notice](third-party/orca/NOTICE.md).
