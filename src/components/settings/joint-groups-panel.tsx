"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSwrJson } from "@/hooks/use-swr-json";
import { useConfirm } from "@/hooks/use-confirm-dialog";
import { MAX_JOINT_SPLIT } from "@/lib/joint/schema";
import { HIT_AREA } from "@/lib/ui/hit-area";

interface JointGroupRow {
  id: string;
  name: string;
  defaultSplit: number;
  transactionCount: number;
  categoryCount: number;
}

const inputCls =
  "rounded-md border border-input bg-background px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500";

/** Settings → General: the named groups joint transactions are shared with
 *  (e.g. "Share house", 4 people). The default split pre-fills new joint
 *  transactions; changing it doesn't touch existing ones. */
export function JointGroupsPanel() {
  const { data: groups = [], mutate } = useSwrJson<JointGroupRow[]>("/api/joint-groups");
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [split, setSplit] = useState("2");
  const [busy, setBusy] = useState(false);

  async function send(url: string, method: string, body?: unknown): Promise<boolean> {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? `Request failed (${res.status})`);
      return false;
    }
    await mutate();
    return true;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(split);
    if (!name.trim() || !Number.isInteger(n) || n < 2 || n > MAX_JOINT_SPLIT) {
      toast.error(`Enter a name and a split from 2 to ${MAX_JOINT_SPLIT}`);
      return;
    }
    setBusy(true);
    if (await send("/api/joint-groups", "POST", { name: name.trim(), defaultSplit: n })) {
      setName("");
      setSplit("2");
    }
    setBusy(false);
  }

  async function remove(g: JointGroupRow) {
    const ok = await confirm({
      title: `Delete "${g.name}"?`,
      description:
        g.transactionCount > 0
          ? `${g.transactionCount} transaction${g.transactionCount === 1 ? "" : "s"}${g.categoryCount ? ` and ${g.categoryCount} categor${g.categoryCount === 1 ? "y" : "ies"}` : ""} will no longer be marked joint. Amounts are not changed.`
          : g.categoryCount
            ? `${g.categoryCount} categor${g.categoryCount === 1 ? "y uses" : "ies use"} this group as a default; their transactions will no longer be joint. Amounts are not changed.`
            : "No transactions use this group.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) await send(`/api/joint-groups/${g.id}`, "DELETE");
  }

  return (
    <div id="joint-groups" className="rounded-xl border bg-card divide-y">
      <div className="px-4 py-3">
        <h2 className="font-medium flex items-center gap-2">
          <Users className="h-4 w-4 text-muted-foreground" />
          Joint groups
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          People you share costs or income with, like a share house or a partnership. Mark a
          transaction joint, or give a category a default joint group (Categories → edit), to see
          your share on the Cash Flow report.
        </p>
      </div>
      {groups.map((g) => (
        <JointGroupItem key={g.id} group={g} onSave={(patch) => send(`/api/joint-groups/${g.id}`, "PATCH", patch)} onDelete={() => void remove(g)} />
      ))}
      <form onSubmit={add} className="flex flex-wrap items-center gap-2 px-4 py-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New group, e.g. Share house"
          aria-label="New joint group name"
          maxLength={60}
          className={`${inputCls} flex-1 min-w-40`}
        />
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          split
          <input
            type="number"
            min={2}
            max={MAX_JOINT_SPLIT}
            value={split}
            onChange={(e) => setSplit(e.target.value)}
            aria-label="Default number of people"
            className={`${inputCls} w-16 tabular-nums`}
          />
          ways
        </label>
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          <Plus className="h-3.5 w-3.5 mr-1" />
          Add group
        </Button>
      </form>
    </div>
  );
}

function JointGroupItem({
  group,
  onSave,
  onDelete,
}: {
  group: JointGroupRow;
  onSave: (patch: { name?: string; defaultSplit?: number }) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [name, setName] = useState(group.name);
  const [split, setSplit] = useState(String(group.defaultSplit));
  const [prev, setPrev] = useState(group);
  if (group !== prev) {
    setPrev(group);
    setName(group.name);
    setSplit(String(group.defaultSplit));
  }

  async function commitName() {
    const t = name.trim();
    if (!t) return setName(group.name);
    if (t !== group.name && !(await onSave({ name: t }))) setName(group.name);
  }
  async function commitSplit() {
    const n = Number(split);
    if (!Number.isInteger(n) || n < 2 || n > MAX_JOINT_SPLIT) {
      toast.error(`Split must be a whole number from 2 to ${MAX_JOINT_SPLIT}`);
      return setSplit(String(group.defaultSplit));
    }
    if (n !== group.defaultSplit && !(await onSave({ defaultSplit: n }))) setSplit(String(group.defaultSplit));
  }
  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && e.currentTarget.blur();

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void commitName()}
        onKeyDown={blurOnEnter}
        aria-label={`Name of ${group.name}`}
        maxLength={60}
        className={`${inputCls} flex-1 min-w-40`}
      />
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        split
        <input
          type="number"
          min={2}
          max={MAX_JOINT_SPLIT}
          value={split}
          onChange={(e) => setSplit(e.target.value)}
          onBlur={() => void commitSplit()}
          onKeyDown={blurOnEnter}
          aria-label={`Default number of people for ${group.name}`}
          className={`${inputCls} w-16 tabular-nums`}
        />
        ways
      </label>
      <span className="text-xs text-muted-foreground tabular-nums text-right" title="Transactions marked directly · categories using it as their default">
        {group.transactionCount} txn{group.transactionCount === 1 ? "" : "s"}
        {group.categoryCount > 0 && ` · ${group.categoryCount} categor${group.categoryCount === 1 ? "y" : "ies"}`}
      </span>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${group.name}`}
        className={`${HIT_AREA} rounded p-1 text-muted-foreground hover:text-destructive`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
