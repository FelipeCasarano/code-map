// @cm-file domain=core/impact exports=impact role=weighted-bfs-impact-set
const { loadIndex } = require("./indexer");
const { resolve } = require("./resolver");
const { pickNodeId } = require("./neighbors");

// @cm id=impact role=entry involves=Graph,resolver affects=cm_impact.cli,benchmark.impact_recall
function impact(target, opts = {}) {
  const t0 = Date.now();
  const ctx = opts._ctx || loadIndex(opts.root);
  if (!ctx.index) return { ok: false, reason: "no-index", impact: [], elapsedMs: 0 };

  let id = pickNodeId(ctx.graph, target);
  if (!id) {
    const r = resolve(target, { _ctx: ctx, limit: 1 });
    if (r.ok) {
      const top = r.hits[0];
      id =
        pickNodeId(ctx.graph, top.rel) ||
        pickNodeId(ctx.graph, `${top.rel}#${top.name}`) ||
        pickNodeId(ctx.graph, top.name);
    }
  }
  if (!id) return { ok: false, reason: "node-not-found", target, impact: [], elapsedMs: Date.now() - t0 };

  const fileLimit = opts.limit || 30;
  const useTyped = process.env.CM_IMPACT_TYPED === "1" || opts.typed === true;
  // A5: explicit mode. "direct" => depth=1, no anchor edges; high precision.
  // "transitive" => depth>=2, full propagation rules; high recall.
  // Default in slim mode is "direct"; otherwise "transitive" to keep legacy behavior.
  const slim = process.env.CM_PAYLOAD_SLIM !== "0";
  // Transitive by default: recall matters more than the few tokens direct mode saves,
  // since the slim payload caps the output size either way.
  const mode = opts.mode || "transitive";
  let set;
  if (useTyped && typeof ctx.graph.impactPrecise === "function") {
    const isDirect = mode === "direct";
    set = ctx.graph.impactPrecise(id, {
      depth: isDirect ? 1 : (opts.depth || 2),
      limit: Math.max(fileLimit * 2, 12),
      decay: opts.decay || (isDirect ? 0.9 : 0.7),
      includeAnchors: !isDirect,
    });
  } else {
    // Pull a wider raw set so cross-file results survive the file projection step.
    const rawLimit = Math.max(fileLimit * 6, 60);
    set = ctx.graph.impact(id, {
      depth: opts.depth || 2,
      limit: rawLimit,
      decay: opts.decay || 0.55,
    });
  }

  // Project graph nodes back to file paths for caller convenience.
  // Ranking heuristics on top of the raw BFS score: files co-located with the target
  // tend to change together (boost); test files matter but rarely block an edit (demote).
  const targetRel = id.startsWith("file::") ? id.slice(6) : (id.split("::")[1] || "").split("#")[0];
  const targetDir = targetRel.includes("/") ? targetRel.slice(0, targetRel.lastIndexOf("/")) : "";
  const targetIsTest = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(targetRel);
  const files = [];
  const seenFiles = new Set();
  for (const item of set) {
    const node = item.node;
    let rel = null;
    if (node.type === "file") rel = node.key;
    else if (node.file) rel = node.file;
    if (rel && !seenFiles.has(rel)) {
      seenFiles.add(rel);
      let score = item.score;
      const relDir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
      if (targetDir && relDir === targetDir) score *= 1.15;
      if (!targetIsTest && /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(rel)) score *= 0.85;
      files.push({ rel, score, via: item.path, sourceType: node.type, sourceKey: node.key });
    }
  }
  files.sort((a, b) => b.score - a.score);
  files.length = Math.min(files.length, fileLimit);

  if (slim) {
    // Tighter limit in slim mode: ground-truth impact sets are usually 1-3 files; over-returning
    // wastes tokens and hurts precision without helping recall.
    const slimLimit = Math.min(fileLimit, 8);
    return {
      ok: true,
      files: files.slice(0, slimLimit).map((f) => ({
        rel: f.rel,
        score: Number(f.score.toFixed(2)),
        via: Array.isArray(f.via) ? f.via.join(">") : f.via,
      })),
    };
  }
  return {
    ok: true,
    target,
    nodeId: id,
    impact: set,
    files,
    elapsedMs: Date.now() - t0,
  };
}

module.exports = { impact };
