import { NextResponse } from "next/server";
import { weekKey, weekKeys } from "@/lib/reports/cashflow-periods";
import { loadJointContext } from "@/lib/joint/resolve";
import { effectiveJoint } from "@/lib/joint/effective";
import { db } from "@/db";
import { scheduledTransactions, scheduledForecasts, categories } from "@/db/schema";
import { sql, and, eq, ne, isNotNull, gte, lte, inArray, or, isNull } from "drizzle-orm";
import { format, startOfMonth, endOfMonth, subMonths, addMonths, parseISO } from "date-fns";
import { expandRecurrence, buildForecastLookup } from "@/lib/recurrence";
import { accountIdSql, parseAccountIds } from "@/lib/api/account-ids";
import { withAuth } from "@/lib/api/route-guards";

export interface CashflowCategory {
  id: string;
  name: string;
  parentId: string | null;
  parentName: string | null;
  grandparentId: string | null;
  grandparentName: string | null;
  type: "income" | "expense";
  byMonth: Record<string, number>; // "YYYY-MM" → amount
  countByMonth: Record<string, number>; // "YYYY-MM" → transaction count
  total: number;
  totalCount: number;
  budgetTotal: number;    // window-sum: Σ budgetByMonth (the Plan column for budgets)
  scheduledTotal: number; // window-sum: Σ scheduledByMonth (the Plan column for schedules)
  budgetByMonth: Record<string, number>;    // per-month allocation (uniform within window for budgets)
  scheduledByMonth: Record<string, number>; // sum of expanded scheduled occurrences per month
}

/** One joint group's activity in the window. Amounts are signed like the
 *  bank (expenses negative). `shareByMonth` is the operator's share
 *  (Σ amount ÷ joint_split); the others owe `byMonth − shareByMonth`. */
export interface CashflowJointCategory {
  /** null = uncategorised. */
  id: string | null;
  /** Leaf name, and the full path ("Household › Utilities › Gas"). */
  name: string;
  path: string;
  byMonth: Record<string, number>;
  shareByMonth: Record<string, number>;
  countByMonth: Record<string, number>;
  total: number;
  count: number;
}

export interface CashflowJoint {
  id: string;
  name: string;
  /** Distinct split counts used in the window, ascending (usually one). */
  splits: number[];
  byMonth: Record<string, number>;
  shareByMonth: Record<string, number>;
  countByMonth: Record<string, number>;
  total: number;
  share: number;
  count: number;
  /** Where the group's amounts come from, largest absolute total first. */
  categories: CashflowJointCategory[];
}

export interface CashflowReport {
  months: string[]; // ["2026-01", "2026-02", ...]
  /** Joint groups with activity in the window (0.369). */
  joint?: CashflowJoint[];
  income: CashflowCategory[];
  expenses: CashflowCategory[];
  totals: {
    income: Record<string, number>;
    expenses: Record<string, number>;
    net: Record<string, number>;
  };
  closingBalance: Record<string, number>;
  openingBalance: number;
}

function generateMonths(from: string, to: string): string[] {
  const months: string[] = [];
  let cur = startOfMonth(parseISO(from));
  const end = startOfMonth(parseISO(to));
  while (cur <= end) {
    months.push(format(cur, "yyyy-MM"));
    cur = addMonths(cur, 1);
  }
  return months;
}

