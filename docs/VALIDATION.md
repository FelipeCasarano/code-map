# Validation Results

Every number here is reproducible: `npm test` for correctness, `npm run benchmark:all` for the
economy/quality matrix. The external repos are cloned as siblings of the plugin directory
(`realworld-node`, `realworld-django`, `external-express`); the two fixtures ship with the plugin.

## Latest run — 2026-07-07

| Suite | Language / stack | Cases | hit@1 | hit@3 | Baseline tokens | Code Map tokens | Savings | Harm | Negative |
|---|---|---|---|---|---|---|---|---|---|
| fixture | JS (toy auth app) | 10 | 100% | 100% | 8,115 | 707 | 91.3% | 0 | 0 |
| adversarial | JS (traps) | 16 | 100% | 100% | 7,909 | 745 | 90.6% | 0 | 0 |
| realworld-node | TypeScript / Express / Prisma | 18 | 100% | 100% | 96,538 | 1,740 | 98.2% | 0 | 0 |
| realworld-django | Python / Django REST | 14 | 100% | 100% | 51,833 | 1,241 | 97.6% | 0 | 0 |
| external-express | JavaScript (Express core) | 13 | 100% | 100% | 508,327 | 959 | 99.8% | 0 | 0 |
| **weighted total** | all reachable suites | **71** | **100%** | **100%** | **672,722** | **5,392** | **99.2%** | **0** | **0** |

**All 5 suites meet every target: ≥70% savings, ≥90% hit@1, ≥95% hit@3, zero harm, zero negative-cost queries.**

The most conservative single-suite savings in this run is **90.6%** on the adversarial fixture. The
weighted total is higher because the Express corpus has much larger grep/read baseline output.

## What each metric means

- **hit@1 / hit@3** — the correct file appears in the first / first-three returned results. Gold
  answers were verified by hand against each repository's source.
- **Savings** — Code Map's exact serialized output tokens vs a realistic agent baseline: grep output
  (matched lines, capped like a real Grep tool) plus reading the top-3 matching files to confirm.
  This is the *localization* phase only; the edit-time file read is not something any tool removes.
- **Harm** — a `resolve` query that returns the **wrong** top answer with confidence ≥ 0.7. This is the
  metric that protects the agent: a confident wrong answer is worse than no answer, because it sends
  the agent to the wrong file. **Target and result: 0.**
- **Negative** — any query whose Code Map output costs *more* tokens than the grep+read baseline.
  **Target and result: 0.**

## The adversarial suite (why it exists)

Correct answers on clean repos aren't enough; a router has to behave under ambiguity. The
`tests/fixtures/adversarial` fixture deliberately includes:

- **Duplicate basenames** — three `index.js` files. `resolve "index.js"` must return all three;
  `resolve "orders/index.js"` must disambiguate by path suffix.
- **Ambiguous symbols** — `validate` defined in both `users/` and `orders/`. A query with SKU context
  must surface the orders module.
- **Near-name traps** — `session.js` vs `sessions.js` must stay distinct.
- **Negative controls** — `paymentGateway`, `stripe.webhook`, `kafka consumer …` don't exist. Code Map
  must abstain or emit `suggest_fallback: "rg"`, never a confident hit.
- **Exclusion targets** — a lockfile, a `*.min.js`, and a 600 KB generated file that must never enter
  the index.

These are locked as regression tests in `tests/run.js` (the five `adversarial:` cases), so a future
change that reintroduces confident-wrong answers fails CI.

## Added scenario variation

This run expands the benchmark corpora from 50 to 71 cases. New coverage includes basename route
resolution, richer natural-language search queries, profile/article impact checks, extra
`neighbors` calls, ambiguous `validate` symbols, and negative controls such as `createProduct`,
`graphqlResolver`, `oauth callback`, `ProfileViewSet`, and `GraphQLSchema`.

## Reproduce

```bash
npm test               # 16 correctness tests incl. adversarial guarantees
npm run benchmark:all  # every corpus with a reachable repo; exits non-zero unless all targets met

# clone the external corpora first (as siblings of this directory):
git clone --depth 1 https://github.com/gothinkster/node-express-realworld-example-app.git ../realworld-node
git clone --depth 1 https://github.com/gothinkster/django-realworld-example-app.git ../realworld-django
git clone --depth 1 https://github.com/expressjs/express.git ../external-express
```
