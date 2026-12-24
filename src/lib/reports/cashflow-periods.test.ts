import { describe, expect, it } from "vitest";
import type { CashflowReport } from "@/app/api/reports/cashflow/route";
import { periodKey, periodLabel, periodRange, rollupCashflow, weekKey, weekKeys } from "./cashflow-periods";

describe("weeks", () => {
  it("keys a date by the Monday on or before it", () => {
    expect(weekKey("2026-12-24")).toBe("W2026-12-21"); // Thu
    expect(weekKey("2026-12-21")).toBe("W2026-12-21"); // Mon
    expect(weekKey("2026-12-27")).toBe("W2026-12-21"); // Sun
    expect(weekKey("2026-01-01")).toBe("W2025-12-29"); // crosses the year
  });

  it("lists every overlapping week, and ranges / labels / partials resolve from the key", () => {
    expect(weekKeys("2025-07-01", "2025-07-14")).toEqual(["W2025-06-30", "W2025-07-07", "W2025-07-14"]);
    expect(periodRange("W2025-06-30")).toEqual({ from: "2025-06-30", to: "2025-07-06", label: "30 Jun" });
    expect(periodRange("W2025-06-30", { from: "2025-07-01", to: "2025-07-14" }).from).toBe("2025-07-01");
    expect(periodLabel("W2026-12-21")).toBe("21 Dec");
    const data = { ...report(), months: ["W2025-06-30", "W2025-07-07", "W2025-07-14"] };
    const v = rollupCashflow(data, "week", { from: "2025-07-01", to: "2025-07-14" });
    expect([...v.partial]).toEqual(["W2025-06-30", "W2025-07-14"]);
    expect(v.months).toEqual(data.months);
  });
});

describe("periodKey", () => {
  it.each([
    ["2026-01", "quarter", "2026-Q1"],
    ["2026-12", "quarter", "2026-Q4"],
    ["2026-06", "year", "2026"],
    ["2025-07", "fyQuarter", "FY26-Q1"],
    ["2025-12", "fyQuarter", "FY26-Q2"],
    ["2026-01", "fyQuarter", "FY26-Q3"],
    ["2026-06", "fyQuarter", "FY26-Q4"],
    ["2025-07", "fy", "FY26"],
    ["2026-06", "fy", "FY26"],
    ["2026-07", "fy", "FY27"],
  ] as const)("%s as %s → %s", (month, period, key) => {
    expect(periodKey(month, period)).toBe(key);
  });
});

describe("periodRange / periodLabel", () => {
  it("resolves full calendar and FY ranges from the key alone", () => {
    expect(periodRange("2026-Q1")).toEqual({ from: "2026-01-01", to: "2026-03-31", label: "Q1 '26" });
    expect(periodRange("2024-02")).toMatchObject({ from: "2024-02-01", to: "2024-02-29" });
    expect(periodRange("FY26-Q2")).toEqual({ from: "2025-10-01", to: "2025-12-31", label: "Q2 FY26" });
    expect(periodRange("FY26-Q3")).toMatchObject({ from: "2026-01-01", to: "2026-03-31" });
    expect(periodRange("FY26")).toEqual({ from: "2025-07-01", to: "2026-06-30", label: "FY26" });
    expect(periodLabel("2026-05")).toBe("May '26");
  });

  it("clips a partial period to the report window", () => {
    expect(periodRange("2026-Q1", { from: "2026-02-01", to: "2026-12-31" })).toMatchObject({
      from: "2026-02-01",
      to: "2026-03-31",
    });
  });
});

function report(): CashflowReport {
  const months = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07"];
  const byMonth = Object.fromEntries(months.map((m, i) => [m, (i + 1) * 100]));
  const cat = {
    id: "c", name: "Food", parentId: null, parentName: null, grandparentId: null, grandparentName: null,
    type: "expense" as const, byMonth, countByMonth: Object.fromEntries(months.map((m) => [m, 2])),
    total: 2100, totalCount: 12, budgetTotal: 0, scheduledTotal: 0,
    budgetByMonth: { "2026-02": 50, "2026-03": 50 }, scheduledByMonth: {},
  };
  return {
    months,
    income: [],
    expenses: [cat],
    totals: { income: {}, expenses: byMonth, net: Object.fromEntries(months.map((m, i) => [m, -(i + 1) * 100])) },
    closingBalance: Object.fromEntries(months.map((m, i) => [m, 1000 - (i + 1) * 100])),
    openingBalance: 1000,
  };
}

describe("rollupCashflow", () => {
  it("is the identity for monthly columns", () => {
    const r = rollupCashflow(report(), "month");
    expect(r.months).toEqual(report().months);
    expect(r.partial.size).toBe(0);
  });

  it("sums amounts, counts and plan by calendar quarter and flags partial quarters", () => {
    const r = rollupCashflow(report(), "quarter");
    expect(r.months).toEqual(["2026-Q1", "2026-Q2", "2026-Q3"]);
    const food = r.expenses[0];
    expect(food.byMonth).toEqual({ "2026-Q1": 300, "2026-Q2": 1200, "2026-Q3": 600 });
    expect(food.countByMonth).toEqual({ "2026-Q1": 4, "2026-Q2": 6, "2026-Q3": 2 });
    expect(food.budgetByMonth).toEqual({ "2026-Q1": 100 });
    expect(food.total).toBe(2100);
    expect([...r.partial]).toEqual(["2026-Q1", "2026-Q3"]);
  });

  it("uses the last month's closing balance for each period", () => {
    const r = rollupCashflow(report(), "quarter");
    expect(r.closingBalance).toEqual({ "2026-Q1": 800, "2026-Q2": 500, "2026-Q3": 400 });
    expect(r.totals.net).toEqual({ "2026-Q1": -300, "2026-Q2": -1200, "2026-Q3": -600 });
  });

  it("rolls joint-group totals and shares up by period too", () => {
    const base = report();
    base.joint = [
      {
        id: "g", name: "Share house", splits: [4], total: -900, share: -225, count: 2,
        byMonth: { "2026-02": -450, "2026-05": -450 },
        shareByMonth: { "2026-02": -112.5, "2026-05": -112.5 },
        countByMonth: { "2026-02": 1, "2026-05": 1 },
        categories: [
          {
            id: "gas", name: "Gas", path: "Household › Gas", total: -900, count: 2,
            byMonth: { "2026-02": -450, "2026-05": -450 },
            shareByMonth: { "2026-02": -112.5, "2026-05": -112.5 },
            countByMonth: { "2026-02": 1, "2026-05": 1 },
          },
        ],
      },
    ];
    const r = rollupCashflow(base, "quarter");
    expect(r.joint?.[0].byMonth).toEqual({ "2026-Q1": -450, "2026-Q2": -450 });
    expect(r.joint?.[0].shareByMonth).toEqual({ "2026-Q1": -112.5, "2026-Q2": -112.5 });
    expect(rollupCashflow(base, "year").joint?.[0].byMonth).toEqual({ "2026": -900 });
    expect(r.joint?.[0].categories[0].byMonth).toEqual({ "2026-Q1": -450, "2026-Q2": -450 });
  });

  it("splits at 30 June for financial years", () => {
    const r = rollupCashflow(report(), "fy");
    expect(r.months).toEqual(["FY26", "FY27"]);
    expect(r.expenses[0].byMonth).toEqual({ FY26: 1500, FY27: 600 });
    expect(r.closingBalance).toEqual({ FY26: 500, FY27: 400 });
  });
});
