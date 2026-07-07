# Code Map — Agent Guide

This document is written for AI coding agents (Claude Code, Codex, or any MCP host). It specifies when to call each tool, what the payloads mean, and — just as important — when Code Map is the wrong tool.

## Why you should care

Your context window is the budget. Measured on a real repository, one `cm_resolve` call answers "where is this symbol?" in ~60 tokens; the grep-then-read flow you would otherwise run costs 2,000–12,000 tokens for the same answer. Over a session with ~10 lookups that is tens of thousands of tokens you keep for actual work. The index is already built (a SessionStart hook syncs it) and stays fresh (a PostToolUse hook re-syncs after edits, incrementally, ~10 ms).

## Tool routing

| You need | Call | Typical cost |
|---|---|---|
| Locate a file, symbol, route, or test by name | `cm_resolve <query>` | ~60 tokens |
| Free-text / conceptual search ("where is slug generation?", "auth controller", "user service") | `cm_search <query>` | ~130 tokens |
| What imports / is imported by X | `cm_neighbors <path>` | ~200 tokens |
| Blast radius before editing X | `cm_impact <path>` | ~210 tokens |
| Why did a lookup answer the way it did | `cm_explain <query>` | diagnostic only |

Escalation order for "find something": `resolve` → (miss) → `search` → (miss or low confidence) → native grep. Never start with grep for a *name* you can spell — the resolver handles exact paths, basenames with or without extension (`article.service` finds `article.service.ts`), dotted symbol names, and route literals (`POST /articles`).

Before any non-trivial edit or refactor: `cm_impact <file>` once. It returns the ranked set of files that change with the target (importers, tests, co-located modules). Read those, not the whole directory.

`cm_search` also recognizes common framework/language structure words. Use natural queries such as
`auth controller`, `login endpoint`, `user service`, `payment repository`, `auth guard`, or
`users module`; the search layer will lightly boost matching NestJS, Express/Fastify, ASP.NET,
Django/FastAPI, and generic backend file patterns when the repo shape supports them.

## Reading the payloads

All tools return compact JSON. Fields that matter:

- `hits[].rel` / `files[].rel` — repo-relative path. `line` and `kind` (function/class/route/test/file) when known.
- `score` — ranking confidence, 0–1 for resolve. `confidence` < 0.6 or `suggest_fallback: "rg"` means the answer is weak: verify with grep instead of trusting it.
- `layer` — which resolution layer answered (`symbol-exact`, `route-exact`, `basename-no-ext`, `fuzzy-basename`, …). Deterministic layers (`*-exact`) can be trusted outright; fuzzy layers deserve a confirming glance.
- `via` (impact) — the edge path, e.g. `←imports` = "this file imports the target".
- `stale: true` — the index may be outdated; run `cm sync` (or trust it less).

Results are capped (3 resolve hits, 5 search hits, 8 impact/neighbors entries) on purpose. If you legitimately need more, pass `--limit N` — don't loop the same query.

## When NOT to use Code Map

Use native tools instead when:

1. **Searching file contents for a literal string** — an error message, log line, config value, UI copy. The index stores identifiers and structure, not full text. Use grep.
2. **You already know the exact path** and need the contents — just Read it; resolving adds a round trip for nothing.
3. **No index / stale index and you can't sync** — fall back to grep for that query rather than trusting stale hits.
4. **Cross-repo or dependency questions** — the index covers this repository only; `node_modules` and vendored code are deliberately excluded.

## Anti-patterns

- ❌ `ls -R` / directory walking / reading README+package.json "to orient yourself" — `cm_search` over summaries is the oriented view.
- ❌ Opening 3–5 candidate files to guess which holds a symbol — that is exactly the 6,000-token flow the resolver replaces.
- ❌ Editing a shared utility without `cm_impact` first.
- ❌ Re-resolving the same query every turn — the answer doesn't change unless the file does.
- ❌ Trusting a `fuzzy-basename` or sub-0.6-confidence hit without verification.

## Adaptive search hints

When `cm_search` detects framework structure intent, it may return `matchedPatterns`, for example
`["nestjs","controller"]` or `["endpoint"]`. Use this as a hint that Code Map applied backend
framework pattern boosts. It is not proof of correctness; still use confidence, rank, and file reads
before editing.

## Token accounting (what `cm_stats` reports)

Every tool call records baseline and plugin-cost numbers into a per-session ledger:

- `raw_candidate_tokens` — the modeled baseline: ~150 tokens of grep output + the full token size of the top-3 candidate files this result points at (i.e., what you would have read without the index).
- `delivered_tokens` — the exact serialized payload you received.

- `plugin_cost_tokens` - explicit alias for the current plugin payload cost; equal to `delivered_tokens` in this version.
- `gross_saved_tokens` / `saved_tokens` - baseline avoided minus delivered payload, preserved for compatibility.
- `net_saved_tokens` / `net_saved_percent` - baseline avoided minus `plugin_cost_tokens`.

The model errs conservative and is stated in the `assumptions` field of every `cm stats` response. Sync/indexing CPU and disk work are latency, not context tokens, so they are not included in token cost.

## One-line mental model

> Spell what you know (`resolve`), describe what you don't (`search`), check the blast radius before you cut (`impact`), and drop to grep when you're hunting literal strings.