export const GET = withAuth(async (request) => {
  const { searchParams } = new URL(request.url);
  const now = new Date();
  const from = searchParams.get("from") ?? format(startOfMonth(subMonths(now, 5)), "yyyy-MM-dd");
  const to = searchParams.get("to") ?? format(endOfMonth(now), "yyyy-MM-dd");

  // Issue #51: validate after defaulting. Caller-supplied junk like
  // `?from=banana&to=zzzz` would otherwise silently pass through to
  // `gte(...)` as lexicographic comparison (matches everything) and
  // `parseISO("banana")` → `Invalid Date` makes generateMonths()
  // emit an empty array. Defaults are ISO-shaped by construction
  // so they validate cleanly.
  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  if (!ISO_RE.test(from) || !ISO_RE.test(to)) {
    return NextResponse.json(
      { error: "from / to must be YYYY-MM-DD" },
      { status: 400 },
    );
  }
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs) || toMs < fromMs) {
    return NextResponse.json(
      { error: "from must be <= to" },
      { status: 400 },
    );
  }
  const MAX_RANGE_DAYS = 365 * 12;
  if ((toMs - fromMs) / 86_400_000 > MAX_RANGE_DAYS) {
    return NextResponse.json(
      { error: `range too large (max ${MAX_RANGE_DAYS} days)` },
      { status: 400 },
    );
  }

  const hideTransfers = searchParams.get("hideTransfers") === "true";

  const accountIds = parseAccountIds(searchParams);
  const { idList, accountFilter, accountFilterT } = accountIdSql(accountIds);

  // Column buckets: calendar months (default; the client rolls those up
  // into quarters / years) or Monday-start weeks keyed "W<yyyy-mm-dd>".
  const bucket = searchParams.get("bucket") === "week" ? "week" : "month";
  const months = bucket === "week" ? weekKeys(from, to) : generateMonths(from, to);
  const bucketSql = (col: string) =>
    bucket === "week"
      ? sql.raw(`('W' || date(${col}, 'weekday 0', '-6 days'))`)
      : sql.raw(`substr(${col}, 1, 7)`);
  const bucketT = bucketSql("t.date");
  const bucketD = bucketSql("date");
  const bucketOf = (date: string) => (bucket === "week" ? weekKey(date) : date.slice(0, 7));

  // SQLite stores `date` as TEXT in YYYY-MM-DD form, so substr(date, 1, 7)
  // (or, for bucket=week, 'W' || the Monday on or before the date)
  // gives the YYYY-MM bucket without needing pg's `to_char(date::date,...)`.
  // SUM/COUNT return numeric values directly under better-sqlite3 — no
  // ::float / ::int coercion needed.
  // Category × month breakdown (categorised transactions)
  const catRows = await db.all(sql`
    SELECT
      c.id                                AS category_id,
      c.name                              AS category_name,
      c.type                              AS category_type,
      p.id                                AS parent_id,
      p.name                              AS parent_name,
      gp.id                               AS grandparent_id,
      gp.name                             AS grandparent_name,
      ${bucketT}                AS month,
      CAST(SUM(t.amount) AS REAL)         AS total,
      COUNT(t.id)                         AS count
    FROM transactions t
    JOIN categories c ON c.id = t.category_id
    LEFT JOIN categories p ON p.id = c.parent_id
    LEFT JOIN categories gp ON gp.id = p.parent_id
    WHERE t.date >= ${from} AND t.date <= ${to}
      ${hideTransfers ? sql`AND c.transfer_kind != 'internal'` : sql``}
      ${accountFilterT}
    GROUP BY c.id, c.name, c.type, p.id, p.name, gp.id, gp.name, ${bucketT}
    ORDER BY c.type DESC, c.name, month
  `);

  // Uncategorised income (positive amounts, no category)
  const uncatIncome = await db.all(sql`
    SELECT
      ${bucketD}            AS month,
      CAST(SUM(amount) AS REAL)     AS total,
      COUNT(id)                     AS count
    FROM transactions
    WHERE category_id IS NULL AND CAST(amount AS REAL) > 0
      AND date >= ${from} AND date <= ${to}
      ${hideTransfers ? sql`AND transfer_pair_id IS NULL` : sql``}
      ${accountFilter}
    GROUP BY ${bucketD}
  `);

  // Uncategorised expenses (negative amounts, no category)
  const uncatExpenses = await db.all(sql`
    SELECT
      ${bucketD}            AS month,
      CAST(SUM(amount) AS REAL)     AS total,
      COUNT(id)                     AS count
    FROM transactions
    WHERE category_id IS NULL AND CAST(amount AS REAL) < 0
      AND date >= ${from} AND date <= ${to}
      ${hideTransfers ? sql`AND transfer_pair_id IS NULL` : sql``}
      ${accountFilter}
    GROUP BY ${bucketD}
  `);

  // Joint groups × month. Same window, account and transfer filters as the
  // category breakdown above so the joint rows reconcile with it: hidden
  // transfers drop internal-transfer categories and paired uncategorised
  // rows. Main totals are unaffected — joint is an overlay.
  //
  // Effective group per transaction = its own group, else the nearest
  // category default (see src/lib/joint/effective.ts). SQL buckets the raw
  // amounts by (own group, own split, opt-out, category, month); each
  // bucket resolves to one group + split in JS, so share = Σ ÷ split.
  const jointCtx = await loadJointContext();
  const jointRows =
    jointCtx.groups.size === 0
      ? []
      : ((await db.all(sql`
    SELECT
      t.joint_group_id                AS joint_group_id,
      t.joint_split                   AS joint_split,
      t.joint_opt_out                 AS joint_opt_out,
      t.category_id                   AS category_id,
      ${bucketT}            AS month,
      CAST(SUM(t.amount) AS REAL)     AS total,
      COUNT(t.id)                     AS count
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.date >= ${from} AND t.date <= ${to}
      AND (t.joint_opt_out IS NULL OR t.joint_opt_out = 0)
      AND (t.joint_group_id IS NOT NULL OR t.category_id IS NOT NULL)
      ${
        hideTransfers
          ? sql`AND ((c.id IS NULL AND t.transfer_pair_id IS NULL) OR (c.id IS NOT NULL AND c.transfer_kind != 'internal'))`
          : sql``
      }
      ${accountFilterT}
    GROUP BY t.joint_group_id, t.joint_split, t.joint_opt_out, t.category_id, ${bucketT}
  `)) as Array<{
          joint_group_id: string | null;
          joint_split: number | null;
          joint_opt_out: number | null;
          category_id: string | null;
          month: string;
          total: number;
          count: number;
        }>);
  // Category names / paths for the per-group breakdown.
  const catNameRows =
    jointRows.length === 0
      ? []
      : ((await db.all(sql`SELECT id, name, parent_id FROM categories`)) as Array<{
          id: string;
          name: string;
          parent_id: string | null;
        }>);
  const catById = new Map(catNameRows.map((c) => [c.id, c]));
  const catPath = (id: string): string => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let cur = catById.get(id);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      parts.unshift(cur.name);
      cur = cur.parent_id ? catById.get(cur.parent_id) : undefined;
    }
    return parts.join(" › ");
  };
  const jointById = new Map<string, CashflowJoint>();
  const jointCats = new Map<string, Map<string, CashflowJointCategory>>();
  const jointSplits = new Map<string, Set<number>>();
  for (const r of jointRows) {
    const eff = effectiveJoint(
      { jointGroupId: r.joint_group_id, jointSplit: r.joint_split, jointOptOut: !!r.joint_opt_out, categoryId: r.category_id },
      jointCtx.defaults,
      jointCtx.groups,
    );
    if (!eff.groupId || !eff.split) continue;
    let j = jointById.get(eff.groupId);
    if (!j) {
      j = { id: eff.groupId, name: eff.groupName ?? "", splits: [], byMonth: {}, shareByMonth: {}, countByMonth: {}, total: 0, share: 0, count: 0, categories: [] };
      jointById.set(eff.groupId, j);
      jointCats.set(eff.groupId, new Map());
      jointSplits.set(eff.groupId, new Set());
    }
    jointSplits.get(eff.groupId)!.add(eff.split);
    const share = r.total / eff.split;
    const catKey = r.category_id ?? "";
    const cats = jointCats.get(eff.groupId)!;
    let jc = cats.get(catKey);
    if (!jc) {
      const known = r.category_id ? catById.get(r.category_id) : undefined;
      jc = {
        id: r.category_id,
        name: known?.name ?? "Uncategorised",
        path: r.category_id && known ? catPath(r.category_id) : "Uncategorised",
        byMonth: {},
        shareByMonth: {},
        countByMonth: {},
        total: 0,
        count: 0,
      };
      cats.set(catKey, jc);
    }
    jc.byMonth[r.month] = (jc.byMonth[r.month] ?? 0) + r.total;
    jc.shareByMonth[r.month] = (jc.shareByMonth[r.month] ?? 0) + share;
    jc.countByMonth[r.month] = (jc.countByMonth[r.month] ?? 0) + r.count;
    jc.total += r.total;
    jc.count += r.count;
    j.byMonth[r.month] = (j.byMonth[r.month] ?? 0) + r.total;
    j.shareByMonth[r.month] = (j.shareByMonth[r.month] ?? 0) + share;
    j.countByMonth[r.month] = (j.countByMonth[r.month] ?? 0) + r.count;
    j.total += r.total;
    j.share += share;
    j.count += r.count;
  }
  const round2 = (n: number) => Math.round(n * 100) / 100;
  for (const j of jointById.values()) {
    for (const m of Object.keys(j.byMonth)) {
      j.byMonth[m] = round2(j.byMonth[m]);
      j.shareByMonth[m] = round2(j.shareByMonth[m]);
    }
    j.total = round2(j.total);
    j.share = round2(j.share);
    j.splits = [...jointSplits.get(j.id)!].sort((a, b) => a - b);
    j.categories = [...jointCats.get(j.id)!.values()]
      .map((c) => {
        for (const m of Object.keys(c.byMonth)) {
          c.byMonth[m] = round2(c.byMonth[m]);
          c.shareByMonth[m] = round2(c.shareByMonth[m]);
        }
        c.total = round2(c.total);
        return c;
      })
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.path.localeCompare(b.path));
  }
  const joint = [...jointById.values()].sort((x, y) => x.name.localeCompare(y.name));

  // Opening balance = SUM(accounts.starting_balance) + SUM(transactions.amount before `from`),
  // matching the formula computeCashflow uses for the calendar. The
  // earlier version only summed transactions and missed every
  // account's starting_balance — for any account with a non-zero
  // starting figure (typical), the opening balance (and every
  // monthly closing balance derived from it) was off by exactly the
  // starting amount.
  //
  // NOTE: hideTransfers is deliberately NOT applied to the balance
  // walk below. From a single-account perspective every transfer
  // (internal or payment) IS real cashflow — the outgoing leg
  // actually leaves the account. Excluding transfers would skew
  // selected-account closing balances by exactly the sum of that
  // account's transfer legs. Across all accounts both legs of an
  // internal transfer cancel, and a payment transfer's asset/
  // liability legs cancel too, so leaving the filter off is a
  // no-op in the multi-account case. The hideTransfers toggle still
  // affects the income/expense category breakdown above where it
  // belongs (transfer categories shouldn't appear as inflow or
  // outflow there).
  const accountStartingFilter =
    accountIds.length > 0
      ? sql`WHERE id IN (${idList})`
      : sql`WHERE is_archived = 0`;
  const [startingRow] = await db.all(sql`
    SELECT CAST(COALESCE(SUM(CAST(starting_balance AS REAL)), 0) AS REAL) AS total
    FROM accounts
    ${accountStartingFilter}
  `);
  const [openingRow] = await db.all(sql`
    SELECT CAST(COALESCE(SUM(amount), 0) AS REAL) AS balance
    FROM transactions WHERE date < ${from}
    ${accountFilter}
  `);
  const startingTotal = (startingRow as { total: number }).total ?? 0;
  const txnsBeforeFrom = (openingRow as { balance: number }).balance ?? 0;
  const openingBalance = startingTotal + txnsBeforeFrom;

  // Monthly net for closing balance calculation — same hideTransfers
  // exclusion: closing balance must reflect the actual money
  // movement, transfers included.
  const monthlyNets = await db.all(sql`
    SELECT
      ${bucketD}            AS month,
      CAST(SUM(amount) AS REAL)     AS net
    FROM transactions
    WHERE date >= ${from} AND date <= ${to}
    ${accountFilter}
    GROUP BY ${bucketD}
  `);

  // Budgets and non-budget schedules both live in scheduled_transactions —
  // only `kind` distinguishes them. The legacy `budgets` table is no longer
  // written to by any UI (budget-progress also reads from kind='budget'
  // schedules), so it's intentionally not consulted here.
  // expandRecurrence + the per-category aggregation only need the
  // following columns. Skip amountMin / lineageId / createdAt / updatedAt
  // since cashflow doesn't use them — keeps the per-schedule payload
  // tight when a user has hundreds of recurring rows.
  // Transfer-type schedules used to be excluded outright. With the new
  // `categories.transferKind` enum we instead let any schedule with a
  // categoryId through, then skip the ones whose category is `internal`
  // (asset-to-asset moves the user doesn't want polluting the rollup).
  // `external` transfers (mortgage/loan payments) project just like a
  // normal expense.
  const allActiveSchedules = await db
    .select({
      id: scheduledTransactions.id,
      kind: scheduledTransactions.kind,
      payee: scheduledTransactions.payee,
      description: scheduledTransactions.description,
      amount: scheduledTransactions.amount,
      type: scheduledTransactions.type,
      categoryId: scheduledTransactions.categoryId,
      accountId: scheduledTransactions.accountId,
      transferToAccountId: scheduledTransactions.transferToAccountId,
      frequency: scheduledTransactions.frequency,
      interval: scheduledTransactions.interval,
      startDate: scheduledTransactions.startDate,
      endDate: scheduledTransactions.endDate,
      dayOfMonth: scheduledTransactions.dayOfMonth,
      isActive: scheduledTransactions.isActive,
      categoryTransferKind: categories.transferKind,
    })
    .from(scheduledTransactions)
    .leftJoin(categories, eq(scheduledTransactions.categoryId, categories.id))
    .where(
      and(
        // Include active schedules AND superseded ones (the replace
        // flow flips isActive=false and sets endDate; user-pause
        // leaves endDate null, so the isNotNull endDate cue
        // distinguishes "this schedule's window has a known
        // termination" from "this schedule is paused indefinitely").
        // Past occurrences of the predecessor genuinely happened, so
        // historical projection should include them.
        or(
          eq(scheduledTransactions.isActive, true),
          isNotNull(scheduledTransactions.endDate),
        ),
        isNotNull(scheduledTransactions.categoryId),
        ne(scheduledTransactions.frequency, "once"),
        or(isNull(scheduledTransactions.endDate), gte(scheduledTransactions.endDate, from)),
        lte(scheduledTransactions.startDate, to),
        accountIds.length > 0
          ? inArray(scheduledTransactions.accountId, accountIds)
          : undefined,
      ),
    );

  // expandRecurrence walks per-occurrence dates so a quarterly/yearly schedule
  // gets its real "lumpy" shape instead of a uniform 1/3 or 1/12 per month.
  const scheduledRowsFull = allActiveSchedules.filter((s) => s.kind !== "budget");
  const budgetSchedules = allActiveSchedules.filter((s) => s.kind === "budget");

  // Per-occurrence overrides — the Plan column bakes in whatever
  // amount + date shifts the operator set on the "Upcoming
  // forecast" section of a schedule. Only needed for the
  // scheduledRowsFull path (budgets are period-anchored and
  // don't consume the newDate axis; their amount override could
  // be plumbed here too but is out of scope for this pass).
  const forecastRows = await db
    .select({
      scheduledId: scheduledForecasts.scheduledId,
      occurrenceDate: scheduledForecasts.occurrenceDate,
      amount: scheduledForecasts.amount,
      newDate: scheduledForecasts.newDate,
    })
    .from(scheduledForecasts);
  const forecastLookup = buildForecastLookup(forecastRows);

  // FREQ_MONTHLY (the old monthly-normalised "Plan/mo rate") used to live
  // here — a yearly $1200 became $100/mo and showed in the Plan column as
  // an average. That was confusing next to the lumpy per-month cells (which
  // correctly put the full $1200 on the actual due month). The Plan column
  // is now a window-sum derived from scheduledByMonth / budgetByMonth, so a
  // yearly bill reads as $1200 when its due-month is in the window and $0
  // when it isn't — consistent with the cells.

  const scheduledByCategoryByMonth = new Map<string, Record<string, number>>();
  const budgetByCategoryByMonth = new Map<string, Record<string, number>>();
  const fromDate = parseISO(from);
  const toDate = parseISO(to);
  for (const s of scheduledRowsFull) {
    if (!s.categoryId) continue;
    // Inner transfers are net-zero by definition — don't roll their
    // projected amounts into any category's expense/income aggregate.
    if (s.categoryTransferKind === "internal") continue;
    // Expand the per-occurrence dates so a quarterly bill lands in the
    // months it actually fires, not 1/3 of the amount in every month.
    const events = expandRecurrence(s, fromDate, toDate, {
      forecasts: forecastLookup,
    });
    const monthMap = scheduledByCategoryByMonth.get(s.categoryId) ?? {};
    for (const e of events) {
      // Transfer schedules emit two events per occurrence (source +
      // destination). Both legs describe the same monetary movement, so
      // count only the source leg into the category's per-month bucket —
      // otherwise the Plan column shows 2× the actual amount.
      if (s.accountId && e.accountId !== s.accountId) continue;
      const month = bucketOf(e.date);
      monthMap[month] = (monthMap[month] ?? 0) + Math.abs(parseFloat(e.amount));
    }
    scheduledByCategoryByMonth.set(s.categoryId, monthMap);
  }
  // Budgets are constant targets — distribute the amount uniformly across
  // every month in the report window. The schedule row's amount field
  // represents the cap for ONE period of its frequency, so we project per
  // period and bucket by month. For monthly/weekly/fortnightly that's
  // straightforward; for quarterly/yearly the cap spans multiple months and
  // we spread the cap evenly across each month it covers (a yearly $1200
  // cap → $100/month within the window). expandRecurrence already emits one
  // event per period anchor with the cap amount.
  const FREQ_MONTHS_PER_PERIOD: Record<string, number> = {
    daily: 1/30, weekly: 1/4, fortnightly: 1/2, monthly: 1, quarterly: 3, yearly: 12,
  };
  for (const b of budgetSchedules) {
    if (!b.categoryId) continue;
    const monthsPerPeriod = (FREQ_MONTHS_PER_PERIOD[b.frequency] ?? 1) * (b.interval || 1);
    // Weekly columns get a week's worth of the monthly share (12/52).
    const perMonthShare =
      (Math.abs(parseFloat(b.amount)) / monthsPerPeriod) * (bucket === "week" ? 12 / 52 : 1);
    const map = budgetByCategoryByMonth.get(b.categoryId) ?? {};
    for (const m of months) map[m] = (map[m] ?? 0) + perMonthShare;
    budgetByCategoryByMonth.set(b.categoryId, map);
  }

  // Roll up the lumpy per-month maps into a window-total for the Plan column.
  // This is the new "lumpy" Plan/Total — a yearly schedule lights up only
  // when its due-month is in the window; budgets sum their per-month shares.
  const scheduledTotalByCategory = new Map<string, number>();
  for (const [catId, monthMap] of scheduledByCategoryByMonth) {
    let sum = 0;
    for (const v of Object.values(monthMap)) sum += v;
    scheduledTotalByCategory.set(catId, sum);
  }
  const budgetTotalByCategory = new Map<string, number>();
  for (const [catId, monthMap] of budgetByCategoryByMonth) {
    let sum = 0;
    for (const v of Object.values(monthMap)) sum += v;
    budgetTotalByCategory.set(catId, sum);
  }

  // --- Build category map ---
  const categoryMap = new Map<string, CashflowCategory>();

  for (const row of catRows as unknown as Array<{ category_id: string; category_name: string; category_type: string; parent_id: string | null; parent_name: string | null; grandparent_id: string | null; grandparent_name: string | null; month: string; total: number; count: number }>) {
    if (!categoryMap.has(row.category_id)) {
      categoryMap.set(row.category_id, {
        id: row.category_id,
        name: row.category_name,
        parentId: row.parent_id ?? null,
        parentName: row.parent_name ?? null,
        grandparentId: row.grandparent_id ?? null,
        grandparentName: row.grandparent_name ?? null,
        type: row.category_type as "income" | "expense",
        byMonth: {},
        countByMonth: {},
        total: 0,
        totalCount: 0,
        budgetTotal: budgetTotalByCategory.get(row.category_id) ?? 0,
        scheduledTotal: scheduledTotalByCategory.get(row.category_id) ?? 0,
        budgetByMonth: budgetByCategoryByMonth.get(row.category_id) ?? {},
        scheduledByMonth: scheduledByCategoryByMonth.get(row.category_id) ?? {},
      });
    }
    const cat = categoryMap.get(row.category_id)!;
    cat.byMonth[row.month] = (cat.byMonth[row.month] ?? 0) + row.total;
    cat.countByMonth[row.month] = (cat.countByMonth[row.month] ?? 0) + row.count;
    cat.total += row.total;
    cat.totalCount += row.count;
  }

  // A budget or schedule may sit on a category that has no direct
  // transactions in the window (e.g. a Food budget on the parent while only
  // Groceries/Dining Out have actuals). Inject zero-transaction rows for
  // those so buildGroups can roll the budget into the parent's header total.
  const orphanCatIds: string[] = [];
  for (const id of budgetTotalByCategory.keys()) {
    if (!categoryMap.has(id)) orphanCatIds.push(id);
  }
  for (const id of scheduledTotalByCategory.keys()) {
    if (!categoryMap.has(id) && !orphanCatIds.includes(id)) orphanCatIds.push(id);
  }
  if (orphanCatIds.length > 0) {
    const orphanIdList = sql.join(
      orphanCatIds.map((id) => sql`${id}`),
      sql`, `,
    );
    const orphanMeta = await db.all(sql`
      SELECT
        c.id                        AS category_id,
        c.name                      AS category_name,
        c.type                      AS category_type,
        p.id                        AS parent_id,
        p.name                      AS parent_name,
        gp.id                       AS grandparent_id,
        gp.name                     AS grandparent_name
      FROM categories c
      LEFT JOIN categories p ON p.id = c.parent_id
      LEFT JOIN categories gp ON gp.id = p.parent_id
      WHERE c.id IN (${orphanIdList})
        ${hideTransfers ? sql`AND c.transfer_kind != 'internal'` : sql``}
    `);
    for (const row of orphanMeta as unknown as Array<{ category_id: string; category_name: string; category_type: string; parent_id: string | null; parent_name: string | null; grandparent_id: string | null; grandparent_name: string | null }>) {
      categoryMap.set(row.category_id, {
        id: row.category_id,
        name: row.category_name,
        parentId: row.parent_id ?? null,
        parentName: row.parent_name ?? null,
        grandparentId: row.grandparent_id ?? null,
        grandparentName: row.grandparent_name ?? null,
        type: row.category_type as "income" | "expense",
        byMonth: {},
        countByMonth: {},
        total: 0,
        totalCount: 0,
        budgetTotal: budgetTotalByCategory.get(row.category_id) ?? 0,
        scheduledTotal: scheduledTotalByCategory.get(row.category_id) ?? 0,
        budgetByMonth: budgetByCategoryByMonth.get(row.category_id) ?? {},
        scheduledByMonth: scheduledByCategoryByMonth.get(row.category_id) ?? {},
      });
    }
  }

  // Uncategorised rows
  const uncatIncomeByMonth: Record<string, number> = {};
  const uncatIncomeCountByMonth: Record<string, number> = {};
  let uncatIncomeTotal = 0;
  let uncatIncomeTotalCount = 0;
  for (const r of uncatIncome as unknown as Array<{ month: string; total: number; count: number }>) {
    uncatIncomeByMonth[r.month] = r.total;
    uncatIncomeCountByMonth[r.month] = r.count;
    uncatIncomeTotal += r.total;
    uncatIncomeTotalCount += r.count;
  }

  const uncatExpensesByMonth: Record<string, number> = {};
  const uncatExpensesCountByMonth: Record<string, number> = {};
  let uncatExpensesTotal = 0;
  let uncatExpensesTotalCount = 0;
  for (const r of uncatExpenses as unknown as Array<{ month: string; total: number; count: number }>) {
    uncatExpensesByMonth[r.month] = r.total;
    uncatExpensesCountByMonth[r.month] = r.count;
    uncatExpensesTotal += r.total;
    uncatExpensesTotalCount += r.count;
  }

  const income: CashflowCategory[] = [];
  const expenses: CashflowCategory[] = [];

  for (const cat of categoryMap.values()) {
    if (cat.type === "income") income.push(cat);
    else expenses.push(cat);
  }

  // Add uncategorised rows if they have data
  if (uncatIncomeTotal !== 0) {
    income.push({ id: "uncategorised-income", name: "Uncategorised", parentId: null, parentName: null, grandparentId: null, grandparentName: null, type: "income", byMonth: uncatIncomeByMonth, countByMonth: uncatIncomeCountByMonth, total: uncatIncomeTotal, totalCount: uncatIncomeTotalCount, budgetTotal: 0, scheduledTotal: 0, budgetByMonth: {}, scheduledByMonth: {} });
  }
  if (uncatExpensesTotal !== 0) {
    expenses.push({ id: "uncategorised-expenses", name: "Uncategorised", parentId: null, parentName: null, grandparentId: null, grandparentName: null, type: "expense", byMonth: uncatExpensesByMonth, countByMonth: uncatExpensesCountByMonth, total: uncatExpensesTotal, totalCount: uncatExpensesTotalCount, budgetTotal: 0, scheduledTotal: 0, budgetByMonth: {}, scheduledByMonth: {} });
  }

  income.sort((a, b) => a.name.localeCompare(b.name));
  expenses.sort((a, b) => a.name.localeCompare(b.name));

  // --- Totals ---
  const netByMonth: Record<string, number> = {};
  for (const r of monthlyNets as unknown as Array<{ month: string; net: number }>) {
    netByMonth[r.month] = r.net;
  }

  const incomeTotalByMonth: Record<string, number> = {};
  for (const cat of income) {
    for (const [m, v] of Object.entries(cat.byMonth)) {
      incomeTotalByMonth[m] = (incomeTotalByMonth[m] ?? 0) + v;
    }
  }

  const expensesTotalByMonth: Record<string, number> = {};
  for (const cat of expenses) {
    for (const [m, v] of Object.entries(cat.byMonth)) {
      expensesTotalByMonth[m] = (expensesTotalByMonth[m] ?? 0) + v;
    }
  }

  // --- Closing balance (cumulative) ---
  const closingBalance: Record<string, number> = {};
  let running = openingBalance;
  for (const m of months) {
    running += netByMonth[m] ?? 0;
    closingBalance[m] = running;
  }

  return NextResponse.json({
    months,
    joint,
    income,
    expenses,
    totals: {
      income: incomeTotalByMonth,
      expenses: expensesTotalByMonth,
      net: netByMonth,
    },
    closingBalance,
    openingBalance,
  } satisfies CashflowReport);
});
