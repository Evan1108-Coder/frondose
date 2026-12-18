<h1 align="center">
  <a href="https://frondose.com/"><img src="public/brand/frondose-frond-icon.png" alt="" width="64" valign="middle" /></a>
  Frondose
</h1>

<p align="center">
  <a href="https://github.com/Evan1108-Coder/frondose/stargazers"><img src="https://img.shields.io/github/stars/Evan1108-Coder/frondose?style=flat&amp;label=Stars&amp;color=2f81f7" alt="GitHub stars" /></a>
  <a href="#product"><img src="https://img.shields.io/badge/workspace-local--first-2ea043?style=flat" alt="Local-first workspace" /></a>
  <a href="#agents"><img src="https://img.shields.io/badge/agents-bring%20your%20own-8957e5?style=flat" alt="Bring your own coding agents" /></a>
  <a href="#installation"><img src="https://img.shields.io/badge/desktop-macOS%20%7C%20Windows%20%7C%20Linux-0969da?style=flat" alt="Desktop source targets: macOS, Windows, and Linux" /></a>
  <a href="https://github.com/Evan1108-Coder/frondose/releases"><img src="https://img.shields.io/badge/release-source%20preview-b35900?style=flat" alt="Source preview — see release status" /></a>
</p>

<p align="center">
  <a href="docs/images/readme-working-session.webp"><img src="docs/images/readme-working-session.webp" alt="A real Frondose working session: editing note search on the left and reviewing its Git diff on the right" width="1120" /></a>
  <br />
  <sub>Frondose in use on a sample project: editing search by saved tags and reviewing the uncommitted change.</sub>
</p>

<h2 align="center">Keep the whole project in view.</h2>

<p align="center">
  When tasks live on a board, agent sessions in terminals, and review in a separate Git tool, picking up where you left off means piecing the work back together. Frondose puts the plan, project files, agent sessions, and changes in one local desktop workspace.
</p>

<p align="center">
  <a href="https://frondose.com/">Website</a> ·
  <a href="#showcase">Showcase</a> ·
  <a href="#agents">Agents</a> ·
  <a href="#installation">Installation</a> ·
  <a href="https://github.com/Evan1108-Coder/frondose/releases">Releases</a>
</p>

## Showcase

<table>
<tr>
<td width="44%" valign="middle">
<h3>🗂️ To Do List</h3>
<p>Sort small tasks by urgency and importance. Keep finished and archived work out of the active board, and attach the links, files, or notes you’ll need when you get to a task.</p>
</td>
<td width="56%"><a href="docs/images/readme-todos.webp"><img src="docs/images/readme-todos.webp" alt="Priority columns on the To Do List board" width="100%" /></a></td>
</tr>
<tr>
<td width="44%" valign="middle">
<h3>🧭 Work Plan</h3>
<p>Start with active to-dos and optionally pull in open Routes. Drag work into Do first, In parallel, Tomorrow, or Later. Reordering the plan leaves the source records unchanged and doesn’t start an agent.</p>
</td>
<td width="56%"><a href="docs/images/readme-work-plan.webp"><img src="docs/images/readme-work-plan.webp" alt="Work Plan lanes showing to-dos and Routes together" width="100%" /></a></td>
</tr>
<tr>
<td width="44%" valign="middle">
<h3>🛤️ Routes</h3>
<p>Use a Route for work that needs a brief and an outcome, not just a checkbox. Give it a project, a priority, and a status so it’s clear what’s ready, underway, or waiting for review.</p>
</td>
<td width="56%"><a href="docs/images/readme-routes.webp"><img src="docs/images/readme-routes.webp" alt="Routes list with project names, priorities, and review statuses" width="100%" /></a></td>
</tr>
<tr>
<td width="44%" valign="middle">
<h3>🏷️ Areas and projects</h3>
<p>Separate the work by responsibility or by project. An Area can keep its own overview, Routes, to-dos, Work Plan, documents, resources, and updates close together.</p>
</td>
<td width="56%"><a href="docs/images/readme-areas.webp"><img src="docs/images/readme-areas.webp" alt="Area overview with project work grouped in one place" width="100%" /></a></td>
</tr>
<tr>
<td width="44%" valign="middle">
<h3>📝 Documents and workspace tabs</h3>
<p>Keep a product brief next to your reference pages and CLI sessions. Open a linked project’s files in the editor or use split views when you want to look at two things at once.</p>
</td>
<td width="56%"><a href="docs/images/readme-workspace.webp"><img src="docs/images/readme-workspace.webp" alt="A product brief open beside tabs for reference and agent work" width="100%" /></a></td>
</tr>
<tr>
<td width="44%" valign="middle">
<h3>📚 Resources</h3>
<p>Save references near the work they support. Attach links, notes, and files to tasks, so opening a task also brings back the material you need to do it.</p>
</td>
<td width="56%"><a href="docs/images/readme-resources.webp"><img src="docs/images/readme-resources.webp" alt="Saved research references shown in the Resources view" width="100%" /></a></td>
</tr>
<tr>
<td width="44%" valign="middle">
<h3>⏱️ Local automations</h3>
<p>Set up reviewed prompts for repeat tasks like a morning brief or documentation pass. Inspect the proposed work before enabling a schedule. Scheduled runs need the local host awake and the selected runtime ready.</p>
</td>
<td width="56%"><a href="docs/images/readme-automations.webp"><img src="docs/images/readme-automations.webp" alt="Available automation recipes and their cadence" width="100%" /></a></td>
</tr>
</table>

