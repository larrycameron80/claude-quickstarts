/**
 * HTTP API — a zero-dependency Node `http` request handler exposing the whole
 * system: read-only verified analytics, a signed checkpoint endpoint, an
 * append-only transparency log, and authenticated webhook ingestion.
 *
 * Reads are open (the lowest role is `report:read`); writes (`/ingest/*`)
 * require an API key that resolves to an actor holding `event:append`. Every
 * ingested webhook flows through the same validation + hash chain as everything
 * else, so the dashboard a client sees is provably backed by the raw events.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { EventStore } from "../core/eventStore";
import { buildReport } from "../reporting/report";
import { MetricsEngine } from "../metrics/engine";
import { attributionTable } from "../metrics/attribution";
import { economics } from "../metrics/economics";
import { evaluateSlos } from "../reliability/slo";
import { resolveIdentities } from "../domain/identity";
import { signCheckpointEd25519, keyFingerprint, type KeyPairPem } from "../core/signing";
import { TransparencyLog } from "../core/transparency";
import { ApiKeyDirectory, AuthorizationError } from "../security/rbac";
import { ingest, INGEST_SOURCES, type IngestSource } from "../ingestion/ingest";
import { dashboardHtml } from "./dashboard";

export interface ApiContext {
  store: EventStore;
  keys: ApiKeyDirectory;
  keypair: KeyPairPem;
  transparency: TransparencyLog;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(text);
}

function readBody(req: IncomingMessage, limitBytes = 1_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error("payload too large"));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

export function createHandler(ctx: ApiContext) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    try {
      // ── Dashboard ─────────────────────────────────────────────────────────
      if (method === "GET" && (path === "/" || path === "/index.html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(dashboardHtml());
        return;
      }

      // ── Read-only analytics ──────────────────────────────────────────────
      if (method === "GET" && path === "/api/report") return sendJson(res, 200, buildReport(ctx.store));
      if (method === "GET" && path === "/api/metrics") return sendJson(res, 200, new MetricsEngine(ctx.store).all());
      if (method === "GET" && path === "/api/attribution") return sendJson(res, 200, attributionTable(ctx.store));
      if (method === "GET" && path === "/api/economics") return sendJson(res, 200, economics(ctx.store));
      if (method === "GET" && path === "/api/slo") return sendJson(res, 200, evaluateSlos(ctx.store));
      if (method === "GET" && path === "/api/identity") return sendJson(res, 200, resolveIdentities(ctx.store));

      // ── Signed checkpoint + transparency log ─────────────────────────────
      if (method === "GET" && path === "/api/checkpoint") {
        const checkpoint = signCheckpointEd25519(ctx.store.all(), ctx.keypair);
        const entry = ctx.transparency.record(checkpoint);
        return sendJson(res, 200, {
          checkpoint,
          fingerprint: keyFingerprint(ctx.keypair.publicKey),
          transparencyIndex: entry.index,
        });
      }
      if (method === "GET" && path === "/api/transparency") {
        return sendJson(res, 200, { entries: ctx.transparency.all(), verification: ctx.transparency.verify() });
      }

      // ── Authenticated ingestion ──────────────────────────────────────────
      if (method === "POST" && path.startsWith("/ingest/")) {
        const source = path.slice("/ingest/".length) as IngestSource;
        if (!INGEST_SOURCES.includes(source)) return sendJson(res, 404, { error: `unknown source '${source}'` });
        const actor = ctx.keys.resolve(req.headers["x-api-key"] as string | undefined);
        if (!actor) return sendJson(res, 401, { error: "missing or invalid API key (x-api-key)" });
        let payload: unknown;
        try {
          payload = JSON.parse((await readBody(req)) || "{}");
        } catch {
          return sendJson(res, 400, { error: "invalid JSON body" });
        }
        try {
          const result = ingest(source, payload, ctx.store, { actor });
          return sendJson(res, 200, result);
        } catch (err) {
          if (err instanceof AuthorizationError) return sendJson(res, 403, { error: err.message });
          throw err;
        }
      }

      sendJson(res, 404, { error: `not found: ${method} ${path}` });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : "internal error" });
    }
  };
}
