/**
 * Unit economics — the numbers that decide whether growth is actually a
 * business. Agencies quote CAC and revenue; they rarely quote LTV:CAC, gross
 * margin, sales-cycle length, or cohort conversion. All are derivable from the
 * one log, with assumptions stated explicitly (never hidden inside a number).
 */
import type { EventStore } from "../core/eventStore";

export interface EconomicsAssumptions {
  /** Gross margin applied to revenue to get gross profit. Default 0.70. */
  grossMarginRate: number;
}

const DEFAULT_ASSUMPTIONS: EconomicsAssumptions = { grossMarginRate: 0.7 };

function money(minor: number): string {
  return `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface CohortRow {
  cohortMonth: string;
  identified: number;
  won: number;
  winRate: number;
}

export interface EconomicsReport {
  assumptions: EconomicsAssumptions;
  customersWon: number;
  totalRevenueMinor: number;
  arpuMinor: number;
  grossProfitMinor: number;
  ltvMinor: number;
  cacMinor: number;
  /** LTV:CAC ratio; the classic > 3 benchmark for a healthy funnel. */
  ltvCacRatio: number;
  avgSalesCycleDays: number;
  cohorts: CohortRow[];
  methodology: string[];
  sourceEventIds: string[];
  computedAt: string;
  display: Record<string, string>;
}

/** Compute unit economics from the event log. */
export function economics(
  store: EventStore,
  assumptions: EconomicsAssumptions = DEFAULT_ASSUMPTIONS,
): EconomicsReport {
  const wins = store.byType("DealWon");
  const spend = store.byType("AdSpendRecorded");
  const identified = store.byType("ContactIdentified");

  const wonContacts = new Set(wins.map((w) => w.contactId));
  const customersWon = wonContacts.size;
  const totalRevenueMinor = wins.reduce((s, w) => s + w.value.amountMinor, 0);
  const spendMinor = spend.reduce((s, e) => s + e.cost.amountMinor, 0);

  const arpuMinor = customersWon === 0 ? 0 : Math.round(totalRevenueMinor / customersWon);
  const grossProfitMinor = Math.round(totalRevenueMinor * assumptions.grossMarginRate);
  const ltvMinor = customersWon === 0 ? 0 : Math.round(grossProfitMinor / customersWon);
  const cacMinor = customersWon === 0 ? 0 : Math.round(spendMinor / customersWon);
  const ltvCacRatio = cacMinor === 0 ? 0 : ltvMinor / cacMinor;

  // Sales cycle: first touch → win, per won contact.
  const firstTouchByContact = new Map<string, number>();
  for (const e of store.all()) {
    const ts = Date.parse(e.occurredAt);
    const cur = firstTouchByContact.get(e.contactId);
    if (cur === undefined || ts < cur) firstTouchByContact.set(e.contactId, ts);
  }
  const cycleDays: number[] = [];
  for (const win of wins) {
    const first = firstTouchByContact.get(win.contactId);
    if (first !== undefined) {
      cycleDays.push((Date.parse(win.occurredAt) - first) / 86_400_000);
    }
  }
  const avgSalesCycleDays =
    cycleDays.length === 0 ? 0 : cycleDays.reduce((s, d) => s + d, 0) / cycleDays.length;

  // Acquisition cohorts by month of first touch.
  const monthOf = (ts: number) => new Date(ts).toISOString().slice(0, 7);
  const cohortMap = new Map<string, { identified: Set<string>; won: Set<string> }>();
  for (const e of identified) {
    const m = monthOf(Date.parse(e.occurredAt));
    const row = cohortMap.get(m) ?? { identified: new Set(), won: new Set() };
    row.identified.add(e.contactId);
    cohortMap.set(m, row);
  }
  for (const win of wins) {
    const first = firstTouchByContact.get(win.contactId);
    if (first === undefined) continue;
    const m = monthOf(first);
    const row = cohortMap.get(m) ?? { identified: new Set(), won: new Set() };
    row.won.add(win.contactId);
    cohortMap.set(m, row);
  }
  const cohorts: CohortRow[] = [...cohortMap.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([cohortMonth, r]) => ({
      cohortMonth,
      identified: r.identified.size,
      won: r.won.size,
      winRate: r.identified.size === 0 ? 0 : r.won.size / r.identified.size,
    }));

  return {
    assumptions,
    customersWon,
    totalRevenueMinor,
    arpuMinor,
    grossProfitMinor,
    ltvMinor,
    cacMinor,
    ltvCacRatio,
    avgSalesCycleDays,
    cohorts,
    methodology: [
      `Gross profit = revenue × ${assumptions.grossMarginRate} (stated margin assumption).`,
      "LTV = gross profit ÷ customers won (realized, one-time; no repeat-purchase modeling).",
      "CAC = recorded ad spend ÷ customers won (paid CAC; excludes labor/tooling).",
      "Sales cycle = mean days from a won contact's first logged touch to its DealWon.",
      "Cohorts group contacts by the month of their first touch; winRate = won ÷ identified.",
    ],
    sourceEventIds: [
      ...wins.map((w) => w.id),
      ...spend.map((s) => s.id),
      ...identified.map((i) => i.id),
    ],
    computedAt: new Date().toISOString(),
    display: {
      arpu: money(arpuMinor),
      ltv: money(ltvMinor),
      cac: money(cacMinor),
      grossProfit: money(grossProfitMinor),
      ltvCac: `${ltvCacRatio.toFixed(2)}:1`,
      salesCycle: `${avgSalesCycleDays.toFixed(1)} days`,
    },
  };
}
