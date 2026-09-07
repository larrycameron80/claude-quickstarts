import { test } from "node:test";
import assert from "node:assert/strict";
import { can, authorize, permissionsFor, AuthorizationError, ApiKeyDirectory, type Actor } from "../src/security/rbac";

const admin: Actor = { id: "u1", role: "admin" };
const operator: Actor = { id: "u2", role: "operator" };
const viewer: Actor = { id: "u3", role: "viewer" };

test("roles grant the expected permissions", () => {
  assert.equal(can(admin, "policy:configure"), true);
  assert.equal(can(operator, "event:append"), true);
  assert.equal(can(operator, "policy:configure"), false);
  assert.equal(can(viewer, "report:read"), true);
  assert.equal(can(viewer, "event:append"), false);
});

test("authorize throws for a missing permission", () => {
  assert.doesNotThrow(() => authorize(operator, "orchestration:run"));
  assert.throws(() => authorize(viewer, "event:append"), AuthorizationError);
});

test("permissionsFor lists a role's permissions", () => {
  assert.ok(permissionsFor("analyst").includes("data:export"));
  assert.ok(!permissionsFor("analyst").includes("event:append"));
});

test("ApiKeyDirectory resolves keys to actors", () => {
  const dir = new ApiKeyDirectory({ "k-1": operator });
  assert.equal(dir.resolve("k-1")?.id, "u2");
  assert.equal(dir.resolve("nope"), null);
  assert.equal(dir.resolve(undefined), null);
});
