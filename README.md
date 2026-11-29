<h1 align="center">
  <img src="public/brand/frondose-frond-icon.png" alt="" width="42" valign="middle" />
  Frondose
</h1>

<p align="center"><strong>Plan the work. Run your coding agents. Review what changed.</strong></p>

<p align="center">
  <a href="https://frondose.com/">Website</a> ·
  <a href="https://github.com/Evan1108-Coder/frondose/releases">Releases</a> ·
  <a href="#run-from-source">Run from source</a>
</p>

Frondose is a local-first desktop workspace for building software with AI coding agents. Keep your tasks, project notes, agent sessions, and Git changes together, so you can pick up where you left off without hunting through tabs and terminals.

![Frondose Work Plan, with tasks and Routes sorted into Do first, In parallel, Tomorrow, Later, and Unplanned](docs/images/readme-work-plan.webp)

## From idea to reviewed work

- **Plan.** Organize projects into Areas, prioritize to-dos, and use Work Plan to decide what to do first, in parallel, or later. When a task needs a clearer brief and a result to review, give it a **Route**.
- **Build.** Open a terminal or start an installed CLI such as Codex or Claude Code. Keep agent sessions, files, docs, and browser tabs beside each other. Moving a task on the board doesn’t start an agent.
- **Review.** Inspect diffs and Git history in the workspace. Use worktrees to separate changes you want to develop or review independently.

<details>
<summary>See a project brief alongside open work tabs</summary>

![A Frondose product brief beside open reference, Codex, and Claude tabs](docs/images/readme-workspace.webp)

</details>

**No Frondose account is required.** Workspace records are stored locally. Optional AI and GitHub connections use their own sign-in or credentials, and can make network requests when you use them. See [connection setup](docs/connection-setup.md) and [local Git and GitHub](docs/local-git-github.md).

## Getting Frondose

Public installers have not been published yet. Check [GitHub Releases](https://github.com/Evan1108-Coder/frondose/releases) for versioned downloads when they’re available, or build from source below.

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

Replace `master-mac` with the matching branch on Windows or Linux. To open the local web workspace instead of Electron, run `npm run local -- --open` after building. Native desktop features aren’t available in that browser view.

On first launch, create a workspace and link a project folder. You can start with a to-do or Route, or open an installed coding agent from a new tab. See [native CLI setup and session history](docs/native-cli-history-status.md) for provider-specific requirements.

## Help and development

- [Troubleshooting](TROUBLESHOOTING.md) · [Report an issue](https://github.com/Evan1108-Coder/frondose/issues) · [Report a security issue](SECURITY.md)
- [Contributing](CONTRIBUTING.md) · [Implementation notes and known limits](docs/product-expansion-status.md) · [Historical development notes](https://github.com/Evan1108-Coder/frondose/blob/a97a311082d12ca390f216705b677515a4cd4f32/README.md)
- Frondose includes components adapted from [Orca](https://github.com/stablyai/orca). See the [third-party notice](third-party/orca/NOTICE.md).
