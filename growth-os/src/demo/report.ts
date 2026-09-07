/**
 * Generates the audit-grade Markdown report from the seeded ledger and prints
 * it to stdout. Redirect to a file to share:  npm run report > report.md
 */
import { buildSeededStore } from "./seed";
import { buildReport, renderReportMarkdown } from "../reporting/report";

const store = buildSeededStore();
const report = buildReport(store);
console.log(renderReportMarkdown(report));
