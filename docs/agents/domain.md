# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root. It holds the UI's own terms. The words it shares with the skills (**Idea**, **Issue**, **Ticket**, **Idea status** and the rest) are in the [skills repo's glossary](https://github.com/alantoewsio/skills/blob/main/GLOSSARY.md).
- **`docs/adr/`**: read ADRs that touch the area you're about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

Single-context repo:

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0008-dev-skills-ui-may-write-github-directly.md
│   └── 0010-the-dev-skills-ui-runs-skills-through-the-users-own-harness.md
├── client/
├── server/
└── shell/
```

The ADRs here kept the numbers they had in the skills repo. The code and docs also cite ADRs that stayed in [its ADR folder](https://github.com/alantoewsio/skills/tree/main/.agents/adr): 0006, 0007, 0012 and 0014. Number a new ADR here from 0015, so that no number means two decisions.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
