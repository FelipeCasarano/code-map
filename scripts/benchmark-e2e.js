#!/usr/bin/env node
// @cm-file domain=scripts/benchmark-e2e role=end-to-end-eval
// Judges the plugin against a gold corpus: answer quality (hit@1/hit@3) and token
// cost vs a simulated realistic agent baseline (grep output + reading top candidate files).
//
// Usage: node scripts/benchmark-e2e.js --root <repo> --corpus <corpus.json> [--sync]
// Corpus entry: { "tool": "resolve"|"search"|"impact"|"neighbors", "q": "...", "expect": ["path-suffix", ...] }
// A case passes hit@K when any expected suffix matches one of the first K returned rels.
const path = require("path");
const fs = require("fs");
const cm = require("../src/core");
const { estimateTokens } = require("../src/core/tokens");
const { writeBenchmark } = require("../src/core/stats");

function parseArgs(argv) {
  const out = { sync: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") out.root = path.resolve(argv[++i]);
    else if (argv[i] === "--corpus") out.corpus = path.resolve(argv[++i]);
    else if (argv[i] === "--sync") out.sync = true;
  }
  return out;
}

// Simulated realistic baseline: the agent greps the repo for the query's rarest term
// (matched lines, capped like a real Grep tool output), then reads the top-3 files
// that matched to confirm/act. This is what Claude Code does without the plugin.
function grepBaseline(root, files, query) {
  const terms = Array.from(
    new Set(
      String(query)
        .toLowerCase()
        .split(/[^a-z0-9_/]+/)
        .filter((t) => t.length >= 3)
    )
  ).sort((a, b) => b.length - a.length);
  if (!terms.length) terms.push(String(query).toLowerCase());

  // The agent greps term by term until one lands; each failed attempt still costs a
  // round of tool output. Then it reads the top-3 matching files to confirm.
  let grepChars = 0;
  let matchedFiles = [];
  for (const term of terms) {
    let lineCount = 0;
    const matched = [];
    for (const f of files) {
      let text;
      try {
        text = fs.readFileSync(path.join(root, f.rel), "utf8");
      } catch {
        continue;
      }
      const lines = text.split(/\r?\n/);
      let hit = false;
      for (let i = 0; i < lines.length && lineCount < 200; i++) {
        if (lines[i].toLowerCase().includes(term)) {
          grepChars += f.rel.length + String(i).length + lines[i].length + 3;
          lineCount++;
          hit = true;
        }
      }
      if (hit) matched.push(f);
    }
    if (matched.length) {
      matchedFiles = matched;
      break;
    }
    grepChars += 120; // empty grep round still produces tool output
  }
  matchedFiles.sort((a, b) => (b.tokens || 0) - (a.tokens || 0));
  let readTokens = 0;
  for (const f of matchedFiles.slice(0, 3)) readTokens += f.tokens || 0;
  const grepTokens = Math.max(estimateTokens("x".repeat(grepChars)), 40);
  return grepTokens + readTokens;
}

function relsOf(result) {
  const arr = result.hits || result.files || result.neighbors || [];
  return arr.map((h) => h.rel || h.key).filter(Boolean);
}

