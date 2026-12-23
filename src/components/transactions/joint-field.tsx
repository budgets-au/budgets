"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Users } from "lucide-react";
import { useSwrJson } from "@/hooks/use-swr-json";
import { cn, formatAUD } from "@/lib/utils";
import { MAX_JOINT_SPLIT } from "@/lib/joint/schema";

export interface JointGroupOption {
  id: string;
  name: string;
  defaultSplit: number;
}

/** "Your share $112.50 of $450.00 (4 people)" — amounts keep the bank sign. */
export function describeJointShare(amount: string | number, split: number): string {
  const a = typeof amount === "string" ? parseFloat(amount) : amount;
  const share = Math.round((a / split) * 100) / 100;
  return `Your share ${formatAUD(Math.abs(share))} of ${formatAUD(Math.abs(a))} (${split} people)`;
}

/** Small "1/4" badge (your share is 1 of N) for the collapsed row. */
export function JointBadge({
  groupName,
  split,
  amount,
}: {
  groupName: string | null;
  split: number | null;
  amount: string;
}) {
  if (!split) return null;
  const label = `Joint${groupName ? ` · ${groupName}` : ""} — ${describeJointShare(amount, split)}`;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-indigo-300/60 bg-indigo-50 px-1 text-[10px] font-medium leading-4 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-950/40 dark:text-indigo-300"
      title={label}
      aria-label={label}
    >
      <Users className="h-2.5 w-2.5" />1/{split}
    </span>
  );
}

/** Expanded-row editor: pick a joint group (or none) and the number of
 *  people it's split between. Saves on change via the transaction PATCH. */
export function JointField({
  transactionId,
  amount,
  groupId,
  split,
  onSaved,
}: {
  transactionId: string;
  amount: string;
  groupId: string | null;
  split: number | null;
  onSaved?: () => void;
}) {
  const { data: groups = [] } = useSwrJson<JointGroupOption[]>("/api/joint-groups");
  const [saving, setSaving] = useState(false);
  const [splitDraft, setSplitDraft] = useState(split ? String(split) : "");
  const [prevSplit, setPrevSplit] = useState(split);
  if (split !== prevSplit) {
    setPrevSplit(split);
    setSplitDraft(split ? String(split) : "");
  }

  async function save(joint: { groupId: string; split?: number } | null) {
    setSaving(true);
    const res = await fetch(`/api/transactions/${transactionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ joint }),
    });
    setSaving(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error(body.error ?? "Couldn't update joint");
      return;
    }
    onSaved?.();
  }

  function commitSplit() {
    if (!groupId) return;
    const n = Number(splitDraft);
    if (!Number.isInteger(n) || n < 2 || n > MAX_JOINT_SPLIT) {
      toast.error(`Split must be a whole number from 2 to ${MAX_JOINT_SPLIT}`);
      setSplitDraft(split ? String(split) : "");
      return;
    }
    if (n !== split) void save({ groupId, split: n });
  }

  if (groups.length === 0) {
    return (
      <span className="text-xs text-muted-foreground">
        No joint groups yet —{" "}
        <Link href="/settings?tab=general#joint-groups" className="underline hover:text-foreground">
          create one in Settings
        </Link>
        .
      </span>
    );
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-xs", saving && "opacity-70")}>
      <select
        value={groupId ?? ""}
        disabled={saving}
        onChange={(e) => void save(e.target.value ? { groupId: e.target.value } : null)}
        aria-label="Joint group"
        className="rounded-md border border-input bg-background px-2 py-1 focus:outline-none focus:ring-1 focus:ring-indigo-500"
      >
        <option value="">Not joint</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
      {groupId && (
        <>
          <label className="flex items-center gap-1">
            <span className="text-muted-foreground">split</span>
            <input
              type="number"
              inputMode="numeric"
              min={2}
              max={MAX_JOINT_SPLIT}
              value={splitDraft}
              disabled={saving}
              onChange={(e) => setSplitDraft(e.target.value)}
              onBlur={commitSplit}
              onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
              aria-label="Number of people"
              className="w-14 rounded-md border border-input bg-background px-2 py-1 tabular-nums focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <span className="text-muted-foreground">ways</span>
          </label>
          {split && <span className="text-muted-foreground">{describeJointShare(amount, split)}</span>}
        </>
      )}
    </div>
  );
}

/** Bulk-selection control: mark the selected transactions joint with a
 *  group (split defaults to the group's, overridable) or clear them. */
export function BulkJointControl({
  ids,
  onApplied,
}: {
  ids: string[];
  onApplied: () => Promise<void> | void;
}) {
  const { data: groups = [] } = useSwrJson<JointGroupOption[]>("/api/joint-groups");
  const [choice, setChoice] = useState("");
  const [split, setSplit] = useState("");
  const [busy, setBusy] = useState(false);
  if (groups.length === 0) return null;
  const group = groups.find((g) => g.id === choice);

  async function apply() {
    let joint: { groupId: string; split?: number } | null = null;
    if (choice !== "__none__") {
      if (!group) return;
      const n = split ? Number(split) : undefined;
      if (n !== undefined && (!Number.isInteger(n) || n < 2 || n > MAX_JOINT_SPLIT)) {
        toast.error(`Split must be a whole number from 2 to ${MAX_JOINT_SPLIT}`);
        return;
      }
      joint = { groupId: group.id, ...(n ? { split: n } : {}) };
    }
    setBusy(true);
    const res = await fetch("/api/transactions/bulk", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, joint }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error(body.error ?? "Couldn't update joint");
      return;
    }
    const { updated } = (await res.json()) as { updated: number };
    toast.success(
      joint
        ? `Marked ${updated} transaction${updated === 1 ? "" : "s"} joint · ${group?.name} 1/${joint.split ?? group?.defaultSplit}`
        : `Cleared joint on ${updated} transaction${updated === 1 ? "" : "s"}`,
    );
    setChoice("");
    setSplit("");
    await onApplied();
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-muted-foreground">Joint</span>
      <select
        value={choice}
        onChange={(e) => {
          setChoice(e.target.value);
          setSplit("");
        }}
        aria-label="Joint group for selected transactions"
        className="h-8 rounded-md border bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
      >
        <option value="">Choose…</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name} (1/{g.defaultSplit})
          </option>
        ))}
        <option value="__none__">Not joint</option>
      </select>
      {group && (
        <input
          type="number"
          inputMode="numeric"
          min={2}
          max={MAX_JOINT_SPLIT}
          value={split}
          placeholder={String(group.defaultSplit)}
          onChange={(e) => setSplit(e.target.value)}
          aria-label="Number of people (blank = group default)"
          className="h-8 w-14 rounded-md border bg-background px-2 text-xs tabular-nums focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      )}
      <button
        type="button"
        onClick={() => void apply()}
        disabled={busy || !choice}
        className="h-8 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted disabled:opacity-50"
      >
        {busy ? "Applying…" : "Apply"}
      </button>
    </div>
  );
}
