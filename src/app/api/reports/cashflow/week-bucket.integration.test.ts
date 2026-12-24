import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestDb, installTestDb, type TestDb } from "@/__tests__/golden/_helpers/test-db";
import { testAuth } from "@/__tests__/golden/_helpers/auth-mock";

vi.mock("@/lib/auth", () => ({ auth: testAuth }));

describe("cashflow API: bucket=week", () => {
  let db: TestDb;
  let GET: (req: Request) => Promise<Response>;
  const ACCT = randomUUID();
  const CAT = randomUUID();

  beforeAll(async () => {
    db = createTestDb();
    installTestDb(db);
    db.client.prepare("INSERT INTO accounts (id, name, type, starting_balance, created_at, updated_at) VALUES (?, 'Cheque', 'checking', '1000', 0, 0)").run(ACCT);
    db.client.prepare("INSERT INTO categories (id, name, type, color, created_at) VALUES (?, 'Food', 'expense', '#000', 0)").run(CAT);
    const ins = db.client.prepare(
      "INSERT INTO transactions (id, account_id, date, amount, payee, category_id, created_at, updated_at) VALUES (?, ?, ?, ?, 'x', ?, 0, 0)",
    );
    ins.run(randomUUID(), ACCT, "2026-12-21", "-10", CAT); // Mon
    ins.run(randomUUID(), ACCT, "2026-12-27", "-20", CAT); // Sun, same week
    ins.run(randomUUID(), ACCT, "2026-12-28", "-40", CAT); // next Mon
    ({ GET } = (await import("./route")) as unknown as { GET: typeof GET });
  });
  afterAll(() => db.close());

  it("buckets amounts, totals and closing balances by Monday-start week", async () => {
    const res = await GET(new Request("http://t/api/reports/cashflow?from=2026-12-21&to=2027-01-03&bucket=week"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      months: string[];
      expenses: Array<{ name: string; byMonth: Record<string, number> }>;
      closingBalance: Record<string, number>;
    };
    expect(body.months).toEqual(["W2026-12-21", "W2026-12-28"]);
    const food = body.expenses.find((c) => c.name === "Food")!;
    expect(food.byMonth).toEqual({ "W2026-12-21": -30, "W2026-12-28": -40 });
    expect(body.closingBalance).toEqual({ "W2026-12-21": 970, "W2026-12-28": 930 });
  });

  it("stays monthly without the parameter", async () => {
    const body = (await (await GET(new Request("http://t/api/reports/cashflow?from=2026-12-01&to=2027-01-31"))).json()) as { months: string[] };
    expect(body.months).toEqual(["2026-12", "2027-01"]);
  });
});
