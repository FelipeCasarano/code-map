// @cm-file domain=tests/runner role=zero-dep-test-runner
const path = require("path");
const fs = require("fs");

const cases = [];
function test(name, fn) { cases.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error("Assertion failed: " + (msg || "")); }
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`Expected ${JSON.stringify(b)} got ${JSON.stringify(a)} (${msg || ""})`); }

const FIXTURE = path.join(__dirname, "fixtures", "sample-project");
const tmpRoot = path.join(__dirname, "..", ".tmp-test-root");

function setupFixture() {
  // Copy fixture to a tmp directory so .code-map lives outside the repo.
  if (fs.existsSync(tmpRoot)) fs.rmSync(tmpRoot, { recursive: true, force: true });
  fs.mkdirSync(tmpRoot, { recursive: true });
  copyDir(FIXTURE, tmpRoot);
  return tmpRoot;
}
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

const cm = require("../src/core");

test("sync builds an index", () => {
  const root = setupFixture();
  const r = cm.cm_sync({ root });
  assert(r.fileCount >= 6, "expected fixture files indexed: " + r.fileCount);
  assert(r.symbolCount > 0, "expected symbols");
});

test("resolve finds a file by basename", () => {
  const root = tmpRoot;
  const r = cm.cm_resolve("login.js", { root });
  assert(r.ok, "should resolve");
  assert(r.hits[0].rel.endsWith("login.js"), "first hit should be login.js: " + r.hits[0].rel);
});

test("resolve finds a symbol exact name", () => {
  const r = cm.cm_resolve("login", { root: tmpRoot });
  assert(r.ok, "should resolve symbol");
  const top = r.hits.find((h) => h.kind === "function" || h.kind === "symbol" || h.kind === "method");
  assert(top, "expected a symbol-kind hit");
});

test("resolve finds a route literal", () => {
  const r = cm.cm_resolve("POST /login", { root: tmpRoot });
  assert(r.ok && r.hits.some((h) => h.kind === "route"), "expected route hit");
});

test("search returns ranked summaries", () => {
  const r = cm.cm_search("login password", { root: tmpRoot });
  assert(r.ok && r.hits.length > 0, "expected search hits");
});

test("adaptive search boosts Nest-style controller patterns", () => {
  const r = cm.cm_search("users controller", { root: tmpRoot });
  assert(r.ok, "search ok");
  assert(r.hits[0].rel.endsWith("nest/users.controller.ts"), "controller should rank first: " + JSON.stringify(r));
  assert((r.matchedPatterns || []).includes("controller"), "expected controller pattern: " + JSON.stringify(r));
});

test("adaptive search boosts guard and endpoint intent", () => {
  const guard = cm.cm_search("auth guard", { root: tmpRoot });
  assert(guard.ok, "guard search ok");
  assert(guard.hits[0].rel.endsWith("nest/auth.guard.ts"), "guard should rank first: " + JSON.stringify(guard));
  assert((guard.matchedPatterns || []).includes("guard"), "expected guard pattern");

  const endpoint = cm.cm_search("login endpoint", { root: tmpRoot });
  assert(endpoint.ok, "endpoint search ok");
  const top = endpoint.hits[0].rel;
  assert(top.endsWith("auth/routes.js") || top.endsWith("nest/users.controller.ts"), "endpoint should prefer route/controller: " + JSON.stringify(endpoint));
  assert((endpoint.matchedPatterns || []).includes("endpoint"), "expected endpoint pattern");
});

test("adaptive search leaves ordinary queries without pattern hints", () => {
  const r = cm.cm_search("login password", { root: tmpRoot, record: false });
  assert(r.ok, "search ok");
  assert(!r.matchedPatterns || r.matchedPatterns.length === 0, "ordinary query should not emit framework patterns: " + JSON.stringify(r));
});

test("neighbors finds an imported file", () => {
  const r = cm.cm_neighbors("src/auth/login.js", { root: tmpRoot });
  assert(r.ok, "neighbors ok");
  const refs = r.neighbors.map((n) => n.key);
  assert(refs.some((k) => k && k.includes("userRepo.js")), "expected userRepo neighbor: " + JSON.stringify(refs));
});

test("resolve matches basename without extension, source over test", () => {
  const r = cm.cm_resolve("userRepo", { root: tmpRoot });
  assert(r.ok, "should resolve userRepo");
  assert(r.hits[0].rel.endsWith("db/userRepo.js"), "first hit should be the source file: " + r.hits[0].rel);
});

