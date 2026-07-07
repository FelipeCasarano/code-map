// @cm-file domain=core/search exports=search role=hybrid-lexical-search
// BM25-lite over keyTokens + path tokens, with anchor + role boosts.
const { loadIndex } = require("./indexer");
const { expandFrameworkQuery, scoreFrameworkPattern } = require("./frameworkPatterns");

const STOP = new Set(["the", "and", "for", "with", "from", "this", "that", "into", "are", "use", "get", "set"]);

function tokenize(q) {
  return Array.from(
    new Set(
      String(q || "")
        .toLowerCase()
        .split(/[^a-z0-9_]+/)
        .filter((t) => t && t.length >= 2 && !STOP.has(t))
    )
  );
}

function pathTokens(rel) {
  return rel.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function buildPostings(summaries) {
  const df = new Map();
  const docs = summaries.map((s) => {
    const ptoks = pathTokens(s.rel);
    const stoks = (s.keyTokens || []).map((t) => t.toLowerCase());
    const sym = (s.headlineSymbols || []).flatMap((h) => tokenize(h.split(":").pop()));
    const route = (s.routes || []).flatMap((r) => tokenize(r));
    const tf = new Map();
    for (const tok of [...ptoks, ...sym, ...route]) tf.set(tok, (tf.get(tok) || 0) + 1);
    // Real in-file frequency (capped so noise can't dominate) — a term used 29 times
    // in a service file must outrank a single mention in a neighbor.
    const counts = s.tokenFreq || {};
    for (const tok of stoks) {
      const c = Math.min(counts[tok] || 1, 20);
      tf.set(tok, (tf.get(tok) || 0) + c);
    }
    let length = 0;
    for (const v of tf.values()) length += v;
    for (const tok of tf.keys()) df.set(tok, (df.get(tok) || 0) + 1);
    return { rel: s.rel, role: s.role, tf, length, anchored: !!s.anchors };
  });
  return { docs, df, N: docs.length };
}

const K1 = 1.3;
// Mild length normalization: summaries are already capped per file, so document
// length says little about relevance here (unlike prose corpora).
const B = 0.35;

// @cm id=search role=ranking involves=loadIndex,buildPostings affects=cm_search.cli,baseline-comparison
function search(query, opts = {}) {
  const t0 = Date.now();
  const ctx = opts._ctx || loadIndex(opts.root);
  if (!ctx.index) return { ok: false, reason: "no-index", hits: [], elapsedMs: 0 };
  const tokens = tokenize(query);
  if (!tokens.length) return { ok: false, reason: "empty-query", hits: [], elapsedMs: 0 };

  const expansion = expandFrameworkQuery(query, ctx.summaries);
  const { docs, df, N } = buildPostings(ctx.summaries);
  const avgLen = docs.reduce((s, d) => s + d.length, 0) / Math.max(1, docs.length);
  const scored = [];
  for (const d of docs) {
    let score = 0;
    let matched = 0;
    for (const t of tokens) {
      const tf = d.tf.get(t);
      if (!tf) continue;
      matched++;
      const idf = Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
      const norm = (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (d.length / avgLen)));
      score += idf * norm;
    }
    if (matched === 0) continue;
    if (d.anchored) score *= 1.15;
    if (d.role === "test" && !tokens.some((t) => /test|spec/.test(t))) score *= 0.85;
    if (d.role === "route" && tokens.some((t) => /route|api|endpoint|http/.test(t))) score *= 1.1;
    const patternBoost = scoreFrameworkPattern(d, expansion);
    score *= patternBoost;
    scored.push({ rel: d.rel, score: Number(score.toFixed(4)), matched, role: d.role });
  }
  scored.sort((a, b) => b.score - a.score);
  const slim = process.env.CM_PAYLOAD_SLIM !== "0";
  const limit = opts.limit || (slim ? 5 : 12);
  if (slim) {
    // Coverage-based confidence: a top hit matching 1 of 3 query terms is a guess,
    // not an answer. Below 0.5 the agent should verify with grep instead.
    const coverage = scored.length ? scored[0].matched / tokens.length : 0;
    const payload = {
      ok: scored.length > 0,
      hits: scored.slice(0, limit).map((s) => ({ rel: s.rel, score: Number(s.score.toFixed(2)), role: s.role })),
      confidence: Number(Math.min(1, coverage).toFixed(2)),
    };
    if (expansion.matchedPatterns.length) payload.matchedPatterns = expansion.matchedPatterns;
    if (!scored.length || coverage < 0.5) payload.suggest_fallback = "rg";
    return payload;
  }
  return {
    ok: scored.length > 0,
    query,
    hits: scored.slice(0, limit),
    matchedPatterns: expansion.matchedPatterns,
    elapsedMs: Date.now() - t0,
    candidatesConsidered: docs.length,
  };
}

module.exports = { search, tokenize };
