const { createUser } = require("../src/users/index");
test("creates user", () => { expect(createUser("bob").ok).toBe(true); });