### More of the workspace

| Tool | What it’s for |
| --- | --- |
| **Terminal and agent sessions** | Run a local shell or an installed coding CLI in a project folder. Open supported agents in structured Chat when that provider’s setup is ready. |
| **Source control and worktrees** | Inspect local diffs and history. Keep independent work in separate Git checkouts. Connecting GitHub is optional. |
| **File explorer and previews** | Find and edit local files, read Markdown, and preview supported assets such as PDFs and images. |
| **Activity and support logs** | Review recorded workspace actions. If you need help, copy the relevant dated log excerpt and review it before sharing. |
| **Desktop presence** | On macOS, use the menu bar icon to return to your workspace. Keeping Frondose open in the background is a separate option. |

<details>
<summary>Watch To Do List and Work Plan in 10 seconds</summary>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/readme-work-plan.webp" />
  <source type="image/webp" srcset="docs/images/readme-workflow.webp" />
  <img src="docs/images/readme-work-plan.webp" alt="A screen recording showing the priority board and how active tasks appear in Work Plan" width="960" />
</picture>

</details>

## What to use Frondose for

### Start a feature with enough context

Put a larger change in a Route. Keep the success criteria in its brief and attach the relevant notes, issues, or files. When you’re ready to implement, open your installed coding agent in the project folder. Keep the Route open so you can compare the result with what you asked for.

### Work on two things without losing either

Put the urgent change in **Do first** and the independent one in **In parallel**. If the code needs to stay separate, use different Git worktrees. Keep the agent and related files accessible while you work on something else. Work Plan helps you decide the order; it doesn’t run the work for you.

### Review work before you ship it

Open the project files and Git changes side by side. Inspect what changed, run checks in a terminal, and update the Route when the result is ready. If you stop halfway through, the brief, task status, and reference material stay in the workspace.

## Agents

Frondose can discover many installed coding CLIs. Here are some of the tools in its terminal launcher:

<p>
  <kbd><img src="public/brand/runners/claude.svg" alt="" width="16" valign="middle" /> Claude Code</kbd>
  <kbd><img src="public/brand/runners/codex.svg" alt="" width="16" valign="middle" /> Codex</kbd>
  <kbd><img src="public/brand/runners/grok.svg" alt="" width="16" valign="middle" /> Grok</kbd>
  <kbd><img src="public/brand/runners/cursor.svg" alt="" width="16" valign="middle" /> Cursor</kbd>
  <kbd><img src="public/brand/runners/copilot.svg" alt="" width="16" valign="middle" /> GitHub Copilot CLI</kbd>
  <kbd><img src="public/brand/runners/gemini.svg" alt="" width="16" valign="middle" /> Gemini CLI</kbd>
  <kbd><img src="public/brand/runners/muse.svg" alt="" width="16" valign="middle" /> Muse Code</kbd>
  <kbd><img src="public/brand/runners/opencode.svg" alt="" width="16" valign="middle" /> OpenCode</kbd>
  <kbd><img src="public/brand/runners/amp-acp.svg" alt="" width="16" valign="middle" /> Amp</kbd>
  <kbd><img src="public/brand/runners/antigravity.svg" alt="" width="16" valign="middle" /> Antigravity</kbd>
  <kbd><img src="public/brand/runners/pi.svg" alt="" width="16" valign="middle" /> Pi</kbd>
  <kbd><img src="public/brand/runners/omp.svg" alt="" width="16" valign="middle" /> Oh My Pi</kbd>
  <kbd><img src="public/brand/runners/hermes.svg" alt="" width="16" valign="middle" /> Hermes Agent</kbd>
  <kbd><img src="public/brand/runners/devin.svg" alt="" width="16" valign="middle" /> Devin CLI</kbd>
  <kbd><img src="public/brand/runners/goose.svg" alt="" width="16" valign="middle" /> Goose</kbd>
  <kbd><img src="public/brand/runners/auggie.svg" alt="" width="16" valign="middle" /> Auggie</kbd>
  <kbd><img src="public/brand/runners/cline.svg" alt="" width="16" valign="middle" /> Cline</kbd>
  <kbd><img src="public/brand/runners/codebuddy-code.svg" alt="" width="16" valign="middle" /> CodeBuddy</kbd>
  <kbd><img src="public/brand/runners/factory-droid.svg" alt="" width="16" valign="middle" /> Factory Droid</kbd>
  <kbd><img src="public/brand/runners/kilo.svg" alt="" width="16" valign="middle" /> Kilocode</kbd>
  <kbd><img src="public/brand/runners/kimi.svg" alt="" width="16" valign="middle" /> Kimi</kbd>
  <kbd><img src="public/brand/runners/kiro.svg" alt="" width="16" valign="middle" /> Kiro</kbd>
  <kbd><img src="public/brand/runners/mistral-vibe.svg" alt="" width="16" valign="middle" /> Mistral Vibe</kbd>
  <kbd><img src="public/brand/runners/qwen-code.svg" alt="" width="16" valign="middle" /> Qwen Code</kbd>
  <kbd>+ other tools through Terminal</kbd>
