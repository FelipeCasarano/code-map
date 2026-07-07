const { validate } = require("./validate");

// Order aggregate: creation, totals, and state transitions. Verbose on purpose so
// the benchmark measures realistic per-file token costs.
const STATES = ["pending", "paid", "shipped", "delivered", "cancelled"];
const TRANSITIONS = {
  pending: ["paid", "cancelled"],
  paid: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

function createOrder(sku, qty = 1) {
  if (!validate(sku)) return { ok: false, error: "invalid-sku", sku };
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: "invalid-qty", qty };
  return { ok: true, sku, qty, state: "pending", lines: [{ sku, qty }], createdAt: Date.now() };
}

function addLine(order, sku, qty) {
  if (!order || !order.ok) return { ok: false, error: "no-order" };
  if (!validate(sku)) return { ok: false, error: "invalid-sku", sku };
  return { ...order, lines: [...order.lines, { sku, qty }] };
}

function transition(order, next) {
  if (!order || !order.ok) return { ok: false, error: "no-order" };
  const allowed = TRANSITIONS[order.state] || [];
  if (!allowed.includes(next)) return { ok: false, error: "illegal-transition", from: order.state, to: next };
  return { ...order, state: next, updatedAt: Date.now() };
}

module.exports = { createOrder, addLine, transition, STATES };
