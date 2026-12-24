/** User-tunable display preferences, synced across devices via
 * `app_settings.display_prefs`. Adding a key: add the field below,
 * a default in `DISPLAY_PREFS_DEFAULT`, and a read in the parser. */
export interface DisplayPrefs {
  // ── Scheduled list ────────────────────────────────────────────
  /** Show the per-row "Weekly" column + footer on the scheduled list. */
  scheduledShowWeekly: boolean;
  /** Show transaction notes under each row in the "Matched
   *  transactions" pane on /scheduled. Off by default to keep the
   *  list compact; flip on when you want context for what each
   *  match was for. */
  scheduledShowMatchedNotes: boolean;

  // ── Main transactions list ─────────────────────────────────────
  /** Show the linked-transactions panel (direction gutter + counterpart
   * cells) on the right of the transactions list. Hide it for a
   * narrower / simpler table when transfer pairs aren't useful. */
  transactionsShowLinkedPanel: boolean;
  /** Inline notes column on the main transactions list. When false,
   * notes render as a hover-icon next to the payee. */
  transactionsShowNotes: boolean;
  /** Show the pair-payee + pair-amount columns inside the linked panel. */
  transactionsShowLinkedDetails: boolean;
  /** Page size for the main transactions list. */
  transactionsPageSize: number;
  /** Whether clicking a transaction row expands it to show full
   * metadata (notes, bank-ID, posted timestamp, import details).
   * Off → clicks are inert; the row stays a single line. */
  transactionsRowExpandable: boolean;
  /** Named filter presets — captures the current transactions-list
   * search params under a name the operator picks. Keyed by a
   * client-generated UUID so renames + re-saves don't collide. */
  transactionsSavedFilters: Array<{ id: string; name: string; query: string }>;

  // ── Cashflow calendar ─────────────────────────────────────────
  /** "month" or "week" view on the calendar page. */
  calendarViewMode: "month" | "week";
  /** Visual theme for the scheduled-occurrences chart. Either the
   * literal `"fabulous"` (per-segment lineage colours + hatched
   * delta fills) or a palette id — either the built-in `"standard"`
   * or one of the user's custom palettes from
   * `chartSchedulePalettes` below. Stored as a free string so
   * deletes don't break the type — `resolveSchedulePalette()`
   * falls back to Standard on an unknown id. */
  chartScheduleTheme: string;
  /** User-defined "standard"-style palettes. Each palette names
   * four colours (actual / saved / over / forecast) the simpler
   * solid-fill chart renderer consumes. Initially empty — the
   * built-in "Standard" palette lives in code and is always
   * available without needing an entry here. */
  chartSchedulePalettes: Array<{
    id: string;
    name: string;
    actual: string;
    saved: string;
    over: string;
    forecast: string;
  }>;

  // ── Scheduled missed-occurrences panel ────────────────────────
  /** Show dismissed missed-occurrences on the schedule view. */
  missedShowDismissed: boolean;

