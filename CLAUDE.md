# React Webpack Rails Tutorial — Claude Code Guide

@AGENTS.md

## Claude Code Notes

- **Shared project guide:** `@AGENTS.md` above imports the single source of truth in `AGENTS.md` (architecture map, React on Rails Pro/RSC conventions, build/dev workflows, testing, Control Plane deployment, `bin/conductor-exec` Conductor compatibility, and Shaka configuration). If a tool reads this file without expanding `@` imports, read `AGENTS.md` directly.
- **PR review triage:** Follow `prompts/address-review.md` (as required in `AGENTS.md`) when asked to triage or address GitHub PR review comments — it handles paginated review/issue comments and GraphQL resolved-thread filtering. The repo also includes a legacy `.claude/commands/address-review.md` slash command, which only fetches a single page of comments without resolved-thread filtering.
