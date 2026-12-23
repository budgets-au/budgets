"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ApiKeysPanel } from "@/components/settings/api-keys-panel";
import { KeyRound, Lock, Loader2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { useLockDatabase } from "@/hooks/use-lock-database";
import { useDisplayPrefs } from "@/hooks/use-display-prefs";
import { PayeeRulesManager } from "@/components/settings/payee-rules-manager";
import { BackupList } from "@/components/settings/backup-list";
import { BackupSchedule } from "@/components/settings/backup-schedule";
import { DatabaseFilesManager } from "@/components/settings/database-files-manager";
import { JointGroupsPanel } from "@/components/settings/joint-groups-panel";
import { AttachmentsStorePanel } from "@/components/settings/attachments-store-panel";
import { UserManager } from "@/components/settings/user-manager";
import { SampleDataPanel } from "@/components/settings/sample-data-panel";
import { MaintenancePanel } from "@/components/settings/maintenance-panel";
import { SchemaCheckCard } from "@/components/settings/schema-check-card";
import { OrphanCategoriesPanel } from "@/components/settings/orphan-categories-panel";
import { ResetBrowserData } from "@/components/settings/reset-browser-data";
import { SchedulePaletteEditor } from "@/components/settings/schedule-palette-editor";
import { BraveSearchKeyPanel } from "@/components/settings/brave-search-key-panel";
import { ThemeFamilyPicker } from "@/components/settings/theme-family-picker";

const SETTINGS_TABS = ["general", "rules", "backups", "databases", "maintenance", "security"] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];

function isSettingsTab(value: string | null): value is SettingsTab {
  return value !== null && (SETTINGS_TABS as readonly string[]).includes(value);
}

