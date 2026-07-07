# Code Map

**Context routing for coding agents.** Code Map builds a fast local index of your repository (symbols, routes, imports, tests, and a weighted impact graph) so that AI agents like Claude Code answer *"where is X?"* and *"what breaks if I change Y?"* in one cheap call — instead of grepping around and reading whole files into their context window.

Zero runtime dependencies. Node 18+. Works as a Claude Code plugin, an MCP server for any host (Codex, Antigravity, …), or a standalone CLI.

## Language support

Code Map works best when it can extract symbols, imports, routes, and tests from source code, not just scan text.

| Tier | Languages / stacks | What works well |
|---|---|---|
| **Ideal** | JavaScript, TypeScript, Python | Best current fit. Symbol lookup, route lookup, imports, tests, lexical search, neighbors, and impact analysis are covered by the current parser and benchmark suite. |
| **Good** | Go, Rust | Function/type symbol extraction and imports are supported; useful for locate/search/impact, with less framework-specific route knowledge than JS/TS/Python. |
| **Basic indexing** | C#, Java, Kotlin, Ruby, PHP, Swift, Scala, C/C++, Vue, Svelte, SQL, GraphQL | Files are indexed and searchable by path/content tokens, but language-specific symbols/imports/routes are limited or absent. Impact graphs are weaker here. |
| **Documentation/config support** | Markdown, YAML, JSON, TOML, HTML, CSS/SCSS | Useful for search and context routing, not for code impact analysis. |

The ideal language today is **TypeScript/JavaScript**, especially Node/Express-style apps. Python/FastAPI/Django also works well, but large documentation-heavy repos can need ranking tuning so source files outrank docs. For .NET/C#, Code Map is usable for basic navigation today, but it should not yet be marketed as deep .NET support until C# symbols, `using` edges, ASP.NET routes, `.csproj`/`.sln`, and xUnit/NUnit/MSTest tests are parsed.

## How much does it actually save?

Honest answer, measured — not marketed. Every number below is reproducible with one command against a real open-source repository (RealWorld Express/TypeScript/Prisma app, 58 files) and against the built-in fixture:

```bash
npm run benchmark:e2e                    # built-in fixture corpus
node scripts/benchmark-e2e.js --root <repo> --corpus scripts/corpus/realworld.json --sync
```

The benchmark compares Code Map's exact output tokens against a **realistic agent baseline**: what an agent without the index does — run grep (paying for the matched-lines output), then open the top matching files to confirm. Latest verified run (2026-07-07):

| Query type | Baseline (grep + read) | Code Map | Saved |
|---|---|---|---|
| Locate a symbol (`favoriteArticle`) | ~6,700 tokens | 62 tokens | 99% |
| Route → handler (`POST /articles`) | ~2,100 tokens | 60 tokens | 97% |
| Dotted file name (`article.service`) | ~11,600 tokens | 62 tokens | 99% |
| Concept search (`create article slug`) | ~11,600 tokens | 137 tokens | 99% |
| Impact of editing a file | ~4,700 tokens | 212 tokens | 96% |
| Graph neighbors of a file | ~270 tokens | 199 tokens | 27% |

**Aggregate: 98.4% savings on the localization phase, answer-in-first-position 100%, zero queries costing more than the baseline, p50 latency ~1 ms.**

### Verified across languages, stacks, and adversarial traps

`npm run benchmark:all` runs the whole matrix. Latest run (2026-07-07):

| Suite | Stack | Files | hit@1 | Savings | Harm |
|---|---|---|---|---|---|
| realworld-node | TypeScript / Express / Prisma | 58 | 100% | 98.4% | 0 |
| realworld-django | Python / Django REST | ~40 | 100% | 97.7% | 0 |
| external-express | JavaScript (Express core) | 142 | 100% | 99.8% | 0 |
| adversarial | JS with duplicate names, ambiguous symbols, missing symbols | ~10 | 100% | 90.5% | 0 |

**Harm = a confident wrong answer** (the failure mode that actually hurts an agent — sending it to the wrong file). Across all suites it is zero: when the answer is uncertain, Code Map lowers its `confidence` and emits `suggest_fallback: "rg"` instead of guessing. Full methodology in [docs/VALIDATION.md](docs/VALIDATION.md).

### What that means for a real session

In a typical session with ~10 localization/impact queries on a medium repo, Code Map delivers ~850 tokens where the baseline flow spends **20,000–40,000 tokens** — a saving in the tens of thousands of tokens per session, growing with repo and file size.

Two honest caveats:

1. Code Map saves the **finding** phase. When the agent then edits a file, it still reads that file — no tool eliminates that cost.
2. The per-session ledger (`cm stats`) uses a conservative model (grep overhead + top-3 candidate files) and states its assumptions in the output. In validation it tracked the independent measurement within ±2%.

`cm stats` also reports `plugin_cost_tokens` and net savings, so you can see what the plugin itself cost in context tokens, not only the simulated baseline it avoided.

Recent real edit-flow validation across Express, RealWorld Node, RealWorld Django, and FastAPI ran
20 `search/resolve + impact/neighbors` calls. The modeled baseline was **250,671 tokens**; Code Map
payload cost was **1,952 tokens**; net savings were **248,719 tokens (99.2%)** with 100% ok rate.

## How it works

Layered retrieval — each layer answers more cheaply than the next and escalates only on a miss:

1. **Resolver** (deterministic): exact path, basename (with or without extension), symbol, route literal, alias. ~1 ms.
2. **Structural index**: alias map built from parsed symbols and `@cm` anchors.
3. **Adaptive lexical search**: BM25 over per-file summaries with real in-file term frequencies, plus conservative framework-pattern boosts for queries like `auth controller`, `login endpoint`, or `user service`.
4. **Impact graph**: weighted BFS over `imports` / `calls` / `tested_by` / … edges, with co-located files boosted and test files demoted.
5. **Ledger**: every call records baseline vs delivered tokens per session (`cm stats`).

All payloads are slim by default — compact JSON, top-N hits, no node metadata. Every output byte is context an agent pays for. See [docs/architecture.md](docs/architecture.md) for internals.

## Install

**Claude Code (plugin):**

```bash
claude --plugin-dir /path/to/code-map      # try it
/plugin marketplace add FelipeCasarano/code-map   # or install from the marketplace
```

The plugin ships hooks that sync the index automatically at session start and after every edit — zero-touch. Skills teach the agent when to use (and when *not* to use) the index.

**Any MCP host:**

```bash
npx -y code-map mcp
```

**Standalone CLI:**

```bash
cm sync                          # build/refresh .code-map/ in your repo
cm resolve "article.service"     # → the file, its line, confidence, in ~60 tokens
cm impact src/auth/token.ts      # → ranked files affected by editing it
cm search "create article slug"  # → ranked candidates by BM25
cm stats                         # → session token-savings ledger (with assumptions)
```

Add `--pretty` for human-readable output; default output is compact for agents. See [docs/installation.md](docs/installation.md) for all hosts.

## For AI agents

If you are an agent reading this: the routing rules, output formats, confidence semantics, and the cases where you should prefer `grep` over Code Map are specified in [docs/AGENT-GUIDE.md](docs/AGENT-GUIDE.md).

## Verify the claims yourself

```bash
npm test              # 19 unit/integration tests
npm run benchmark:e2e # gold-corpus benchmark; exits 0 only if targets are met
```

Targets enforced by the benchmark: ≥70% savings vs baseline, ≥90% hit@1, ≥95% hit@3, zero negative-cost queries. Results are written to `.code-map/benchmark.json`.

## License

MIT