  // ── Reports ───────────────────────────────────────────────────
  /** Subtotal grouping on Reports → Cash Flow. */
  cashflowTotalsLevel: "grandparent" | "parent" | "none";
  /** Show the count-of-transactions column on Reports → Cash Flow. */
  cashflowShowCounts: boolean;
  /** Show the Average column on Reports → Cash Flow. */
  cashflowShowAvg: boolean;
  /** Show the Plan (scheduled + budget) overlay on Reports → Cash Flow.
   *  Kept as the legacy boolean for code paths that haven't moved to
   *  the new three-way `cashflowPlanMode` yet — notably the Category
   *  report still drives off this key. New code on the Cashflow tab
   *  reads `cashflowPlanMode` instead. */
  cashflowShowPlan: boolean;
  /** Three-way Plan/Diff mode on Reports → Cash Flow:
   *    `off`  — no Plan or Diff columns.
   *    `plan` — Plan column per month + Plan total at the row end.
   *    `diff` — Plan + Diff: each month gets a Diff cell (Total −
   *             Plan, signed by category type), plus a Diff total
   *             cell after the row-end Plan total. The Diff cells
   *             carry the muted computed-cell background to read
   *             as derived columns. */
  cashflowPlanMode: "off" | "plan" | "diff";
  /** Category IDs hidden on Reports → Cash Flow. Hidden categories
   * are excluded from every total / parent rollup; toggling them
   * back on only requires `cashflowShowHidden` so the user can find
   * them. Cascades to descendants (hiding a parent hides children). */
  cashflowExcludedCatIds: string[];
  /** When true, hidden cashflow categories are still rendered
   * (greyed out) so the operator can un-hide them. They remain
   * excluded from totals regardless. */
  cashflowShowHidden: boolean;
  /** Category tags whose virtual row is currently enabled on the
   * Cashflow report's "Tagged views" section. Opt-in: adding a tag
   * to a category doesn't show its virtual row until the operator
   * toggles the eye on. Values are the raw tag strings (see
   * src/lib/reports/virtual-rows.ts). */
  cashflowEnabledTagIds: string[];
  /** When true, the Cashflow report renders its "Tagged views"
   * section below Total Expenses (one virtual row per category
   * tag). Default true so upgraders see no change; hide to
   * declutter the report when tags aren't in daily use. */
  cashflowShowTaggedViews: boolean;
  /** Cashflow report column granularity: calendar month / quarter / year,
   *  or Australian financial-year quarter / year (FY ends 30 June). */
  cashflowPeriod: "week" | "month" | "quarter" | "year" | "fyQuarter" | "fy";
  /** Show the Joint section (per joint group: full amount, your share,
   *  others' share) below the main Cashflow table. */
  cashflowShowJoint: boolean;
  /** Sankey diagram scope on Reports → Sankey. */
  reportsSankeyScope: "all" | "income" | "expenses";
  /** Per-report toggle: when true, drops transfer-typed categories
   * (transferKind in 'internal','external') from the underlying
   * cashflow query. Default true on every tab — transfers are usually
   * noise when reading these visualisations. The cashflow tab also
   * still supports its per-category eye toggle, which is additive. */
  cashflowHideTransfers: boolean;
  sankeyHideTransfers: boolean;
  treemapHideTransfers: boolean;
  /** How many category levels the Expenses/Income treemap renders
   * below its current root. Recharts paints child tiles over their
   * parents, so an unpruned 3-level tree effectively shows only the
   * leaves — this caps the nesting so the operator can read the
   * grandparent split ("1"), the parent split ("2"), or the full
   * leaf detail ("3"). Depth is relative to whatever node the
   * drilldown is currently rooted at. Stored as a string so it goes
   * through `pickEnum` with the other enum prefs. */
  treemapDepth: "1" | "2" | "3";
  scatterHideTransfers: boolean;
  yoyHideTransfers: boolean;
  envelopeHideTransfers: boolean;
  /** Mirrors the other `*HideTransfers` toggles — when true, the
   *  Reports → Expenses-by-Category drilldown drops transfer-typed
   *  categories from its rollup. On by default; transfers usually
   *  obscure the "where did the money actually go" picture. */
  expensesHideTransfers: boolean;
  /** Which side(s) the Envelope report shows. `all` is income +
   * expenses with the net row; `income` / `expenses` focus the view
   * on one side and drop the net row (which has no meaning when only
   * one side is visible). */
  envelopeScope: "all" | "income" | "expenses";
  /** Sort column for the Envelope report. `name` is the default and
   * matches "tree categories alphabetically"; `period` sorts by the
   * rolled-up total for the selected window. */
  envelopeSortColumn: "name" | "period";
  /** Sort direction for the Envelope report. Applies at every tree
   * level so the same axis ranks roots, sub-parents, and leaves. */
  envelopeSortDir: "asc" | "desc";
  /** Excluded category IDs on Reports → Envelope. */
  envelopeExcludedCatIds: string[];
  /** Whether the Scheduled Transactions page respects the global
   * account filter from the sidebar.
   *   "all"      — show every schedule regardless of sidebar filter
   *                (the default; the page lives in budget-planning
   *                land where the operator usually wants the whole
   *                picture).
   *   "selected" — defer to the sidebar's selection, like the rest
   *                of the app. */
  scheduledAccountFilterMode: "all" | "selected";
  /** Per-tab from/to date range on the Reports page. Keyed by tab id. */
  reportsPeriodByTab: Record<string, { from: string; to: string }>;

