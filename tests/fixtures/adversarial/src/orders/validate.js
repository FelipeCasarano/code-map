// SKU validation — same symbol name `validate` as users/validate.js (ambiguity trap).
const SKU_RE = /^SKU-\d{4,}$/;
function validate(sku) {
  return typeof sku === "string" && SKU_RE.test(sku);
}
module.exports = { validate };
