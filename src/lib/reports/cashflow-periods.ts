// Roll the cashflow report's monthly columns up into quarters / years, either
// calendar or Australian financial year (FY ends 30 June; FY26 = Jul 2025 –
// Jun 2026, FY quarter 1 = Jul–Sep). The API stays monthly for those; the
// report transforms the response so every downstream renderer works
// unchanged. Weeks don't nest in months, so for "week" the API buckets by
// week itself (`bucket=week`, keys "W<Monday>") and no rollup is needed.

import type { CashflowCategory, CashflowReport } from "@/app/api/reports/cashflow/route";

export type CashflowPeriod = "week" | "month" | "quarter" | "year" | "fyQuarter" | "fy";

export const CASHFLOW_PERIODS: ReadonlyArray<{ value: CashflowPeriod; label: string; avgLabel: string }> = [
  { value: "week", label: "Week", avgLabel: "Avg/wk" },
  { value: "month", label: "Month", avgLabel: "Avg/mo" },
  { value: "quarter", label: "Quarter", avgLabel: "Avg/qtr" },
  { value: "year", label: "Year", avgLabel: "Avg/yr" },
  { value: "fyQuarter", label: "FY quarter", avgLabel: "Avg/qtr" },
  { value: "fy", label: "FY", avgLabel: "Avg/yr" },
];

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const yy = (y: number) => String(y % 100).padStart(2, "0");
const pad = (n: number) => String(n).padStart(2, "0");

/** Week key for a "YYYY-MM-DD" date: "W" + the Monday on or before it. */
export function weekKey(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  d.setUTCDate(d.getUTCDate() - back);
  return `W${d.toISOString().slice(0, 10)}`;
}

/** Every week key whose week overlaps [from, to]. */
export function weekKeys(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${weekKey(from).slice(1)}T00:00:00Z`);
  const end = new Date(`${to.slice(0, 10)}T00:00:00Z`);
  while (d <= end) {
    out.push(`W${d.toISOString().slice(0, 10)}`);
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

const addDaysIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** FY ending year for a calendar month: Jul 2025 → FY26. */
const fyOf = (y: number, m: number) => (m >= 7 ? y + 1 : y);

/** Map a "YYYY-MM" month to its period key. Keys are self-describing so
 *  `periodRange` can be resolved from the key alone. */
export function periodKey(month: string, period: CashflowPeriod): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  switch (period) {
    case "week":
      // Weeks come pre-bucketed from the API; a full date maps to its week.
      return month.length >= 10 ? weekKey(month) : month;
    case "month":
      return month;
    case "quarter":
      return `${y}-Q${Math.ceil(m / 3)}`;
    case "year":
      return String(y);
    case "fyQuarter":
      return `FY${yy(fyOf(y, m))}-Q${Math.ceil((((m + 5) % 12) + 1) / 3)}`;
    case "fy":
      return `FY${yy(fyOf(y, m))}`;
  }
}

/** First calendar month ("YYYY-MM") and month count for a period key. */
function keyStart(key: string): { y: number; m: number; months: number } {
  let r: RegExpMatchArray | null;
  if ((r = key.match(/^(\d{4})-(\d{2})$/))) return { y: +r[1], m: +r[2], months: 1 };
  if ((r = key.match(/^(\d{4})-Q([1-4])$/))) return { y: +r[1], m: (+r[2] - 1) * 3 + 1, months: 3 };
  if ((r = key.match(/^(\d{4})$/))) return { y: +r[1], m: 1, months: 12 };
  if ((r = key.match(/^FY(\d{2})-Q([1-4])$/))) {
    const fy = 2000 + +r[1];
    const startMonth0 = 6 + (+r[2] - 1) * 3; // Jul=6 (0-based) for Q1
    return { y: fy - 1 + Math.floor(startMonth0 / 12), m: (startMonth0 % 12) + 1, months: 3 };
  }
  if ((r = key.match(/^FY(\d{2})$/))) return { y: 2000 + +r[1] - 1, m: 7, months: 12 };
  throw new Error(`Unknown cashflow period key: ${key}`);
}

function addMonthsYM(y: number, m: number, n: number): { y: number; m: number } {
  const i = y * 12 + (m - 1) + n;
  return { y: Math.floor(i / 12), m: (i % 12) + 1 };
}

/** Date range + display label for a period key. Pass the report window to
 *  clip a partial period so a drill-down never leaves the window. */
export function periodRange(
  key: string,
  window?: { from: string; to: string },
): { from: string; to: string; label: string } {
  const wk = key.match(/^W(\d{4}-\d{2}-\d{2})$/);
  if (wk) {
    let from = wk[1];
    let to = addDaysIso(wk[1], 6);
    if (window) {
      if (window.from > from) from = window.from;
      if (window.to < to) to = window.to;
    }
    return { from, to, label: periodLabel(key) };
  }
  const { y, m, months } = keyStart(key);
  const last = addMonthsYM(y, m, months - 1);
  const lastDay = new Date(Date.UTC(last.y, last.m, 0)).getUTCDate();
  let from = `${y}-${pad(m)}-01`;
  let to = `${last.y}-${pad(last.m)}-${pad(lastDay)}`;
  if (window) {
    if (window.from > from) from = window.from;
    if (window.to < to) to = window.to;
  }
  return { from, to, label: periodLabel(key) };
}

export function periodLabel(key: string): string {
  let r: RegExpMatchArray | null;
  if ((r = key.match(/^W(\d{4})-(\d{2})-(\d{2})$/))) return `${+r[3]} ${MONTH_NAMES[+r[2] - 1]}`;
  if ((r = key.match(/^(\d{4})-(\d{2})$/))) return `${MONTH_NAMES[+r[2] - 1]} '${r[1].slice(2)}`;
  if ((r = key.match(/^(\d{4})-Q([1-4])$/))) return `Q${r[2]} '${r[1].slice(2)}`;
  if ((r = key.match(/^FY(\d{2})-Q([1-4])$/))) return `Q${r[2]} FY${r[1]}`;
  return key; // "2026", "FY26"
}

