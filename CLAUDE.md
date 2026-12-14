## Branches and pull requests

Before the first commit for an issue, create a branch from an up-to-date `main` named `<type>/<issue-number>-<short-slug>` (`<type>` is `feature`, `fix`, `chore` or `docs`; for example `feature/5-first-account-login-sessions`) and commit there. Commit directly to `main` only when the maintainer explicitly asks for it in the conversation. Open a pull request only when the maintainer asks; write its body with the `pr` skill and include `Closes #<issue>`. This rule takes precedence over skill instructions such as the `implement` skill's "commit your work to the current branch". In all your responses be concise.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on `tfilo/car-log-2` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, each label named after its role (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` plus `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Coding standards and code review

Read `CODING_STANDARDS.md` at the repo root before writing code, and follow it. That includes the user interface rules, such as the pinned Table actions column and icon-only action buttons. When reviewing a change, apply the same rules.
