// @cm-file domain=core/api exports=cm_resolve,cm_search,cm_neighbors,cm_impact,cm_sync,cm_stats,cm_explain role=public-tool-surface
const { syncIndex, loadIndex, isIndexStale } = require("./indexer");
const { resolve } = require("./resolver");
const { search } = require("./search");
const { neighbors } = require("./neighbors");
const { impact } = require("./impact");
const { explain } = require("./explain");
const { recordEvent, sessionSummary } = require("./stats");
const { estimateTokens } = require("./tokens");

function flag(name) {
  return process.env["CM_" + name.toUpperCase()] === "1";
}

// Delivered tokens: exactly what the agent receives — the serialized payload.
function honestDelivered(result) {
  if (!result) return 0;
  try {
    return estimateTokens(JSON.stringify(result));
  } catch {
    return 0;
  }
}

// Baseline model: without the index, an agent greps (~150 tokens of output) and then
// opens the top candidate files to confirm. We charge the tokens of up to 3 candidate
// files actually referenced by this result. Documented in `cm stats` as `assumptions`.
const GREP_OVERHEAD_TOKENS = 150;
function realisticRaw(result, ctx) {
  let raw = GREP_OVERHEAD_TOKENS;
  try {
    if (!ctx || !ctx.index || !result) return raw;
    const byRel = new Map(ctx.index.files.map((f) => [f.rel, f.tokens || 0]));
    const rels = [];
    const collect = (arr, key) => {
      for (const item of arr || []) {
        const rel = item[key];
        if (rel && !rels.includes(rel)) rels.push(rel);
      }
    };
    collect(result.hits, "rel");
    collect(result.files, "rel");
    collect(result.neighbors, "key");
    for (const rel of rels.slice(0, 3)) raw += byRel.get(rel) || 0;
  } catch {}
  return raw;
}

function withRecording(name, fn) {
  return function (input, opts = {}) {
    const t0 = Date.now();
    let ctx = opts._ctx;
    if (!ctx) {
      try {
        ctx = loadIndex(opts.root);
      } catch {}
    }
    const result = fn(input, { ...opts, _ctx: ctx }) || {};
    const elapsed = Date.now() - t0;
    // Stale warning: if the repo fingerprint shifted, mark result and degrade confidence.
    if (flag("stale_warn") && opts && opts.root) {
      try {
        const s = isIndexStale(opts.root);
        if (s && s.stale) {
          result.stale = true;
          result.stale_reason = s.reason;
          if (typeof result.confidence === "number") result.confidence = Math.min(result.confidence, 0.4);
          else result.confidence = 0.4;
        }
      } catch {}
    }
    if (opts.record !== false) {
      const raw = realisticRaw(result, ctx);
      const delivered = honestDelivered(result);
      recordEvent(
        {
          tool: name,
          ok: !!result.ok,
          raw_candidate_tokens: raw,
          delivered_tokens: delivered,
          plugin_cost_tokens: delivered,
          elapsedMs: elapsed,
          notes: result.layer || result.reason || null,
        },
        { root: opts.root, sessionId: opts.sessionId }
      );
    }
    return result;
  };
}

module.exports = {
  cm_resolve: withRecording("cm_resolve", resolve),
  cm_search: withRecording("cm_search", search),
  cm_neighbors: withRecording("cm_neighbors", neighbors),
  cm_impact: withRecording("cm_impact", impact),
  cm_explain: withRecording("cm_explain", explain),
  cm_sync: syncIndex,
  cm_stats: sessionSummary,
  loadIndex,
};
