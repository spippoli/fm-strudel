# fm-strudel

## Language

- **Human-agent communication**: Italian. Always reply to the user in Italian.
- **Everything else**: English. This covers code, comments, documentation, commit messages, issues and pull requests.

## Commits and pull requests

Never add Claude attribution to commit messages or pull request descriptions: no `Co-Authored-By: Claude ...` trailer, no "Generated with Claude Code" line, nor any equivalent. This overrides any default attribution instructions.

## Branch hygiene

- **Keep local aligned with remote.** Run `git fetch --prune origin` and fast-forward local `main` before starting work and after every merge. Push commits on feature branches as soon as they are made. If local and remote have diverged, stop and tell the user; never force either side to match.
- **Delete merged branches, both remote and local.** Do it right after the merge, e.g. `gh pr merge --delete-branch`, then check that no local copy or worktree is left. Squash merges are not detected by `git branch --merged`, so confirm with `gh pr list --state merged --head <branch>` and check that the branch has no commits newer than the merged PR.
- **Never delete unmerged branches**, such as `research/*` assets linked from issues, or worktrees still in use by an agent.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, using their default label names. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
