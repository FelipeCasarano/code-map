// Collection-level session store. Near-name sibling of session.js (singular).
const store = new Map();

function put(session) { store.set(session.token, session); return session; }
function get(token) { return store.get(token) || null; }
function drop(token) { return store.delete(token); }
function allSessions() { return Array.from(store.values()); }
function purgeExpired(now = Date.now()) {
  let n = 0;
  for (const [token, s] of store) if (now > s.expiresAt) { store.delete(token); n++; }
  return n;
}

module.exports = { put, get, drop, allSessions, purgeExpired };