  // ── Financial Health report ───────────────────────────────────
  /** Target savings rate as a fraction (0.20 = 20%). Drives the
   *  target reference line on the savings-rate line chart and the
   *  goodness colouring on the savings-rate stat tile. */
  healthTargetSavingsRatePct: number;
  /** Target emergency-fund coverage in months of expenses. */
  healthTargetEmergencyMonths: number;
  /** Explicit account IDs that count as liabilities for the
   *  debt-to-income tile. Empty = auto-infer
   *  (non-archived `credit` + `loan` accounts). */
  healthLiabilityAccountIds: string[];

  // ── Category-trend report ────────────────────────────────────
  /** Last-picked category on Reports → Category Trend. `null`
   *  before the operator's first selection — the report renders an
   *  empty state prompting them to pick one. */
  categoryTrendCategoryId: string | null;
  /** Group-by granularity on Reports → Category Trend. */
  categoryTrendGroupBy: "day" | "week" | "month" | "year";

  // ── Global filters ─────────────────────────────────────────────
  /** Account IDs the user has filtered to in the global account
   * selector. Empty array = "All accounts". Stored centrally so the
   * selection follows the user across devices. */
  globalAccountIds: string[];

  // ── Scheduled / matching ──────────────────────────────────────
  /** How many months back the missed-occurrences panel looks for
   * a candidate transaction to match against. */
  scheduledMatchWindowMonths: number;
  /** How many days an occurrence has to post before it can surface
   * as "missed". A schedule due today still has graceDays of room
   * to post via the bank feed before the panel flags it. */
  scheduledMissedGraceDays: number;

  // ── Features ──────────────────────────────────────────────────
  /** Investments feature flag. When false, the /investments page
   * is unreachable (server-side redirect to /dashboard), the nav
   * link is hidden, and the investment-related dashboard widgets
   * (tracked-stock, stocks-summary, options-summary, paper-trade-
   * summary) drop out of the widget drawer + the rendered grid.
   * The saved layout entries are preserved so re-enabling restores
   * them — unless the operator saves a dashboard edit while the
   * feature is off, in which case the now-invisible entries get
   * pruned. */
  featureInvestments: boolean;
  /** Superannuation feature flag. Mirrors `featureInvestments` for
   * the /superannuation page + the super-summary widget. */
  featureSuper: boolean;

  // ── CSV import ────────────────────────────────────────────────
  /** When on, picking a category in the in-row picker on the import
   * page also rewrites every other pending row that shares the same
   * normalised payee — so categorising one Coles transaction
   * categorises every other Coles row in the same import. On by
   * default because the alternative (canceling + re-importing to
   * see the rule apply) was the original reason this toggle exists. */
  importAutoApplyRules: boolean;
  /** When on, the import grid gains a per-row Notes cell between
   *  Payee and Amount so the operator can annotate pending rows
   *  before committing them. Default off so the standard grid
   *  stays compact; opt in from the import filter card. */
  importShowNotesColumn: boolean;
  /** /scheduled: include inactive schedules in the list. */
  scheduledShowAll: boolean;
  /** /scheduled list sort column and direction. */
  scheduledSortColumn: "next" | "frequency" | "payee" | "amount" | "weekly";
  scheduledSortDir: "asc" | "desc";
  /** Schedule-suggestions panel: also list payees already covered by a
   *  schedule / previously dismissed suggestions. */
  suggestionsShowCovered: boolean;
  suggestionsShowDismissed: boolean;
  /** Envelope report: include categories hidden from the report. */
  envelopeShowHidden: boolean;
  /** Transfer-flow report: hide flows to/from the External account. */
  transferFlowHideExternal: boolean;
  /** Investment detail chart: holding value or unit price. */
  investmentChartMode: "value" | "price";
  /** Category report table sort. */
  categoryReportSortKey: "total" | "avg" | "counts" | "plan" | "diff" | "name";
  categoryReportSortDir: "asc" | "desc";

