import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { captureErrors, signInAsAdmin } from "./_helpers";

/** Cashflow report column granularity (0.367, Week + dropdown 0.372): Week /
 *  Month / Quarter / Year / FY quarter / FY. Quarters and years roll up the
 *  monthly response; weeks are bucketed by the API. FY ends 30 June, and
 *  periods clipped by the date window are marked with "*". */
test("cashflow report rolls months up into quarters and financial years", async ({ page }) => {
  const { pageErrors } = captureErrors(page);
  await signInAsAdmin(page);
  const run = randomBytes(3).toString("hex");
  const acct = (await (
    await page.request.post("/api/accounts", {
      data: { name: `Periods ${run}`, type: "checking", color: "#6366f1", startingBalance: "10000" },
    })
  ).json()) as { id: string };
  const cat = (await (
    await page.request.post("/api/categories", { data: { name: `Period spend ${run}`, type: "expense", color: "#888888" } })
  ).json()) as { id: string };
  for (const [date, amt] of [
    ["2025-05-10", 100],
    ["2025-06-10", 200],
    ["2025-07-10", 300],
    ["2026-08-10", 800],
  ] as const) {
    await page.request.post("/api/transactions", {
      data: { accountId: acct.id, date, amount: String(-amt), payee: "Periods", categoryId: cat.id },
    });
  }
  await page.request.patch("/api/display-prefs", {
    data: { cashflowPeriod: "month", reportsPeriodByTab: { cashflow: { from: "2025-05-01", to: "2026-12-31" } } },
  });
  await page.goto(`/reports?accountIds=${acct.id}`);
  const row = page.locator("tbody tr", { hasText: `Period spend ${run}` }).first();
  await expect(row).toBeVisible();

  const header = page.locator("thead tr").first();
  const columns = page.getByLabel("Report columns");
  await columns.selectOption("quarter");
  // Q2 '25 = May + Jun, partial because the window starts in May.
  await expect(header).toContainText("Q2 '25*");
  await expect(row).toContainText("300");

  await columns.selectOption("fy");
  // FY26 = Jul 2025 – Jun 2026 → only the July 300; FY25 partial = May + Jun.
  await expect(header).toContainText("FY25*");
  await expect(header).toContainText("FY26");
  await expect(header).toContainText("Avg/yr");

  const saved = (await (await page.request.get("/api/display-prefs")).json()) as { cashflowPeriod: string };
  expect(saved.cashflowPeriod).toBe("fy");

  // Weekly columns (0.372) are bucketed by the API: Mon–Sun weeks.
  await page.request.patch("/api/display-prefs", {
    data: { reportsPeriodByTab: { cashflow: { from: "2025-07-01", to: "2025-07-31" } } },
  });
  await page.reload();
  await page.getByLabel("Report columns").selectOption("week");
  // 2025-07-10 is a Thursday → week of Mon 7 Jul. 1 Jul is a Tuesday, so the
  // first week (30 Jun) is partial.
  await expect(header).toContainText("30 Jun*");
  await expect(header).toContainText("7 Jul");
  await expect(header).toContainText("Avg/wk");
  await expect(row).toContainText("300");
  await page.request.patch("/api/display-prefs", { data: { cashflowPeriod: "month" } });
  expect(pageErrors.map((e) => e.message)).toEqual([]);
});
