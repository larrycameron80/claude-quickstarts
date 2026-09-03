/**
 * Source-linked reporting.
 *
 * The deliverable that most directly out-competes an agency dashboard: a report
 * where every KPI is printed *next to* its formula, its inputs, the count of
 * source events behind it, and the integrity status of the underlying ledger.
 * A reader never has to take a number on faith.
 */
import type { EventStore } from "../core/eventStore";
import { MetricsEngine, type MetricResult } from "../metrics/engine";

export interface GrowthReport {
  generatedAt: string;
  headHash: string;
  integrity: {
    ok: boolean;
    eventsChecked: number;
    detail?: string;
  };
  totals: {
    events: number;
    contacts: number;
  };
  metrics: MetricResult[];
}

/** Build the structured report object. */
export function buildReport(store: EventStore): GrowthReport {
  const integrity = store.verifyIntegrity();
  const engine = new MetricsEngine(store);
  return {
    generatedAt: new Date().toISOString(),
    headHash: store.headHash(),
    integrity: {
      ok: integrity.ok,
      eventsChecked: integrity.checked,
      detail: integrity.detail,
    },
    totals: {
      events: store.all().length,
      contacts: store.contactIds().length,
    },
    metrics: engine.all(),
  };
}

/** Render the report as an audit-friendly Markdown document. */
export function renderReportMarkdown(report: GrowthReport): string {
  const lines: string[] = [];
  lines.push("# Quantus Growth OS — Verified Performance Report");
  lines.push("");
  lines.push(`_Generated: ${report.generatedAt}_`);
  lines.push("");
  lines.push("## Ledger integrity");
  lines.push("");
  lines.push(
    `- **Status:** ${report.integrity.ok ? "✅ VERIFIED" : "❌ TAMPER DETECTED"}`,
  );
  lines.push(`- **Events checked:** ${report.integrity.eventsChecked}`);
  lines.push(`- **Head hash:** \`${report.headHash}\``);
  if (report.integrity.detail) {
    lines.push(`- **Detail:** ${report.integrity.detail}`);
  }
  lines.push(
    `- **Corpus:** ${report.totals.events} events across ${report.totals.contacts} contacts`,
  );
  lines.push("");
  lines.push("> Every metric below is reproducible from the event log and is");
  lines.push("> stamped with the head hash above. Recompute against the same log");
  lines.push("> and you get the same number — or the integrity check fails.");
  lines.push("");
  lines.push("## KPIs");
  lines.push("");
  lines.push("| Metric | Value | Formula | Source events | Integrity |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const m of report.metrics) {
    lines.push(
      `| ${m.label} | **${m.display}** | \`${m.formula}\` | ${m.sourceEventIds.length} | ${
        m.integrityVerified ? "✅" : "❌"
      } |`,
    );
  }
  lines.push("");
  lines.push("## Methodology & provenance");
  lines.push("");
  for (const m of report.metrics) {
    lines.push(`### ${m.label} — ${m.display}`);
    lines.push("");
    lines.push(`- **Formula:** \`${m.formula}\``);
    lines.push(
      `- **Inputs:** ${Object.entries(m.inputs)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ")}`,
    );
    lines.push(`- **Methodology:** ${m.methodology}`);
    lines.push(
      `- **Provenance:** ${m.sourceEventIds.length} source event(s)` +
        (m.sourceEventIds.length > 0
          ? ` — e.g. ${m.sourceEventIds.slice(0, 3).join(", ")}${
              m.sourceEventIds.length > 3 ? ", …" : ""
            }`
          : ""),
    );
    lines.push("");
  }
  return lines.join("\n");
}