export function SettingsTabs() {
  const { lock: lockNow, locking } = useLockDatabase();
  const { prefs, setPref } = useDisplayPrefs();

  // Mirror the active tab in the URL so /settings?tab=backups is
  // deep-linkable and screen-reader nav by URL works. Same pattern as
  // reports-view.tsx.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");
  const activeTab: SettingsTab = isSettingsTab(urlTab) ? urlTab : "general";
  function setActiveTab(next: string) {
    if (!isSettingsTab(next)) return;
    const p = new URLSearchParams(searchParams.toString());
    if (next === "general") p.delete("tab");
    else p.set("tab", next);
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab}>
      <TabsList variant="line">
        <TabsTrigger value="general">General</TabsTrigger>
        <TabsTrigger value="rules">Rules</TabsTrigger>
        <TabsTrigger value="backups">Backups</TabsTrigger>
        <TabsTrigger value="databases">Databases</TabsTrigger>
        <TabsTrigger value="maintenance">Maintenance</TabsTrigger>
        <TabsTrigger value="security">Security</TabsTrigger>
      </TabsList>

      <TabsContent value="general" className="space-y-6 max-w-2xl">
        <div className="rounded-xl border bg-card divide-y">
          <div className="px-4 py-3">
            <h2 className="font-medium">Appearance</h2>
          </div>
          <ThemeFamilyPicker
            value={prefs.themeFamily}
            onChange={(v) => setPref("themeFamily", v)}
          />
        </div>

        <div className="rounded-xl border bg-card divide-y">
          <div className="px-4 py-3">
            <h2 className="font-medium">Display</h2>
          </div>
          <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium">Weekly column on scheduled list</p>
              <p className="text-xs text-muted-foreground">
                Shows a per-row weekly equivalent + a footer total. Turn off
                if the row is too crowded on narrower screens.
              </p>
            </div>
            <Switch
              checked={prefs.scheduledShowWeekly}
              onCheckedChange={(v) => setPref("scheduledShowWeekly", v)}
              aria-label="Toggle Weekly column on scheduled list"
            />
          </label>
          <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium">
                Notes on matched-transactions pane
              </p>
              <p className="text-xs text-muted-foreground">
                Shows each matched transaction's note under its row in the
                Transactions pane on the scheduled-transaction detail. Off
                by default — flip on when you want context on what each
                match was for.
              </p>
            </div>
            <Switch
              checked={prefs.scheduledShowMatchedNotes}
              onCheckedChange={(v) => setPref("scheduledShowMatchedNotes", v)}
              aria-label="Toggle notes under matched transactions on scheduled detail"
            />
          </label>
          <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium">Linked transactions panel</p>
              <p className="text-xs text-muted-foreground">
                The right-side counterpart pane on the transactions list
                (direction arrow, paired account, paired payee + amount).
                Turn off if you mostly review single-account flows and
                want a narrower table.
              </p>
            </div>
            <Switch
              checked={prefs.transactionsShowLinkedPanel}
              onCheckedChange={(v) =>
                setPref("transactionsShowLinkedPanel", v)
              }
              aria-label="Toggle linked transactions panel"
            />
          </label>
          <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium">Linked details inside panel</p>
              <p className="text-xs text-muted-foreground">
                When the linked panel is on, also show the paired payee and
                paired amount cells. Off keeps the panel narrow — just the
                direction arrow and account chip.
              </p>
            </div>
            <Switch
              checked={prefs.transactionsShowLinkedDetails}
              onCheckedChange={(v) =>
                setPref("transactionsShowLinkedDetails", v)
              }
              aria-label="Toggle linked-transaction detail cells"
            />
          </label>
          <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium">Row click-to-expand</p>
              <p className="text-xs text-muted-foreground">
                Clicking a transaction row opens an inline metadata
                panel with an Edit affordance for the payee / amount /
                date / description / bank fields. Off makes clicks
                inert — useful when bulk-selecting rows in succession.
              </p>
            </div>
            <Switch
              checked={prefs.transactionsRowExpandable}
              onCheckedChange={(v) =>
                setPref("transactionsRowExpandable", v)
              }
              aria-label="Toggle click-to-expand on transaction rows"
            />
          </label>
        </div>
        <div className="rounded-xl border bg-card divide-y">
          <div className="px-4 py-3">
            <h2 className="font-medium">Features</h2>
            <p className="text-xs text-muted-foreground">
              Turn off pages you don&apos;t use. Their nav link, page,
              and any related dashboard widgets disappear; saved
              dashboard placements are preserved and reappear when
              you turn the feature back on.
            </p>
          </div>
          <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium">Investments</p>
              <p className="text-xs text-muted-foreground">
                The Investments page (stocks, options, paper trades,
                watchlist) plus the Tracked-stock, Stocks, Options,
                and Paper-trade dashboard widgets.
              </p>
            </div>
            <Switch
              checked={prefs.featureInvestments}
              onCheckedChange={(v) => setPref("featureInvestments", v)}
              aria-label="Toggle Investments feature"
            />
          </label>
          <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium">Superannuation</p>
              <p className="text-xs text-muted-foreground">
                The Superannuation page (self + partner balance
                snapshots) plus the Superannuation dashboard widget.
              </p>
            </div>
            <Switch
              checked={prefs.featureSuper}
              onCheckedChange={(v) => setPref("featureSuper", v)}
              aria-label="Toggle Superannuation feature"
            />
          </label>
        </div>
        <JointGroupsPanel />
        <SchedulePaletteEditor />
        <BraveSearchKeyPanel />
        <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground space-y-1">
          <p className="font-medium text-foreground">About</p>
          <p>Household Budget Tracker · AUD · Local / Docker</p>
        </div>
      </TabsContent>

      <TabsContent value="rules" className="max-w-2xl">
        <PayeeRulesManager />
      </TabsContent>

      {/* Backups intentionally fills the page width — the notes
          column added in 0.141 needs the room, and the per-DB
          subdir from 0.142 makes the table denser. Other tabs
          keep the original max-w-2xl for readability. */}
      <TabsContent value="backups" className="space-y-6">
        <BackupList />
        <BackupSchedule />
      </TabsContent>

      <TabsContent value="databases" className="space-y-6 max-w-2xl">
        <DatabaseFilesManager />
        <AttachmentsStorePanel />
      </TabsContent>

      <TabsContent value="maintenance" className="space-y-6 max-w-2xl">
        <SchemaCheckCard />
        <MaintenancePanel />
      </TabsContent>

      <TabsContent value="security" className="space-y-6 max-w-2xl">
        <UserManager />
        <ApiKeysPanel />
        <SampleDataPanel />
        <OrphanCategoriesPanel />
        <ResetBrowserData />
        <div className="rounded-xl border bg-card divide-y">
          <div className="px-4 py-3">
            <h2 className="font-medium">Database passphrase</h2>
          </div>
          <Link
            href="/rekey"
            className="flex items-start gap-3 px-4 py-3 hover:bg-muted/40 transition-colors"
          >
            <KeyRound className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium">Change database passphrase</p>
              <p className="text-xs text-muted-foreground">
                Rotate the SQLCipher key. The file is re-encrypted in place;
                future cold starts will require the new passphrase. Existing
                sessions stay open.
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={lockNow}
            disabled={locking}
            className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {locking ? (
              <Loader2 className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0 animate-spin" />
            ) : (
              <Lock className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium">Lock database now</p>
              <p className="text-xs text-muted-foreground">
                Drops the in-memory passphrase. Every device using this server
                will be bounced to /unlock until someone re-enters it.
              </p>
            </div>
          </button>
        </div>
      </TabsContent>
    </Tabs>
  );
}
