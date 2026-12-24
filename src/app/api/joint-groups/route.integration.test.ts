import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestDb, installTestDb, type TestDb } from "@/__tests__/golden/_helpers/test-db";
import { testAuth } from "@/__tests__/golden/_helpers/auth-mock";

vi.mock("@/lib/auth", () => ({ auth: testAuth }));

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
const json = (method: string, body: unknown) =>
  new Request("http://t/x", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const ACCT = randomUUID();
const GAS = randomUUID();
const WATER = randomUUID();
const RENT_IN = randomUUID();

describe("joint groups: marking transactions and the cashflow joint rows", () => {
  let db: TestDb;
  let groups: { GET: Handler; POST: Handler };
  let group: { PATCH: Handler; DELETE: Handler };
  let txn: { PATCH: Handler };
  let bulk: { PATCH: Handler };
  let cashflow: { GET: Handler };
  let groupId = "";

  beforeAll(async () => {
    db = createTestDb();
    installTestDb(db);
    db.client.prepare("INSERT INTO accounts (id, name, type, created_at, updated_at) VALUES (?, 'Cheque', 'checking', 0, 0)").run(ACCT);
    const ins = db.client.prepare(
      "INSERT INTO transactions (id, account_id, date, amount, payee, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0)",
    );
    ins.run(GAS, ACCT, "2026-03-05", "-450", "Gas bill");
    ins.run(WATER, ACCT, "2026-04-02", "-100", "Water");
    ins.run(RENT_IN, ACCT, "2026-04-10", "800", "Sublet rent");
    groups = (await import("./route")) as unknown as typeof groups;
    group = (await import("./[id]/route")) as unknown as typeof group;
    txn = (await import("../transactions/[id]/route")) as unknown as typeof txn;
    bulk = (await import("../transactions/bulk/route")) as unknown as typeof bulk;
    cashflow = (await import("../reports/cashflow/route")) as unknown as typeof cashflow;
  });
  afterAll(() => db.close());

  it("creates a group and rejects a duplicate name", async () => {
    const res = await groups.POST(json("POST", { name: "Share house", defaultSplit: 4 }));
    expect(res.status).toBe(201);
    groupId = ((await res.json()) as { id: string }).id;
    const dup = await groups.POST(json("POST", { name: "Share house", defaultSplit: 3 }));
    expect(dup.status).toBe(409);
  });

  it("marks one transaction joint using the group's default split", async () => {
    const res = await txn.PATCH(json("PATCH", { joint: { groupId } }), ctx(GAS));
    expect(res.status).toBe(200);
    const row = (await res.json()) as { jointGroupId: string; jointSplit: number };
    expect(row).toMatchObject({ jointGroupId: groupId, jointSplit: 4 });
  });

  it("bulk-marks with an explicit split and leaves categories alone", async () => {
    const res = await bulk.PATCH(json("PATCH", { ids: [WATER, RENT_IN], joint: { groupId, split: 2 } }));
    expect(res.status).toBe(200);
    const r = db.client.prepare("SELECT joint_split AS s, category_id AS c FROM transactions WHERE id = ?").get(WATER) as {
      s: number;
      c: string | null;
    };
    expect(r).toEqual({ s: 2, c: null });
  });

  it("rejects an unknown group and an empty bulk update", async () => {
    expect((await txn.PATCH(json("PATCH", { joint: { groupId: randomUUID() } }), ctx(GAS))).status).toBe(400);
    expect((await bulk.PATCH(json("PATCH", { ids: [GAS] }))).status).toBe(400);
  });

  it("reports the full amount, your share and the count per month", async () => {
    const res = await cashflow.GET(new Request("http://t/api/reports/cashflow?from=2026-01-01&to=2026-12-31"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      joint: Array<{ name: string; byMonth: Record<string, number>; shareByMonth: Record<string, number>; total: number; share: number; count: number }>;
    };
    expect(body.joint).toHaveLength(1);
    const j = body.joint[0];
    expect(j.name).toBe("Share house");
    expect(j.byMonth).toEqual({ "2026-03": -450, "2026-04": 700 });
    // $450 ÷ 4 = $112.50; April: −100 ÷ 2 + 800 ÷ 2 = 350
    expect(j.shareByMonth).toEqual({ "2026-03": -112.5, "2026-04": 350 });
    expect(j).toMatchObject({ total: 250, share: 237.5, count: 3 });
    // Title count and where the costs come from (all uncategorised here).
    expect((j as unknown as { splits: number[] }).splits).toEqual([2, 4]);
    const jc = (j as unknown as { categories: Array<{ name: string; total: number; count: number }> }).categories;
    expect(jc).toEqual([expect.objectContaining({ name: "Uncategorised", total: 250, count: 3 })]);
  });

  it("clearing joint removes the split too", async () => {
    await txn.PATCH(json("PATCH", { joint: null }), ctx(RENT_IN));
    const r = db.client.prepare("SELECT joint_group_id AS g, joint_split AS s FROM transactions WHERE id = ?").get(RENT_IN);
    expect(r).toEqual({ g: null, s: null });
  });

  it("category defaults are inherited by past transactions; own setting and opt-out override", async () => {
    const cat = await import("../categories/[id]/route");
    const PARENT = randomUUID();
    const CHILD = randomUUID();
    const ins = db.client.prepare(
      "INSERT INTO categories (id, name, type, color, parent_id, created_at) VALUES (?, ?, 'expense', '#000', ?, 0)",
    );
    ins.run(PARENT, "Household", null);
    ins.run(CHILD, "Electricity", PARENT);
    const POWER = randomUUID();
    const POWER_MINE = randomUUID();
    const tx = db.client.prepare(
      "INSERT INTO transactions (id, account_id, date, amount, payee, category_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0)",
    );
    tx.run(POWER, ACCT, "2026-06-01", "-300", "Power", CHILD);
    tx.run(POWER_MINE, ACCT, "2026-06-02", "-40", "Power (mine)", CHILD);

    // Default set on the PARENT, after the transactions already exist.
    const res = await (cat as unknown as { PATCH: Handler }).PATCH(json("PATCH", { jointGroupId: groupId, jointSplit: 3 }), ctx(PARENT));
    expect(res.status).toBe(200);
    await txn.PATCH(json("PATCH", { joint: "none" }), ctx(POWER_MINE));

    const txList = (await import("../transactions/route")) as unknown as { GET: Handler };
    const list = await txList.GET(new Request("http://t/api/transactions?from=2026-06-01&to=2026-06-30"));
    const rows = (await list.json()) as Array<{ id: string; jointGroupName: string | null; jointSplit: number | null; jointSource: string | null; jointOptOut: boolean; jointInherited: { split: number } | null }>;
    const power = rows.find((r) => r.id === POWER)!;
    expect(power).toMatchObject({ jointGroupName: "Share house", jointSplit: 3, jointSource: "category" });
    const mine = rows.find((r) => r.id === POWER_MINE)!;
    expect(mine).toMatchObject({ jointGroupName: null, jointSource: null, jointOptOut: true, jointInherited: { split: 3 } });

    const rep = (await (await cashflow.GET(new Request("http://t/api/reports/cashflow?from=2026-06-01&to=2026-06-30"))).json()) as {
      joint: Array<{ byMonth: Record<string, number>; shareByMonth: Record<string, number> }>;
    };
    expect(rep.joint[0].byMonth).toEqual({ "2026-06": -300 });
    expect(rep.joint[0].shareByMonth).toEqual({ "2026-06": -100 });
    const repCats = (rep.joint[0] as unknown as { splits: number[]; categories: Array<{ path: string; total: number }> });
    expect(repCats.splits).toEqual([3]);
    expect(repCats.categories).toEqual([expect.objectContaining({ path: "Household › Electricity", total: -300 })]);

    const counts = (await (await groups.GET(new Request("http://t/api/joint-groups"))).json()) as Array<{ transactionCount: number; categoryCount: number }>;
    // GAS + WATER still carry their own group; one category default.
    expect(counts[0]).toMatchObject({ transactionCount: 2, categoryCount: 1 });

    // Back to inheriting: clearing the opt-out puts it in the group.
    await txn.PATCH(json("PATCH", { joint: null }), ctx(POWER_MINE));
    const rep2 = (await (await cashflow.GET(new Request("http://t/api/reports/cashflow?from=2026-06-01&to=2026-06-30"))).json()) as {
      joint: Array<{ byMonth: Record<string, number> }>;
    };
    expect(rep2.joint[0].byMonth).toEqual({ "2026-06": -340 });
  });

  it("deleting a group un-marks its transactions", async () => {
    const res = await group.DELETE(new Request("http://t/x", { method: "DELETE" }), ctx(groupId));
    expect(res.status).toBe(200);
    const n = db.client.prepare("SELECT COUNT(*) AS n FROM transactions WHERE joint_group_id IS NOT NULL OR joint_split IS NOT NULL").get() as { n: number };
    expect(n.n).toBe(0);
    const c = db.client.prepare("SELECT COUNT(*) AS n FROM categories WHERE joint_group_id IS NOT NULL").get() as { n: number };
    expect(c.n).toBe(0);
  });
});
