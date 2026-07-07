// Name validation — same symbol name `validate` as orders/validate.js (ambiguity trap).
const MIN = 2;
const MAX = 80;
function validate(name) {
  return typeof name === "string" && name.length >= MIN && name.length <= MAX;
}
module.exports = { validate };