  // ── Appearance ────────────────────────────────────────────────
  /** Which visual identity the app renders in. `"default"` is the
   *  original look (indigo accent, neutral greys). `"terminal"` is
   *  the Sample-B direction — self-hosted IBM Plex Sans + Mono,
   *  warm-amber accent, warm off-white on near-black. The choice
   *  is stamped onto `<html data-theme-family="...">` and swaps
   *  the token set defined at the bottom of `globals.css`. Both
   *  families still respect the light / dark toggle. */
  themeFamily: "default" | "terminal";

  // ── Investments ───────────────────────────────────────────────
  /** Which gain-window the Investments page's stock/paper-trade
   *  table column shows. `return` is the lifetime total; `day`,
   *  `week`, `month` are rolling. Default `return` — highest-signal
   *  cell at a glance — and persisted so the operator's flick to
   *  `day` survives a reload. */
  investmentsGainRange: "day" | "week" | "month" | "return";

  // ── Dashboard widgets ─────────────────────────────────────────
  /** Show budget caps (kind="budget") in the Upcoming widget.
   * Off by default so the list stays focused on planned outflows;
   * the toggle at the top of the widget surfaces it. */
  dashboardUpcomingShowBudgets: boolean;
  /** Show inline transaction notes on the Recent transactions
   * widget. Off by default so the rows stay one-line; toggle
   * sits at the top of the widget. */
  dashboardRecentShowNotes: boolean;

  // ── Dashboard ─────────────────────────────────────────────────
  /** Per-operator dashboard grid layout. Each entry positions a
   * widget (by registry id) at a cell on the 12-col grid. Empty
   * array = use the registry-defined default layout.
   *
   * `config` is an opaque per-widget bag — e.g. the tracked-stock
   * widget stores `{ investmentId: "<uuid>" }` here. Stored as
   * `unknown` so adding a new configurable widget doesn't require
   * a parser change. */
  dashboardLayout: Array<{
    /** Registry id — points at a WidgetSpec. Multiple entries can
     * share a widgetId if the widget opts in to `multiInstance`. */
    widgetId: string;
    /** Stable per-placement identifier. Absent on entries written
     * before multi-instance support landed; the renderer falls back
     * to `widgetId` (safe because single-instance widgets can only
     * appear once). Newly placed multiInstance widgets always get a
     * fresh UUID here. */
    instanceId?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    config?: Record<string, unknown>;
  }>;
}