test("stats ledger stays in a plausible token range", () => {
  const r = cm.cm_resolve("login.js", { root: tmpRoot, sessionId: "ledger-test" });
  assert(r.ok, "resolve ok");
  const s = cm.cm_stats({ root: tmpRoot, sessionId: "ledger-test" });
  const sum = s.summary;
  assert(sum.raw_candidate_tokens >= 150, "raw must include grep overhead: " + sum.raw_candidate_tokens);
  assert(sum.delivered_tokens > 5, "delivered must be real payload tokens: " + sum.delivered_tokens);
  assert(sum.plugin_cost_tokens === sum.delivered_tokens, "plugin cost is delivered payload in v1: " + JSON.stringify(sum));
  assert(sum.gross_saved_tokens === sum.saved_tokens, "gross savings should preserve saved_tokens compatibility");
  assert(sum.net_saved_tokens === sum.raw_candidate_tokens - sum.plugin_cost_tokens, "net savings subtract plugin cost: " + JSON.stringify(sum));
  assert(typeof sum.net_saved_percent === "number", "expected net_saved_percent");
  assert(sum.delivered_tokens < sum.raw_candidate_tokens, "resolve must save tokens vs baseline");
});

test("impact spans transitively", () => {
  const r = cm.cm_impact("src/utils/jwt.js", { root: tmpRoot });
  assert(r.ok && r.files.length > 0, "expected impact files");
  const rels = r.files.map((f) => f.rel);
  assert(rels.some((p) => p.endsWith("auth/login.js")), "expected login.js in impact");
});

test("explain composes resolver + search + impact", () => {
  const r = cm.cm_explain("login.js", { root: tmpRoot });
  assert(r.resolver && r.resolver.ok, "explain.resolver ok");
});

test("stats records events", () => {
  const r = cm.cm_stats({ root: tmpRoot });
  assert(r.summary.events > 0, "expected recorded events: " + JSON.stringify(r.summary));
});

// --- Adversarial correctness guarantees (locked as regression) ---
const ADV = path.join(__dirname, "fixtures", "adversarial");
const advTmp = path.join(__dirname, "..", ".tmp-adv-root");
function setupAdversarial() {
  if (fs.existsSync(advTmp)) fs.rmSync(advTmp, { recursive: true, force: true });
  copyDir(ADV, advTmp);
  // Generate the oversized blob at test time instead of committing 600 KB of junk.
  const gen = path.join(advTmp, "src", "generated");
  fs.mkdirSync(gen, { recursive: true });
  fs.writeFileSync(path.join(gen, "huge-generated.js"), "// generated\n" + "const x".padEnd(600 * 1024, "x"));
  cm.cm_sync({ root: advTmp, force: true });
  return advTmp;
}

test("adversarial: duplicate basename returns all, path suffix disambiguates", () => {
  const root = setupAdversarial();
  const all = cm.cm_resolve("index.js", { root });
  const rels = all.hits.map((h) => h.rel);
  assert(rels.filter((r) => r.endsWith("/index.js")).length >= 3, "expected 3 index.js hits: " + JSON.stringify(rels));
  const one = cm.cm_resolve("orders/index.js", { root });
  assert(one.hits[0].rel.endsWith("orders/index.js"), "suffix must disambiguate: " + one.hits[0].rel);
});

test("adversarial: ambiguous symbol resolves in the queried module via search", () => {
  const root = advTmp;
  const r = cm.cm_search("validate sku order", { root });
  assert(r.ok, "search ok");
  assert(r.hits[0].rel.includes("orders/"), "sku context should surface orders/: " + r.hits[0].rel);
});

test("adversarial: near-name files stay distinct (session vs sessions)", () => {
  const root = advTmp;
  const sing = cm.cm_resolve("session", { root });
  const plur = cm.cm_resolve("sessions", { root });
  assert(sing.hits[0].rel.endsWith("auth/session.js"), "session -> session.js: " + sing.hits[0].rel);
  assert(plur.hits[0].rel.endsWith("auth/sessions.js"), "sessions -> sessions.js: " + plur.hits[0].rel);
});

test("adversarial: nonexistent symbol does not answer with high confidence", () => {
  const root = advTmp;
  const r = cm.cm_resolve("paymentGateway", { root });
  const confident = r.ok && (typeof r.confidence !== "number" || r.confidence >= 0.7) && !r.suggest_fallback;
  assert(!confident, "must abstain or flag low confidence for missing symbol: " + JSON.stringify(r));
});

test("adversarial: index excludes lockfile, minified, and oversized files", () => {
  const root = advTmp;
  const idx = cm.loadIndex(root);
  const rels = idx.index.files.map((f) => f.rel);
  assert(!rels.some((r) => r.endsWith("package-lock.json")), "lockfile must be excluded");
  assert(!rels.some((r) => r.endsWith(".min.js")), "minified must be excluded");
  assert(!rels.some((r) => r.includes("huge-generated")), "oversized must be excluded");
});

let pass = 0, fail = 0;
for (const c of cases) {
  try {
    c.fn();
    pass++;
    console.log("PASS  " + c.name);
  } catch (e) {
    fail++;
    console.log("FAIL  " + c.name + "\n      " + e.message);
  }
}
console.log(`\n${pass}/${cases.length} passed, ${fail} failed`);
for (const dir of [tmpRoot, advTmp]) {
  try { if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
process.exit(fail > 0 ? 1 : 0);
