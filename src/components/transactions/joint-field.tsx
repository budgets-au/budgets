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

/** A transaction's joint state as served by GET /api/transactions. The
 *  group/split/name are EFFECTIVE values (own setting, else category
 *  default); `inherited` is the category default regardless. */
export interface JointState {
  groupId: string | null;
  groupName: string | null;
  split: number | null;
  source?: "transaction" | "category" | null;
  optOut?: boolean;
  inherited?: { groupId: string; groupName: string; split: number } | null;
}

export function jointStateOf(t: {
  jointGroupId: string | null;
  jointGroupName: string | null;
  jointSplit: number | null;
  jointSource?: "transaction" | "category" | null;
  jointOptOut?: boolean;
  jointInherited?: { groupId: string; groupName: string; split: number } | null;
}): JointState {
  return {
    groupId: t.jointGroupId,
    groupName: t.jointGroupName,
    split: t.jointSplit,
    source: t.jointSource ?? (t.jointGroupId ? "transaction" : null),
    optOut: t.jointOptOut ?? false,
    inherited: t.jointInherited ?? null,
  };
}

// Select encoding: "" = no own setting (inherit), NONE = opted out, else own group id.
const NONE = "__none__";
type JointPatch = { groupId: string; split?: number } | "none" | null;

function selectValue(j: JointState): string {
  if (j.optOut) return NONE;
  if (j.source === "transaction" && j.groupId) return j.groupId;
  return "";
}
function patchFor(value: string): JointPatch {
  if (value === NONE) return "none";
  return value ? { groupId: value } : null;
}
function inheritLabel(j: JointState, short = false): string {
  if (!j.inherited) return short ? "—" : "Not joint";
  return short ? `${j.inherited.groupName} (category)` : `${j.inherited.groupName} (from category, 1/${j.inherited.split})`;
}

