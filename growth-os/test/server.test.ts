import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { startServer } from "../src/server/server";
import { ApiKeyDirectory, type Actor } from "../src/security/rbac";

const operator: Actor = { id: "svc", role: "operator" };
const keys = new ApiKeyDirectory({ "test-key": operator });

async function withServer(fn: (base: string) => Promise<void>): Promise<void> {
  const store = buildSeededStore();
  const { server, port } = await startServer({ store, port: 0, keys });
  try {
    await fn(`http://localhost:${port}`);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

test("serves the dashboard HTML", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await res.text(), /Quantus Growth OS/);
  });
});

test("serves a verified report over the API", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/report`);
    assert.equal(res.status, 200);
    const report = (await res.json()) as { integrity: { ok: boolean }; metrics: unknown[] };
    assert.equal(report.integrity.ok, true);
    assert.ok(report.metrics.length > 0);
  });
});

test("rejects ingestion without an API key", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/ingest/stripe`, { method: "POST", body: "{}" });
    assert.equal(res.status, 401);
  });
});

test("accepts authenticated ingestion and commits the event", async () => {
  await withServer(async (base) => {
    const before = (await (await fetch(`${base}/api/report`)).json()) as { totals: { events: number } };
    const res = await fetch(`${base}/ingest/stripe`, {
      method: "POST",
      headers: { "x-api-key": "test-key", "content-type": "application/json" },
      body: JSON.stringify({
        type: "payment_intent.succeeded",
        data: { object: { id: "pi_srv", amount: 500000, currency: "usd", metadata: { contact_id: "urbanthread" } } },
      }),
    });
    assert.equal(res.status, 200);
    const result = (await res.json()) as { appended: string[] };
    assert.equal(result.appended.length, 1);

    const after = (await (await fetch(`${base}/api/report`)).json()) as { totals: { events: number } };
    assert.equal(after.totals.events, before.totals.events + 1);
  });
});

test("issues an Ed25519-signed checkpoint and records it in the transparency log", async () => {
  await withServer(async (base) => {
    const cp = (await (await fetch(`${base}/api/checkpoint`)).json()) as {
      checkpoint: { algorithm: string };
      transparencyIndex: number;
    };
    assert.equal(cp.checkpoint.algorithm, "Ed25519");
    assert.equal(cp.transparencyIndex, 0);
    const t = (await (await fetch(`${base}/api/transparency`)).json()) as { verification: { ok: boolean } };
    assert.equal(t.verification.ok, true);
  });
});
