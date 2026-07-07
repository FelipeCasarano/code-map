// @cm-file domain=core/framework-patterns exports=expandFrameworkQuery,scoreFrameworkPattern role=adaptive-framework-search
// Deterministic framework-pattern hints for cm_search. This is intentionally
// conservative: it nudges ranking when lexical evidence exists; it does not
// replace search with hard-coded framework rules.

const INTENTS = [
  { name: "controller", terms: ["controller", "controllers"], paths: [/controller\.(t|j)sx?$/i, /controller\.cs$/i, /controllers?\//i] },
  { name: "service", terms: ["service", "services"], paths: [/service\.(t|j)sx?$/i, /service\.cs$/i, /services?\//i] },
  { name: "module", terms: ["module", "modules"], paths: [/module\.(t|j)sx?$/i, /modules?\//i] },
  { name: "repository", terms: ["repository", "repositories", "repo", "repos", "data", "db"], paths: [/repo(sitory)?\.(t|j)sx?$/i, /repository\.cs$/i, /repositories?\//i, /\/(db|data)\//i] },
  { name: "entity", terms: ["entity", "entities", "model", "models"], paths: [/(entity|model)\.(t|j)sx?$/i, /(entity|model)\.cs$/i, /\/(entities|models)\//i] },
  { name: "middleware", terms: ["middleware", "middlewares"], paths: [/middleware\.(t|j)sx?$/i, /middleware\.cs$/i, /middlewares?\//i] },
  { name: "view", terms: ["view", "views"], paths: [/views\.py$/i, /views?\//i, /controller/i] },
  { name: "guard", terms: ["guard", "guards"], paths: [/guard\.(t|j)sx?$/i, /guards?\//i] },
  { name: "pipe", terms: ["pipe", "pipes"], paths: [/pipe\.(t|j)sx?$/i, /pipes?\//i] },
  { name: "interceptor", terms: ["interceptor", "interceptors"], paths: [/interceptor\.(t|j)sx?$/i, /interceptors?\//i] },
  { name: "config", terms: ["config", "configuration", "settings"], paths: [/config/i, /settings/i, /\.(json|ya?ml|toml)$/i] },
  { name: "migration", terms: ["migration", "migrations"], paths: [/migrations?\//i, /migration/i] },
  { name: "test", terms: ["test", "tests", "spec", "fixture"], paths: [/(test|spec)\.(t|j)sx?$/i, /tests?\//i, /__tests__\//i] },
  {
    name: "endpoint",
    terms: ["endpoint", "endpoints", "route", "routes", "router", "api", "handler", "handlers"],
    paths: [/routes?\//i, /router/i, /handler/i, /controller/i, /views\.py$/i, /urls\.py$/i, /endpoints?\//i],
  },
];

function pathLooksLike(rel, patterns) {
  return patterns.some((re) => re.test(rel));
}

function detectFrameworks(summaries) {
  const frameworks = new Set();
  for (const s of summaries || []) {
    const rel = String(s.rel || "");
    const lower = rel.toLowerCase();
    if (/\.(module|guard|pipe|interceptor)\.tsx?$/.test(lower)) frameworks.add("nestjs");
    if (/(^|\/)(routes?|handlers?|middleware)\//.test(lower) && /\.(js|ts|mjs|cjs)$/.test(lower)) frameworks.add("node-web");
    if (/(views|urls|serializers)\.py$/.test(lower) || /\/apps\/[^/]+\/models\.py$/.test(lower)) frameworks.add("django");
    if (/(routers?|dependencies)\.py$/.test(lower)) frameworks.add("fastapi");
    if (/controller\.cs$/.test(lower) || /program\.cs$/.test(lower) || /startup\.cs$/.test(lower)) frameworks.add("aspnet");
  }
  return Array.from(frameworks);
}

function expandFrameworkQuery(query, summaries) {
  const q = String(query || "").toLowerCase();
  const queryTerms = new Set(q.split(/[^a-z0-9_]+/).filter(Boolean));
  const intents = [];
  for (const intent of INTENTS) {
    if (intent.terms.some((t) => queryTerms.has(t))) intents.push(intent);
  }
  const frameworks = detectFrameworks(summaries);
  const matchedPatterns = intents.length ? [...frameworks.slice(0, 2), ...intents.map((i) => i.name)].slice(0, 5) : [];
  return { intents, frameworks, matchedPatterns };
}

function hasToken(doc, tokens) {
  for (const t of tokens) if (doc.tf && doc.tf.has(t)) return true;
  return false;
}

function scoreFrameworkPattern(doc, expansion) {
  if (!expansion || !expansion.intents || expansion.intents.length === 0) return 1;
  const rel = String(doc.rel || "");
  let multiplier = 1;
  for (const intent of expansion.intents) {
    if (pathLooksLike(rel, intent.paths)) multiplier += 0.28;
    if (intent.name === "endpoint" && (doc.role === "route" || hasToken(doc, ["route", "router", "endpoint", "handler", "controller"]))) multiplier += 0.18;
    if (intent.name === "test" && doc.role === "test") multiplier += 0.18;
    if (intent.name === "config" && doc.role === "config") multiplier += 0.14;
    if (intent.name === "migration" && doc.role === "schema") multiplier += 0.14;
  }

  // In code-structure searches, source files should generally outrank docs that
  // merely describe the concept.
  if ((/^(docs?|documentation)\//i.test(rel) || /\.(md|mdx)$/i.test(rel)) && expansion.intents.some((i) => i.name !== "test")) multiplier -= 0.45;

  return Math.max(0.45, Math.min(1.55, multiplier));
}

module.exports = { expandFrameworkQuery, scoreFrameworkPattern, detectFrameworks };