export const DISPLAY_PREFS_DEFAULT: DisplayPrefs = {
  scheduledShowWeekly: true,
  scheduledShowMatchedNotes: false,
  transactionsShowLinkedPanel: true,
  transactionsShowNotes: false,
  transactionsShowLinkedDetails: false,
  transactionsPageSize: 200,
  transactionsRowExpandable: false,
  transactionsSavedFilters: [],
  calendarViewMode: "month",
  chartScheduleTheme: "standard",
  chartSchedulePalettes: [],
  missedShowDismissed: false,
  cashflowTotalsLevel: "grandparent",
  cashflowShowCounts: false,
  cashflowShowAvg: true,
  cashflowShowPlan: false,
  cashflowPlanMode: "off",
  cashflowExcludedCatIds: [],
  cashflowShowHidden: false,
  cashflowEnabledTagIds: [],
  cashflowShowTaggedViews: true,
  cashflowPeriod: "month",
  cashflowShowJoint: true,
  reportsSankeyScope: "all",
  cashflowHideTransfers: true,
  sankeyHideTransfers: true,
  treemapHideTransfers: true,
  // Default 3 = show everything, which is what the treemap rendered
  // before the selector existed. Reducing is opt-in.
  treemapDepth: "3",
  scatterHideTransfers: true,
  yoyHideTransfers: true,
  envelopeHideTransfers: true,
  expensesHideTransfers: true,
  envelopeScope: "all",
  envelopeSortColumn: "name",
  envelopeSortDir: "asc",
  envelopeExcludedCatIds: [],
  scheduledAccountFilterMode: "all",
  reportsPeriodByTab: {},
  healthTargetSavingsRatePct: 0.2,
  healthTargetEmergencyMonths: 6,
  healthLiabilityAccountIds: [],
  categoryTrendCategoryId: null,
  categoryTrendGroupBy: "month",
  globalAccountIds: [],
  scheduledMatchWindowMonths: 6,
  scheduledMissedGraceDays: 4,
  featureInvestments: true,
  featureSuper: true,
  importAutoApplyRules: true,
  importShowNotesColumn: false,
  scheduledShowAll: false,
  scheduledSortColumn: "next",
  scheduledSortDir: "asc",
  suggestionsShowCovered: false,
  suggestionsShowDismissed: false,
  envelopeShowHidden: false,
  transferFlowHideExternal: false,
  investmentChartMode: "value",
  categoryReportSortKey: "total",
  categoryReportSortDir: "desc",
  themeFamily: "default",
  investmentsGainRange: "return",
  dashboardUpcomingShowBudgets: false,
  dashboardRecentShowNotes: false,
  dashboardLayout: [],
};

/** Legacy localStorage key — kept so the existing tests still
 * exercise the shape merge logic, and so the one-time migration in
 * the hook can pick up a pre-existing browser blob and write it to
 * the database on first run. */
export const DISPLAY_PREFS_STORAGE_KEY = "display-prefs";

/** Merge a raw value (from localStorage or the database JSON column)
 * with the defaults. Tolerates input that's malformed, missing, or
 * partially populated — every missing or wrongly-typed field falls
 * back to its default. Pure so consumers can call it on any source
 * (parsed JSON object, raw string from localStorage, …) without
 * pulling in storage or DB plumbing.
 *
 * Accepts either a string (which is JSON.parsed inline) or an
 * already-parsed object for direct use from the API route. */
