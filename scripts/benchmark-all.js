#!/usr/bin/env node
// Runs every gold corpus that has a reachable repo and prints one summary line each,
// then an overall verdict. External repos (django/express/node) are skipped with a
// note when not present, so this stays green in a fresh checkout.
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const PARENT = path.join(ROOT, "..");
// External benchmark repos may sit inside the plugin root (gitignored) or as siblings
// of it, depending on checkout layout — resolve to whichever exists.
function findRepo(name) {
  for (const base of [ROOT, PARENT]) {
    const p = path.join(base, name);
    if (fs.existsSync(p)) return p;
  }
  return path.join(ROOT, name); // reported as missing/SKIP if absent
}
const SUITES = [
  { name: "fixture", root: path.join(ROOT, "tests/fixtures/sample-project"), corpus: "fixture.json" },
  { name: "adversarial", root: path.join(ROOT, "tests/fixtures/adversarial"), corpus: "adversarial.json" },
  { name: "realworld-node", root: findRepo("realworld-node"), corpus: "realworld.json" },
  { name: "realworld-django", root: findRepo("realworld-django"), corpus: "django.json" },
  { name: "external-express", root: findRepo("external-express"), corpus: "express.json" },
];

let ran = 0, met = 0;
for (const s of SUITES) {
  if (!fs.existsSync(s.root)) {
    console.log(`SKIP  ${s.name.padEnd(18)} (repo not present at ${path.relative(PARENT, s.root)})`);
    continue;
  }
  ran++;
  const corpus = path.join(__dirname, "corpus", s.corpus);
  let out = "";
  let ok = false;
  try {
    out = execFileSync("node", [path.join(__dirname, "benchmark-e2e.js"), "--root", s.root, "--corpus", corpus, "--sync"], { encoding: "utf8" });
    ok = true;
  } catch (e) {
    out = (e.stdout || "") + (e.stderr || "");
  }
  const line = out.split(/\r?\n/).find((l) => l.startsWith("hit@1=")) || "(no summary)";
  const metThis = /META ATINGIDA/.test(out);
  if (metThis) met++;
  console.log(`${metThis ? "PASS" : "FAIL"}  ${s.name.padEnd(18)} ${line}`);
}
console.log(`\n${met}/${ran} suites met all targets` + (ran < SUITES.length ? `  (${SUITES.length - ran} skipped)` : ""));
process.exit(met === ran ? 0 : 1);
