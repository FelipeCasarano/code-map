# Validation Results

Every number here is reproducible: `npm test` for correctness, `npm run benchmark:all` for the
economy/quality matrix. The external repos are cloned as siblings of the plugin directory
(`realworld-node`, `realworld-django`, `external-express`); the two fixtures ship with the plugin.

## Latest run — 2026-07-07

| Suite | Language / stack | Files | hit@1 | hit@3 | Savings | Harm | Negative |
|---|---|---|---|---|---|---|---|
| fixture | JS (toy auth app) | 8 | 100% | 100% | 91.2% | 0 | 0 |
| adversarial | JS (traps) | ~10 | 100% | 100% | 90.5% | 0 | 0 |
| realworld-node | TypeScript / Express / Prisma | 58 | 100% | 100% | 98.4% | 0 | 0 |
| realworld-django | Python / Django REST | ~40 | 100% | 100% | 97.7% | 0 | 0 |
| external-express | JavaScript (Express core) | 142 | 100% | 100% | 99.8% | 0 | 0 |

**All 5 suites meet every target: ≥70% savings, ≥90% hit@1, ≥95% hit@3, zero harm, zero negative-cost queries.**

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

## Reproduce

```bash
npm test               # 16 correctness tests incl. adversarial guarantees
npm run benchmark:all  # every corpus with a reachable repo; exits non-zero unless all targets met

# clone the external corpora first (as siblings of this directory):
git clone --depth 1 https://github.com/gothinkster/node-express-realworld-example-app.git ../realworld-node
git clone --depth 1 https://github.com/gothinkster/django-realworld-example-app.git ../realworld-django
git clone --depth 1 https://github.com/expressjs/express.git ../external-express
```