</p>

- **Terminal** runs the CLI you’ve installed. Use the provider’s normal setup, sign-in, and permissions. If a tool isn’t listed, you can still run it from the shell if it’s available on your computer.
- **Structured Chat** is a separate surface with provider-specific support. Codex uses its installed runtime; structured Claude Chat needs an API key. Running Claude Code in Terminal uses the CLI’s own sign-in instead.
- **Session history** depends on the provider. Codex and Claude Code have native resume pickers; a terminal-only tool doesn’t automatically get a Chat transcript.

[CLI setup and session history](docs/native-cli-history-status.md) · [Provider connections](docs/connection-setup.md)

## Product

**A local-first, single-owner workspace.** Frondose doesn’t ask for a Frondose account. Workspace records are stored on your device, and linking a project folder leaves the project where it is.

**Bring your own services.** A GitHub or AI connection is optional. Those services handle their own sign-in, access, quotas, and billing. They can make network requests when you use them; your local workspace isn’t a hosted collaboration service.

**You choose when work runs.** A task or Route can exist without an agent session. Reordering work or opening a saved tab doesn’t send a prompt. Review automation setup before enabling a schedule, and inspect Git changes before committing or pushing.

[Local Git and GitHub](docs/local-git-github.md) · [Security policy](SECURITY.md) · [Implementation and limitations](docs/product-expansion-status.md)

## Installation

**Updates:** The Mac preview alerts you to new downloads. It cannot upgrade itself to a signed app. The [in-app updater](docs/mac-in-app-updates.md) is in development for signed releases. Keep your existing workspace folder when upgrading.

### macOS early preview

Download Frondose from [frondose.com](https://frondose.com/). See the [Mac Setup guide](https://frondose.com/setup/) for screenshots, first-open troubleshooting, and upgrade instructions. In **Apple menu → About This Mac**, choose the **Apple Silicon** DMG if you see an Apple chip (such as M1 or M4), or the **Intel** DMG if you see an Intel processor.

1. Open the DMG and drag **Frondose** into **Applications**.
2. Open Frondose from **Applications**. These preview builds aren’t signed with an Apple Developer ID or notarized, so macOS may block the first open.
3. If the only warning is that the developer can’t be verified or Apple can’t check the app, and you downloaded it directly from frondose.com, open **System Settings → Privacy & Security** and choose **Open Anyway** for Frondose if offered. Confirm the prompt. This approves only Frondose; leave Gatekeeper enabled. Don’t make an exception if macOS says the app is damaged or will harm your Mac, or if your organization blocks the option.

See [Apple’s guidance on opening an unnotarized app](https://support.apple.com/en-us/102445). For Windows and Linux, see the source instructions below.

### Run from source

Requirements: **Git** and **Node.js 22.17 or later in the 22.x line, or Node.js 24+**. Choose the branch for your desktop:

| Platform | Branch |
| --- | --- |
| 🍎 macOS | `master-mac` |
| 🪟 Windows | `master-windows` |
| 🐧 Linux | `master-linux` |

```sh
git clone --branch master-mac https://github.com/Evan1108-Coder/frondose.git
cd frondose
npm ci
npm run build
npm run desktop
```

Replace `master-mac` with the matching branch on Windows or Linux. For the local web workspace, run `npm run local -- --open` after building. That view does not expose native desktop features.

### First five minutes

1. Create a local workspace. Link a project folder when you’re ready to open its files and Git work.
2. Add a to-do or create a Route. Open Work Plan and put it in **Do first**.
3. Open a terminal or installed coding agent in another tab. When you have a change to review, open Source Control.

### Develop and troubleshoot

- Run `npm test` for the source test suite. See [Contributing](CONTRIBUTING.md) for project conventions.
- If a local runtime, provider, or desktop tool isn’t ready, check [Troubleshooting](TROUBLESHOOTING.md).
- [Open an issue](https://github.com/Evan1108-Coder/frondose/issues) for a reproducible problem. Use the [security policy](SECURITY.md) for sensitive reports.

## Acknowledgments

Frondose includes components adapted from [Orca](https://github.com/stablyai/orca). See the [third-party notice](third-party/orca/NOTICE.md). The [older development notes](https://github.com/Evan1108-Coder/frondose/blob/a97a311082d12ca390f216705b677515a4cd4f32/README.md) remain available for historical context.
