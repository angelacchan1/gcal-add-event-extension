const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { createAdminAuth, validatePasscode } = require("../src/lib/admin-auth.js");

function fakeStorage() {
  const data = {};
  return {
    data,
    async get(key) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

describe("admin passcode", () => {
  test("starts with no passcode", async () => {
    assert.equal(await createAdminAuth(fakeStorage()).hasPasscode(), false);
  });

  test("verifies the right passcode and rejects others", async () => {
    const auth = createAdminAuth(fakeStorage());
    await auth.setPasscode("correct horse");
    assert.equal(await auth.hasPasscode(), true);
    assert.equal(await auth.verifyPasscode("correct horse"), true);
    assert.equal(await auth.verifyPasscode("correct horsE"), false);
    assert.equal(await auth.verifyPasscode(""), false);
  });

  test("never stores the passcode itself, and salts each hash", async () => {
    const storageA = fakeStorage();
    const storageB = fakeStorage();
    await createAdminAuth(storageA).setPasscode("same-passcode");
    await createAdminAuth(storageB).setPasscode("same-passcode");
    assert.doesNotMatch(JSON.stringify(storageA.data), /same-passcode/);
    assert.notEqual(storageA.data.adminPasscode.hash, storageB.data.adminPasscode.hash);
  });

  test("rejects short passcodes", async () => {
    assert.match(validatePasscode("12345"), /at least 6/);
    assert.equal(validatePasscode("123456"), null);
    await assert.rejects(createAdminAuth(fakeStorage()).setPasscode("abc"), /at least 6/);
  });

  test("returns false when no passcode has been set", async () => {
    assert.equal(await createAdminAuth(fakeStorage()).verifyPasscode("anything"), false);
  });

  test("changes the passcode only with the current one", async () => {
    const auth = createAdminAuth(fakeStorage());
    await auth.setPasscode("first-passcode");
    await assert.rejects(auth.changePasscode("wrong-passcode", "second-passcode"), /current passcode isn't right/);
    await auth.changePasscode("first-passcode", "second-passcode");
    assert.equal(await auth.verifyPasscode("second-passcode"), true);
    assert.equal(await auth.verifyPasscode("first-passcode"), false);
  });

  test("clears the passcode so a new one can be created", async () => {
    const auth = createAdminAuth(fakeStorage());
    await auth.setPasscode("forgotten-one");
    await auth.clearPasscode();
    assert.equal(await auth.hasPasscode(), false);
    assert.equal(await auth.verifyPasscode("forgotten-one"), false);
  });
});
