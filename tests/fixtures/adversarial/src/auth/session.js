// Single active session per user. Note the sibling file sessions.js (plural) manages
// the collection — a deliberate near-name trap for the resolver.
const TTL_MS = 1000 * 60 * 30;

function openSession(userId) {
  return { userId, token: `sess_${userId}_${Date.now()}`, expiresAt: Date.now() + TTL_MS };
}

function isExpired(session) {
  return !session || Date.now() > session.expiresAt;
}

function refresh(session) {
  if (isExpired(session)) return openSession(session.userId);
  return { ...session, expiresAt: Date.now() + TTL_MS };
}

module.exports = { openSession, isExpired, refresh };