const sumInto = (
  src: Record<string, number>,
  toKey: (month: string) => string,
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [m, v] of Object.entries(src)) {
    const k = toKey(m);
    out[k] = (out[k] ?? 0) + v;
  }
  return out;
};

export interface CashflowPeriodView extends CashflowReport {
  /** Period keys that cover fewer months than a full period because the
   *  report window cuts them off. */
  partial: Set<string>;
}

/** Re-key every month-keyed map in the report by period. Amounts and counts
 *  sum; each period's closing balance is its last month's. For "week" the
 *  data must already be week-bucketed (API `bucket=week`); pass the report
 *  window so weeks it cuts short are flagged partial. */
export function rollupCashflow(
  data: CashflowReport,
  period: CashflowPeriod,
  window?: { from: string; to: string },
): CashflowPeriodView {
  if (period === "month") return { ...data, partial: new Set() };
  if (period === "week") {
    const partial = new Set(
      window
        ? data.months.filter((k) => {
            if (!k.startsWith("W")) return false;
            const full = periodRange(k);
            const clipped = periodRange(k, window);
            return full.from !== clipped.from || full.to !== clipped.to;
          })
        : [],
    );
    return { ...data, partial };
  }
  const toKey = (m: string) => periodKey(m, period);
  const months: string[] = [];
  const monthsPerKey = new Map<string, number>();
  for (const m of data.months) {
    const k = toKey(m);
    if (!monthsPerKey.has(k)) months.push(k);
    monthsPerKey.set(k, (monthsPerKey.get(k) ?? 0) + 1);
  }
  const partial = new Set(months.filter((k) => (monthsPerKey.get(k) ?? 0) < keyStart(k).months));
  const cat = (c: CashflowCategory): CashflowCategory => ({
    ...c,
    byMonth: sumInto(c.byMonth, toKey),
    countByMonth: sumInto(c.countByMonth, toKey),
    budgetByMonth: sumInto(c.budgetByMonth, toKey),
    scheduledByMonth: sumInto(c.scheduledByMonth, toKey),
  });
  const closingBalance: Record<string, number> = {};
  for (const m of data.months) {
    if (m in data.closingBalance) closingBalance[toKey(m)] = data.closingBalance[m];
  }
  return {
    ...data,
    months,
    income: data.income.map(cat),
    expenses: data.expenses.map(cat),
    joint: data.joint?.map((j) => ({
      ...j,
      byMonth: sumInto(j.byMonth, toKey),
      shareByMonth: sumInto(j.shareByMonth, toKey),
      countByMonth: sumInto(j.countByMonth, toKey),
      categories: (j.categories ?? []).map((c) => ({
        ...c,
        byMonth: sumInto(c.byMonth, toKey),
        shareByMonth: sumInto(c.shareByMonth, toKey),
        countByMonth: sumInto(c.countByMonth, toKey),
      })),
    })),
    totals: {
      income: sumInto(data.totals.income, toKey),
      expenses: sumInto(data.totals.expenses, toKey),
      net: sumInto(data.totals.net, toKey),
    },
    closingBalance,
    partial,
  };
}