function hitAt(rels, expect, k) {
  return rels.slice(0, k).some((rel) => expect.some((e) => rel.endsWith(e)));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.root || !args.corpus) {
    console.error("Usage: node scripts/benchmark-e2e.js --root <repo> --corpus <corpus.json> [--sync]");
    process.exit(1);
  }
  const corpus = JSON.parse(fs.readFileSync(args.corpus, "utf8"));
  if (args.sync) cm.cm_sync({ root: args.root, force: true });
  const ctx = cm.loadIndex(args.root);
  if (!ctx.index) {
    console.error("No index at " + args.root + " (run with --sync)");
    process.exit(1);
  }

  const rows = [];
  for (const c of corpus) {
    const opts = { root: args.root, record: false, _ctx: ctx };
    const t0 = Date.now();
    let result;
    if (c.tool === "resolve") result = cm.cm_resolve(c.q, opts);
    else if (c.tool === "search") result = cm.cm_search(c.q, opts);
    else if (c.tool === "impact") result = cm.cm_impact(c.q, opts);
    else if (c.tool === "neighbors") result = cm.cm_neighbors(c.q, opts);
    else continue;
    const ms = Date.now() - t0;
    const delivered = estimateTokens(JSON.stringify(result));
    const baseline = grepBaseline(args.root, ctx.index.files, c.baselineQuery || c.q);
    const rels = relsOf(result);
    const confident = result.ok && typeof result.confidence === "number" ? result.confidence >= 0.7 : !!result.ok;
    let hit1, hit3, harm;
    if (!c.expect || c.expect.length === 0) {
      // Negative control: the target does not exist. Correct behavior is a miss or an
      // explicit low-confidence signal; a confident hit would mislead the agent.
      const abstained = !result.ok || result.suggest_fallback || (typeof result.confidence === "number" && result.confidence < 0.7);
      hit1 = hit3 = !!abstained;
      harm = !abstained;
    } else {
      hit1 = hitAt(rels, c.expect, 1);
      hit3 = hitAt(rels, c.expect, 3);
      // Harm = wrong top answer delivered with high confidence (only resolve carries
      // confidence semantics; search/impact results are ranked candidates by contract).
      harm = c.tool === "resolve" && !hit1 && confident;
    }
    rows.push({
      tool: c.tool,
      q: c.q,
      hit1,
      hit3,
      harm,
      delivered,
      baseline,
      saved: baseline - delivered,
      savedPct: baseline > 0 ? (baseline - delivered) / baseline : 0,
      ms,
    });
  }

  const n = rows.length;
  const agg = {
    cases: n,
    hit1: rows.filter((r) => r.hit1).length / n,
    hit3: rows.filter((r) => r.hit3).length / n,
    totalBaseline: rows.reduce((s, r) => s + r.baseline, 0),
    totalDelivered: rows.reduce((s, r) => s + r.delivered, 0),
    negativeCases: rows.filter((r) => r.saved < 0).length,
    harmCases: rows.filter((r) => r.harm).length,
    p50ms: rows.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(n / 2)],
  };
  agg.savedPct = (agg.totalBaseline - agg.totalDelivered) / agg.totalBaseline;

  const pad = (s, w) => String(s).padEnd(w);
  console.log(pad("tool", 10) + pad("query", 34) + pad("@1", 4) + pad("@3", 4) + pad("cm", 7) + pad("base", 7) + "saved%");
  for (const r of rows) {
    console.log(
      pad(r.tool, 10) +
        pad(r.q.slice(0, 32), 34) +
        pad(r.hit1 ? "Y" : ".", 4) +
        pad(r.hit3 ? "Y" : ".", 4) +
        pad(r.delivered, 7) +
        pad(r.baseline, 7) +
        (r.savedPct * 100).toFixed(0) + "%" + (r.saved < 0 ? "  <-- NEGATIVE" : "") + (r.harm ? "  <-- HARM" : "")
    );
  }
  console.log("");
  console.log(`hit@1=${(agg.hit1 * 100).toFixed(0)}%  hit@3=${(agg.hit3 * 100).toFixed(0)}%  saved=${(agg.savedPct * 100).toFixed(1)}%  negative=${agg.negativeCases}  harm=${agg.harmCases}  p50=${agg.p50ms}ms`);
  const goals = { savedPct: agg.savedPct >= 0.7, hit1: agg.hit1 >= 0.9, hit3: agg.hit3 >= 0.95, noNegative: agg.negativeCases === 0, noHarm: agg.harmCases === 0 };
  const met = Object.values(goals).every(Boolean);
  console.log("META " + (met ? "ATINGIDA" : "NAO atingida") + " " + JSON.stringify(goals));
  writeBenchmark({ at: new Date().toISOString(), corpus: path.basename(args.corpus), agg, rows }, args.root);
  process.exit(met ? 0 : 2);
}

main();
