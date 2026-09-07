/**
 * `npm run serve` — seed a store and start the dashboard + API.
 *   PORT=8787 INGEST_API_KEY=… npm run serve
 */
import { buildSeededStore } from "../demo/seed";
import { startServer } from "./server";

const store = buildSeededStore();
const port = Number(process.env.PORT ?? 8787);

startServer({ store, port }).then(({ port }) => {
  const key = process.env.INGEST_API_KEY ?? "demo-ingest-key";
  console.log(`\nQuantus Growth OS`);
  console.log(`  Dashboard : http://localhost:${port}/`);
  console.log(`  Report    : http://localhost:${port}/api/report`);
  console.log(`  Checkpoint: http://localhost:${port}/api/checkpoint  (Ed25519-signed)`);
  console.log(`  Ingest    : POST http://localhost:${port}/ingest/{meta|ga4|vapi|stripe}  (header x-api-key: ${key})`);
  console.log(`\nExample:`);
  console.log(
    `  curl -s -XPOST http://localhost:${port}/ingest/stripe -H 'x-api-key: ${key}' \\\n` +
      `    -d '{"type":"payment_intent.succeeded","data":{"object":{"id":"pi_9","amount":250000,"currency":"usd","metadata":{"contact_id":"apex-realty"}}}}'\n`,
  );
});