export function parseDisplayPrefs(raw: string | null | unknown): DisplayPrefs {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    if (!raw) return { ...DISPLAY_PREFS_DEFAULT };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ...DISPLAY_PREFS_DEFAULT };
    }
  } else if (raw == null) {
    return { ...DISPLAY_PREFS_DEFAULT };
  }
  if (!parsed || typeof parsed !== "object") {
    return { ...DISPLAY_PREFS_DEFAULT };
  }
  const obj = parsed as Record<string, unknown>;

  function bool(key: keyof DisplayPrefs): boolean {
    return typeof obj[key] === "boolean"
      ? (obj[key] as boolean)
      : (DISPLAY_PREFS_DEFAULT[key] as boolean);
  }
  function pickEnum<T extends string>(
    key: keyof DisplayPrefs,
    allowed: readonly T[],
  ): T {
    const v = obj[key];
    if (typeof v === "string" && (allowed as readonly string[]).includes(v)) {
      return v as T;
    }
    return DISPLAY_PREFS_DEFAULT[key] as T;
  }
  function num(key: keyof DisplayPrefs): number {
    return typeof obj[key] === "number" && Number.isFinite(obj[key] as number)
      ? (obj[key] as number)
      : (DISPLAY_PREFS_DEFAULT[key] as number);
  }
  function stringArray(key: keyof DisplayPrefs): string[] {
    const v = obj[key];
    if (Array.isArray(v) && v.every((x) => typeof x === "string")) {
      return v as string[];
    }
    return [...(DISPLAY_PREFS_DEFAULT[key] as string[])];
  }
  function savedFilters(
    key: keyof DisplayPrefs,
  ): Array<{ id: string; name: string; query: string }> {
    const v = obj[key];
    if (!Array.isArray(v)) {
      return [
        ...(DISPLAY_PREFS_DEFAULT[key] as Array<{ id: string; name: string; query: string }>),
      ];
    }
    const out: Array<{ id: string; name: string; query: string }> = [];
    for (const x of v) {
      if (
        x &&
        typeof x === "object" &&
        typeof (x as { id?: unknown }).id === "string" &&
        typeof (x as { name?: unknown }).name === "string" &&
        typeof (x as { query?: unknown }).query === "string"
      ) {
        out.push({
          id: (x as { id: string }).id,
          name: (x as { name: string }).name,
          query: (x as { query: string }).query,
        });
      }
    }
    return out;
  }
  function schedulePalettes(
    key: keyof DisplayPrefs,
  ): Array<{
    id: string;
    name: string;
    actual: string;
    saved: string;
    over: string;
    forecast: string;
  }> {
    const v = obj[key];
    if (!Array.isArray(v)) {
      return [
        ...(DISPLAY_PREFS_DEFAULT[key] as Array<{
          id: string;
          name: string;
          actual: string;
          saved: string;
          over: string;
          forecast: string;
        }>),
      ];
    }
    const out: Array<{
      id: string;
      name: string;
      actual: string;
      saved: string;
      over: string;
      forecast: string;
    }> = [];
    for (const x of v) {
      if (
        x &&
        typeof x === "object" &&
        typeof (x as { id?: unknown }).id === "string" &&
        typeof (x as { name?: unknown }).name === "string" &&
        typeof (x as { actual?: unknown }).actual === "string" &&
        typeof (x as { saved?: unknown }).saved === "string" &&
        typeof (x as { over?: unknown }).over === "string" &&
        typeof (x as { forecast?: unknown }).forecast === "string"
      ) {
        out.push({
          id: (x as { id: string }).id,
          name: (x as { name: string }).name,
          actual: (x as { actual: string }).actual,
          saved: (x as { saved: string }).saved,
          over: (x as { over: string }).over,
          forecast: (x as { forecast: string }).forecast,
        });
      }
    }
    return out;
  }
  function layoutArray(
    key: keyof DisplayPrefs,
  ): Array<{
    widgetId: string;
    instanceId?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    config?: Record<string, unknown>;
  }> {
    type Entry = {
      widgetId: string;
      instanceId?: string;
      x: number;
      y: number;
      w: number;
      h: number;
      config?: Record<string, unknown>;
    };
    const v = obj[key];
    if (!Array.isArray(v)) {
      return [...(DISPLAY_PREFS_DEFAULT[key] as Entry[])];
    }
    const out: Entry[] = [];
    for (const x of v) {
      if (
        x &&
        typeof x === "object" &&
        typeof (x as { widgetId?: unknown }).widgetId === "string" &&
        typeof (x as { x?: unknown }).x === "number" &&
        Number.isFinite((x as { x: number }).x) &&
        typeof (x as { y?: unknown }).y === "number" &&
        Number.isFinite((x as { y: number }).y) &&
        typeof (x as { w?: unknown }).w === "number" &&
        Number.isFinite((x as { w: number }).w) &&
        typeof (x as { h?: unknown }).h === "number" &&
        Number.isFinite((x as { h: number }).h)
      ) {
        const cfgRaw = (x as { config?: unknown }).config;
        const instRaw = (x as { instanceId?: unknown }).instanceId;
        const entry: Entry = {
          widgetId: (x as { widgetId: string }).widgetId,
          x: (x as { x: number }).x,
          y: (x as { y: number }).y,
          w: (x as { w: number }).w,
          h: (x as { h: number }).h,
        };
        if (typeof instRaw === "string" && instRaw.length > 0) {
          entry.instanceId = instRaw;
        }
        if (cfgRaw && typeof cfgRaw === "object" && !Array.isArray(cfgRaw)) {
          entry.config = cfgRaw as Record<string, unknown>;
        }
        out.push(entry);
      }
    }
    return out;
  }
  function periodMap(
    key: keyof DisplayPrefs,
  ): Record<string, { from: string; to: string }> {
    const v = obj[key];
    if (!v || typeof v !== "object" || Array.isArray(v)) {
      return { ...(DISPLAY_PREFS_DEFAULT[key] as Record<string, { from: string; to: string }>) };
    }
    const out: Record<string, { from: string; to: string }> = {};
    for (const [tab, range] of Object.entries(v as Record<string, unknown>)) {
      if (
        range &&
        typeof range === "object" &&
        typeof (range as { from?: unknown }).from === "string" &&
        typeof (range as { to?: unknown }).to === "string"
      ) {
        out[tab] = {
          from: (range as { from: string }).from,
          to: (range as { to: string }).to,
        };
      }
    }
    return out;
  }

  return {
    scheduledShowWeekly: bool("scheduledShowWeekly"),
    scheduledShowMatchedNotes: bool("scheduledShowMatchedNotes"),
    transactionsShowLinkedPanel: bool("transactionsShowLinkedPanel"),
    transactionsShowNotes: bool("transactionsShowNotes"),
    transactionsShowLinkedDetails: bool("transactionsShowLinkedDetails"),
    transactionsPageSize: num("transactionsPageSize"),
    transactionsRowExpandable: bool("transactionsRowExpandable"),
    transactionsSavedFilters: savedFilters("transactionsSavedFilters"),
    calendarViewMode: pickEnum("calendarViewMode", ["month", "week"] as const),
    chartScheduleTheme:
      typeof obj.chartScheduleTheme === "string" && obj.chartScheduleTheme
        ? obj.chartScheduleTheme
        : DISPLAY_PREFS_DEFAULT.chartScheduleTheme,
    chartSchedulePalettes: schedulePalettes("chartSchedulePalettes"),
    missedShowDismissed: bool("missedShowDismissed"),
    cashflowTotalsLevel: pickEnum(
      "cashflowTotalsLevel",
      ["grandparent", "parent", "none"] as const,
    ),
    cashflowShowCounts: bool("cashflowShowCounts"),
    cashflowShowAvg: bool("cashflowShowAvg"),
    cashflowShowPlan: bool("cashflowShowPlan"),
    // Migration: if the operator's stored prefs predate the
    // three-way mode (cashflowPlanMode missing), derive it from
    // the boolean — true → "plan", false → "off". Once the report
    // writes back, the explicit key sticks.
    cashflowPlanMode: ((): "off" | "plan" | "diff" => {
      const v = obj.cashflowPlanMode;
      if (v === "off" || v === "plan" || v === "diff") return v;
      if (typeof obj.cashflowShowPlan === "boolean") {
        return obj.cashflowShowPlan ? "plan" : "off";
      }
      return DISPLAY_PREFS_DEFAULT.cashflowPlanMode;
    })(),
    cashflowExcludedCatIds: stringArray("cashflowExcludedCatIds"),
    cashflowShowHidden: bool("cashflowShowHidden"),
    cashflowEnabledTagIds: stringArray("cashflowEnabledTagIds"),
    cashflowShowTaggedViews: bool("cashflowShowTaggedViews"),
    cashflowPeriod: pickEnum("cashflowPeriod", ["week", "month", "quarter", "year", "fyQuarter", "fy"] as const),
    cashflowShowJoint: bool("cashflowShowJoint"),
    reportsSankeyScope: pickEnum(
      "reportsSankeyScope",
      ["all", "income", "expenses"] as const,
    ),
    cashflowHideTransfers: bool("cashflowHideTransfers"),
    sankeyHideTransfers: bool("sankeyHideTransfers"),
    treemapHideTransfers: bool("treemapHideTransfers"),
    treemapDepth: pickEnum("treemapDepth", ["1", "2", "3"] as const),
    scatterHideTransfers: bool("scatterHideTransfers"),
    yoyHideTransfers: bool("yoyHideTransfers"),
    envelopeHideTransfers: bool("envelopeHideTransfers"),
    expensesHideTransfers: bool("expensesHideTransfers"),
    envelopeScope: pickEnum(
      "envelopeScope",
      ["all", "income", "expenses"] as const,
    ),
    envelopeSortColumn: pickEnum(
      "envelopeSortColumn",
      ["name", "period"] as const,
    ),
    envelopeSortDir: pickEnum("envelopeSortDir", ["asc", "desc"] as const),
    envelopeExcludedCatIds: stringArray("envelopeExcludedCatIds"),
    scheduledAccountFilterMode: pickEnum(
      "scheduledAccountFilterMode",
      ["all", "selected"] as const,
    ),
    reportsPeriodByTab: periodMap("reportsPeriodByTab"),
    healthTargetSavingsRatePct: num("healthTargetSavingsRatePct"),
    healthTargetEmergencyMonths: num("healthTargetEmergencyMonths"),
    healthLiabilityAccountIds: stringArray("healthLiabilityAccountIds"),
    categoryTrendCategoryId:
      typeof obj.categoryTrendCategoryId === "string"
        ? obj.categoryTrendCategoryId
        : DISPLAY_PREFS_DEFAULT.categoryTrendCategoryId,
    categoryTrendGroupBy: pickEnum(
      "categoryTrendGroupBy",
      ["day", "week", "month", "year"] as const,
    ),
    globalAccountIds: stringArray("globalAccountIds"),
    scheduledMatchWindowMonths: num("scheduledMatchWindowMonths"),
    scheduledMissedGraceDays: num("scheduledMissedGraceDays"),
    featureInvestments: bool("featureInvestments"),
    featureSuper: bool("featureSuper"),
    importAutoApplyRules: bool("importAutoApplyRules"),
    importShowNotesColumn: bool("importShowNotesColumn"),
    scheduledShowAll: bool("scheduledShowAll"),
    scheduledSortColumn: pickEnum(
      "scheduledSortColumn",
      ["next", "frequency", "payee", "amount", "weekly"] as const,
    ),
    scheduledSortDir: pickEnum("scheduledSortDir", ["asc", "desc"] as const),
    suggestionsShowCovered: bool("suggestionsShowCovered"),
    suggestionsShowDismissed: bool("suggestionsShowDismissed"),
    envelopeShowHidden: bool("envelopeShowHidden"),
    transferFlowHideExternal: bool("transferFlowHideExternal"),
    investmentChartMode: pickEnum("investmentChartMode", ["value", "price"] as const),
    categoryReportSortKey: pickEnum(
      "categoryReportSortKey",
      ["total", "avg", "counts", "plan", "diff", "name"] as const,
    ),
    categoryReportSortDir: pickEnum("categoryReportSortDir", ["asc", "desc"] as const),
    themeFamily: pickEnum("themeFamily", ["default", "terminal"] as const),
    investmentsGainRange: pickEnum(
      "investmentsGainRange",
      ["day", "week", "month", "return"] as const,
    ),
    dashboardUpcomingShowBudgets: bool("dashboardUpcomingShowBudgets"),
    dashboardRecentShowNotes: bool("dashboardRecentShowNotes"),
    dashboardLayout: layoutArray("dashboardLayout"),
  };
}