async function patchJoint(transactionId: string, joint: JointPatch): Promise<boolean> {
  const res = await fetch(`/api/transactions/${transactionId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ joint }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    toast.error(body.error ?? "Couldn't update joint");
    return false;
  }
  return true;
}

/** "Your share $112.50 of $450.00 (4 people)" — amounts keep the bank sign. */
export function describeJointShare(amount: string | number, split: number): string {
  const a = typeof amount === "string" ? parseFloat(amount) : amount;
  const share = Math.round((a / split) * 100) / 100;
  return `Your share ${formatAUD(Math.abs(share))} of ${formatAUD(Math.abs(a))} (${split} people)`;
}

/** Small "1/4" badge (your share is 1 of N) for the collapsed row. */
export function JointBadge({ joint, amount }: { joint: JointState; amount: string }) {
  if (!joint.split || !joint.groupId) return null;
  const from = joint.source === "category" ? " (category default)" : "";
  const label = `Joint · ${joint.groupName ?? ""}${from} — ${describeJointShare(amount, joint.split)}`;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-indigo-300/60 bg-indigo-50 px-1 text-[10px] font-medium leading-4 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-950/40 dark:text-indigo-300"
      title={label}
      aria-label={label}
    >
      <Users className="h-2.5 w-2.5" />1/{joint.split}
    </span>
  );
}

/** Expanded-row editor: group (own / from category / not joint) and the
 *  number of people. Saves on change via the transaction PATCH. */
export function JointField({
  transactionId,
  amount,
  joint,
  onSaved,
}: {
  transactionId: string;
  amount: string;
  joint: JointState;
  onSaved?: () => void;
}) {
  const { data: groups = [] } = useSwrJson<JointGroupOption[]>("/api/joint-groups");
  const [saving, setSaving] = useState(false);
  const [splitDraft, setSplitDraft] = useState(joint.split ? String(joint.split) : "");
  const [prevSplit, setPrevSplit] = useState(joint.split);
  if (joint.split !== prevSplit) {
    setPrevSplit(joint.split);
    setSplitDraft(joint.split ? String(joint.split) : "");
  }

  async function save(p: JointPatch) {
    setSaving(true);
    const ok = await patchJoint(transactionId, p);
    setSaving(false);
    if (ok) onSaved?.();
  }

  function commitSplit() {
    if (!joint.groupId) return;
    const n = Number(splitDraft);
    if (!Number.isInteger(n) || n < 2 || n > MAX_JOINT_SPLIT) {
      toast.error(`Split must be a whole number from 2 to ${MAX_JOINT_SPLIT}`);
      setSplitDraft(joint.split ? String(joint.split) : "");
      return;
    }
    // Changing the split of an inherited group makes it this row's own setting.
    if (n !== joint.split) void save({ groupId: joint.groupId, split: n });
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
        value={selectValue(joint)}
        disabled={saving}
        onChange={(e) => void save(patchFor(e.target.value))}
        aria-label="Joint group"
        className="rounded-md border border-input bg-background px-2 py-1 focus:outline-none focus:ring-1 focus:ring-indigo-500"
      >
        <option value="">{inheritLabel(joint)}</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
        {(joint.inherited || joint.optOut) && <option value={NONE}>Not joint</option>}
      </select>
      {joint.groupId && (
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
          {joint.split && <span className="text-muted-foreground">{describeJointShare(amount, joint.split)}</span>}
        </>
      )}
      {joint.optOut && joint.inherited && (
        <span className="text-muted-foreground">Category default is {joint.inherited.groupName}; this one is excluded.</span>
      )}
    </div>
  );
}

/** Compact Joint-column selector for the transactions table. Picking a
 *  group applies its default split (edit the split in the expanded row);
 *  the first option inherits the category default, if any. */
export function JointSelect({
  transactionId,
  amount,
  joint,
  onSaved,
}: {
  transactionId: string;
  amount: string;
  joint: JointState;
  onSaved?: () => void;
}) {
  const { data: groups = [] } = useSwrJson<JointGroupOption[]>("/api/joint-groups");
  const [saving, setSaving] = useState(false);
  // Optimistic value so the select doesn't snap back while the list revalidates.
  const current = selectValue(joint);
  const [value, setValue] = useState(current);
  const [prev, setPrev] = useState(current);
  if (current !== prev) {
    setPrev(current);
    setValue(current);
  }

  async function change(next: string) {
    const before = value;
    setValue(next);
    setSaving(true);
    const ok = await patchJoint(transactionId, patchFor(next));
    setSaving(false);
    if (!ok) return setValue(before);
    onSaved?.();
  }

  const effective = value === current ? joint : null;
  const isJoint = value === NONE ? false : value !== "" || !!joint.inherited;
  const title =
    effective?.split && effective.groupId
      ? `${describeJointShare(amount, effective.split)}${effective.source === "category" ? " — category default" : ""}`
      : value === NONE
        ? "Not joint (overrides the category default)"
        : "Not joint";
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={title}>
      <select
        value={value}
        disabled={saving || groups.length === 0}
        onChange={(e) => void change(e.target.value)}
        aria-label="Joint group"
        className={cn(
          "h-6 max-w-[170px] rounded border-0 bg-transparent px-1 text-xs hover:bg-accent focus:outline-none focus:ring-1 focus:ring-indigo-500",
          isJoint ? "text-indigo-700 dark:text-indigo-300" : "text-muted-foreground",
          value === "" && joint.inherited && "italic",
        )}
      >
        <option value="">{inheritLabel(joint, true)}</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
        {(joint.inherited || joint.optOut) && <option value={NONE}>Not joint</option>}
      </select>
      {effective?.groupId && effective.split ? (
        <span className="text-[10px] tabular-nums text-muted-foreground">1/{effective.split}</span>
      ) : null}
    </span>
  );
}

/** Bulk-selection control: mark the selected transactions joint with a
 *  group (split defaults to the group's, overridable), send them back to
 *  their category default, or mark them not joint. */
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
  const INHERIT = "__inherit__";

  async function apply() {
    let joint: JointPatch;
    if (choice === NONE) joint = "none";
    else if (choice === INHERIT) joint = null;
    else {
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
    const n = `${updated} transaction${updated === 1 ? "" : "s"}`;
    toast.success(
      joint === "none"
        ? `Marked ${n} not joint`
        : joint === null
          ? `${n} now follow their category's joint default`
          : `Marked ${n} joint · ${group?.name} 1/${joint.split ?? group?.defaultSplit}`,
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
        <option value={INHERIT}>Use category default</option>
        <option value={NONE}>Not joint</option>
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
