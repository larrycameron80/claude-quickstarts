/**
 * Server bootstrap — wires an EventStore, an Ed25519 keypair, a transparency
 * log, and an API-key directory into an HTTP server. Used by `npm run serve`
 * and by the server test (which binds an ephemeral port).
 */
import { createServer, type Server } from "node:http";
import type { EventStore } from "../core/eventStore";
import { generateKeyPair, type KeyPairPem } from "../core/signing";
import { TransparencyLog } from "../core/transparency";
import { ApiKeyDirectory, type Actor } from "../security/rbac";
import { createHandler, type ApiContext } from "./api";

export interface ServerOptions {
  store: EventStore;
  port?: number;
  keys?: ApiKeyDirectory;
  keypair?: KeyPairPem;
}

export interface StartedServer {
  server: Server;
  ctx: ApiContext;
  /** Actual bound port (useful when port 0 was requested). */
  port: number;
}

/** Build the API context (keys, keypair, transparency log) around a store. */
export function buildContext(store: EventStore, keys?: ApiKeyDirectory): ApiContext {
  return {
    store,
    keys: keys ?? defaultKeyDirectory(),
    keypair: generateKeyPair(),
    transparency: new TransparencyLog(),
  };
}

/**
 * Default API-key directory. In real deployments keys come from a secret store;
 * here one operator key is read from INGEST_API_KEY (falling back to a clearly
 * labeled demo key) so `npm run serve` works out of the box.
 */
export function defaultKeyDirectory(): ApiKeyDirectory {
  const operator: Actor = { id: "svc-ingest", role: "operator", label: "ingestion service" };
  const key = process.env.INGEST_API_KEY ?? "demo-ingest-key";
  return new ApiKeyDirectory({ [key]: operator });
}

/** Start the HTTP server. Resolves once it is listening. */
export function startServer(opts: ServerOptions): Promise<StartedServer> {
  const ctx: ApiContext = buildContext(opts.store, opts.keys);
  const server = createServer((req, res) => {
    void createHandler(ctx)(req, res);
  });
  return new Promise((resolve) => {
    server.listen(opts.port ?? 8787, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : (opts.port ?? 8787);
      resolve({ server, ctx, port });
    });
  });
}
