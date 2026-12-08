# Agent tooling: December 3–4 development notes

This is a source checkpoint, not a published release or installer. Use the
existing workspace surfaces rather than adding a generic tab per capability.
Structured Chat UI, Chat ↔ Terminal handoff, Computer Use, dictation, emulators
and environments are outside this batch.

## Implemented at this checkpoint

- **Workspace CLI:** download the Node script in Docs → Frondose workspace CLI.
  Use the existing local workspace API to list Workspaces, Areas, projects,
  Routes, To Dos and documents; read one saved brief or document; create
  projects, Routes and To Dos; or move a To Do between
  In Progress and Finished with its exact version. All writes require an
  explicit `--apply`. `--dry-run` prints the plan without calling the server,
  and `commands --json` provides a machine-readable command catalog.
- **Bash and Zsh completion (December 4):** generate and source a shell
  adapter for command names, flags, and fixed values. No installation,
  network access, shell-profile edits, or private workspace suggestions.
- **Live refresh:** when the local CLI saves a supported record, the open
  workspace synchronizes through the existing workspace store and visible To Do
  boards fetch their current scope. The loopback change indicator contains no
  workspace text or record IDs. Existing local browser-origin protections and
  the desktop update write gate still apply.
- **CLI history navigation:** the existing opt-in search can display more than
  the first 40 results. In the separately approved all-local scope, filter
  archived Codex sessions without granting any new permissions or broadening
  the provider formats. Archived sessions are still read-only until restored
  through Codex.

## Remaining parity work

- CLI command coverage, install-to-PATH and completions for other shells; native provider
  setup/sign-in/presets; broader provider history and usage/diagnostics.
- Provider profiles and account switching; session attention and trustworthy
  activity, resource and pause/hibernate controls.
- Dependency-aware worker orchestration, inbox decisions, recovery,
  bot identities, local memory, and opt-in webhook handling.
- Remote host pairing, remote/mobile control and existing SSH/WSL machines.
- Repository/worktree recipes, richer issue and PR review, and guarded repair
  actions in Source Control.
- Browser profiles, responsive viewport controls and manual element context;
  terminal window/theme/session controls and editor refinements.
- Scoped extension/MCP management, artifacts and team preferences without a
  mandatory Frondose account.

Before publishing, exercise the final change set with isolated data and
platform-specific QA. Smoke-test both Mac architectures on matching hardware
or runners, verify the live website downloads, and test release delivery
without modifying a real user's workspace. Do not publish this checkpoint as
feature parity.
