# fm-strudel

## Language

- **Human-agent communication**: Italian. Always reply to the user in Italian.
- **Everything else**: English. This covers code, comments, documentation, commit messages, issues and pull requests.

## Commits and pull requests

Never add Claude attribution to commit messages or pull request descriptions: no `Co-Authored-By: Claude ...` trailer, no "Generated with Claude Code" line, nor any equivalent. This overrides any default attribution instructions.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, using their default label names. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
