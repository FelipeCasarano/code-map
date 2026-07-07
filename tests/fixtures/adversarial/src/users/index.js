const { validate } = require("./validate");
const { openSession } = require("../auth/session");

// User creation and lifecycle. Kept deliberately verbose to resemble a real module
// so that token-savings measurements are not dominated by toy file sizes.
const DEFAULT_ROLE = "member";
const roles = new Set(["member", "admin", "owner", "billing", "readonly"]);

function normalizeName(name) {
  if (typeof name !== "string") return "";
  return name.trim().replace(/\s+/g, " ");
}

function createUser(name, opts = {}) {
  const clean = normalizeName(name);
  if (!validate(clean)) {
    return { ok: false, error: "invalid-name", name: clean };
  }
  const role = roles.has(opts.role) ? opts.role : DEFAULT_ROLE;
  const session = opts.startSession ? openSession(clean) : null;
  return { ok: true, name: clean, role, session, createdAt: Date.now() };
}

function promoteUser(user, role) {
  if (!user || !user.ok) return { ok: false, error: "no-user" };
  if (!roles.has(role)) return { ok: false, error: "unknown-role", role };
  return { ...user, role, promotedAt: Date.now() };
}

function deactivateUser(user) {
  if (!user || !user.ok) return { ok: false, error: "no-user" };
  return { ...user, active: false, deactivatedAt: Date.now() };
}

module.exports = { createUser, promoteUser, deactivateUser, normalizeName };
