"use client";

import { HIT_AREA, HIT_AREA_X } from "@/lib/ui/hit-area";
import { useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConfirm } from "@/hooks/use-confirm-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { cn, formatAUDShort } from "@/lib/utils";
import { Plus, Trash2, ChevronDown, ChevronRight, ChevronUp, Pencil, GripVertical } from "lucide-react";
import type { Category, TaxConfig } from "@/db/schema";
import { buildCategoryMeta } from "@/lib/category-path";
import { CategoryDropdown } from "@/components/categories/category-dropdown";
import { classifyCategoryDefault } from "@/lib/tax/calc";
import { CATEGORICAL_PALETTE } from "@/lib/colours";
import { useSwrJson } from "@/hooks/use-swr-json";
import { MAX_JOINT_SPLIT } from "@/lib/joint/schema";

// Categories get the standard categorical palette plus three slate
// shades so users can pick a neutral grey for "miscellaneous" /
// transfer-shaped categories without a colour fighting for attention.
const COLORS = [...CATEGORICAL_PALETTE, "#94a3b8", "#64748b", "#475569"];

type FormState = {
  name: string;
  type: "income" | "expense";
  color: string;
  parentId: string;
};

const EMPTY_FORM: FormState = { name: "", type: "expense", color: COLORS[0], parentId: "" };

// Drop targets: a category id (= nest the dragged row under it) or one
// of the two section roots (= move to the top level of that section).
// Sibling reorder is handled by the ↑/↓ buttons in each row (see
// `moveSibling` below) — a drag-based sibling reorder was tried in
// 0.196.0 but was unreliable on Safari (stuck-drag state, missing
// dragend events) so it was reverted. The buttons sidestep that
// entirely while still letting the user customise order at every
// level (top-level, subcategory, sub-subcategory).
type DropTarget = string | "income-root" | "expense-root";

export function CategoryManager({
  initialCategories,
  txCounts = {},
  txAmounts = {},
  taxConfig,
}: {
  initialCategories: Category[];
  txCounts?: Record<string, number>;
  /** Signed sum of `transactions.amount` per category — refunds reduce the
   * magnitude. Display as `Math.abs(...)`. */
  txAmounts?: Record<string, number>;
  /** Per-category tax-deduction rules (work-use %, WFH bundle membership)
   * loaded from app_settings.tax_config. Edits PATCH back via /api/settings. */
  taxConfig?: TaxConfig;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [, startTransition] = useTransition();
  const [cats, setCats] = useState<Category[]>(initialCategories);
  const [form, setForm] = useState<FormState | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  /** Category id currently open in the edit dialog (null = closed).
   * One source of truth so closing the dialog drops the state cleanly. */
  const [editingId, setEditingId] = useState<string | null>(null);

  // Local tax-rule state — mirrors what's been saved to the server so the
  // edit dialog can read the current rule and surface auto-classification
  // defaults when no explicit override exists.
  const [taxRules, setTaxRules] = useState<TaxConfig["categoryRules"]>(
    taxConfig?.categoryRules ?? {},
  );

  // The page passes fresh props after every router.refresh(); without this
  // the local copies keep showing the pre-refresh data.
  const [prevInitial, setPrevInitial] = useState(initialCategories);
  if (initialCategories !== prevInitial) {
    setPrevInitial(initialCategories);
    setCats(initialCategories);
  }
  const [prevTaxConfig, setPrevTaxConfig] = useState(taxConfig);
  if (taxConfig !== prevTaxConfig) {
    setPrevTaxConfig(taxConfig);
    setTaxRules(taxConfig?.categoryRules ?? {});
  }

  // Drag state
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<DropTarget | null>(null);

  // Sort by sortOrder ASC then name ASC — same lineage the
  // /api/categories list uses. Without this, optimistic state
  // mutations would render in insertion order.
  const sortSiblings = (rows: Category[]): Category[] =>
    [...rows].sort(
      (a, b) =>
        (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999) ||
        a.name.localeCompare(b.name),
    );
  const parents = sortSiblings(cats.filter((c) => !c.parentId));
  const childrenOf = (parentId: string) =>
    sortSiblings(cats.filter((c) => c.parentId === parentId));
  const { meta: catMeta } = buildCategoryMeta(cats);

  // ── Drag helpers ──────────────────────────────────────────────────────────


  function getSubtreeDepth(id: string): number {
    const kids = cats.filter((c) => c.parentId === id);
    if (kids.length === 0) return 0;
    return 1 + Math.max(...kids.map((k) => getSubtreeDepth(k.id)));
  }

  function isDescendantOf(candidateId: string, ancestorId: string): boolean {
    let cur = cats.find((c) => c.id === candidateId);
    while (cur?.parentId) {
      if (cur.parentId === ancestorId) return true;
      cur = cats.find((c) => c.id === cur!.parentId);
    }
    return false;
  }

  function isValidDrop(draggedId: string, target: DropTarget): boolean {
    const dragged = cats.find((c) => c.id === draggedId);
    if (!dragged) return false;

    if (target === "income-root" || target === "expense-root") {
      const targetType = target === "income-root" ? "income" : "expense";
      return dragged.type === targetType;
    }

    if (draggedId === target) return false;
    if (isDescendantOf(target, draggedId)) return false;

    const targetCat = cats.find((c) => c.id === target);
    if (!targetCat) return false;
    if (targetCat.type !== dragged.type) return false;

    const targetDepth = catMeta.get(target)?.depth ?? 0;
    const draggedSubtree = getSubtreeDepth(draggedId);
    return targetDepth + 1 + draggedSubtree <= 2;
  }

  async function handleDropOnTarget(draggedId: string, target: DropTarget) {
    const dragged = cats.find((c) => c.id === draggedId);
    if (!dragged || !isValidDrop(draggedId, target)) return;

    const newParentId =
      target === "income-root" || target === "expense-root" ? null : target;

    if (dragged.parentId === newParentId) return;

    const res = await fetch(`/api/categories/${draggedId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parentId: newParentId }),
    });

    if (!res.ok) {
      toast.error("Failed to move category");
      return;
    }
    const updated: Category = await res.json();
    setCats((prev) => prev.map((c) => (c.id === draggedId ? updated : c)));
    startTransition(() => router.refresh());
    toast.success(`Moved "${dragged.name}"`);
  }

  function dragOverHandlers(target: DropTarget) {
    return {
      onDragOver(e: React.DragEvent) {
        e.preventDefault();
        if (!dragId) return;
        const valid = isValidDrop(dragId, target);
        e.dataTransfer.dropEffect = valid ? "move" : "none";
        setDragOverTarget(valid ? target : null);
      },
      onDragLeave() {
        setDragOverTarget((prev) => (prev === target ? null : prev));
      },
      onDrop(e: React.DragEvent) {
        e.preventDefault();
        e.stopPropagation();
        if (dragId) handleDropOnTarget(dragId, target);
        setDragId(null);
        setDragOverTarget(null);
      },
    };
  }

  // ── Manual reorder (sibling level) ────────────────────────────
  // Up/down arrow buttons on each row swap the row's `sortOrder`
  // with its adjacent sibling. Works at all 3 levels — the
  // sibling group is always rows that share the same `parentId`
  // (and `type` at the top level).
  //
  // Two cases:
  //   1. Siblings ALREADY have distinct `sortOrder` values
  //      (i.e. the user has reordered before, or the seeding
  //      assigned distinct values). Just swap the two affected
  //      values — two PATCHes, no other rows touched.
  //   2. Siblings still share the default (everyone at 9999).
  //      Renumber the whole group to gaps of 10 based on the
  //      visible order, then apply the swap. Parallel PATCH
  //      every row in the group ONCE; subsequent reorders fall
  //      into case 1.
  async function moveSibling(catId: string, dir: "up" | "down") {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const siblings = sortSiblings(
      cats.filter((c) => c.parentId === cat.parentId && c.type === cat.type),
    );
    const idx = siblings.findIndex((s) => s.id === catId);
    if (idx < 0) return;
    if (dir === "up" && idx === 0) return;
    if (dir === "down" && idx === siblings.length - 1) return;
    const otherIdx = dir === "up" ? idx - 1 : idx + 1;

    // Case 2: any two adjacent siblings share a sortOrder → renumber.
    const needsRenumber = siblings.some(
      (s, i) => i > 0 && s.sortOrder === siblings[i - 1].sortOrder,
    );

    const reordered = [...siblings];
    [reordered[idx], reordered[otherIdx]] = [
      reordered[otherIdx],
      reordered[idx],
    ];

    const updates: Array<{ id: string; sortOrder: number }> = needsRenumber
      ? // Renumber the whole group with gaps of 10 so future
        // single-swap reorders stay in case 1.
        reordered.map((c, i) => ({ id: c.id, sortOrder: i * 10 }))
      : // Distinct values — swap the two affected rows.
        [
          { id: siblings[idx].id, sortOrder: siblings[otherIdx].sortOrder },
          { id: siblings[otherIdx].id, sortOrder: siblings[idx].sortOrder },
        ];

    // Optimistic state update — visible reorder happens
    // immediately. SWR-equivalent revalidation isn't wired here;
    // we just trust the PATCHes to land.
    const updateMap = new Map(updates.map((u) => [u.id, u.sortOrder]));
    setCats((prev) =>
      prev.map((c) =>
        updateMap.has(c.id) ? { ...c, sortOrder: updateMap.get(c.id)! } : c,
      ),
    );

    await Promise.all(
      updates.map((u) =>
        fetch(`/api/categories/${u.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sortOrder: u.sortOrder }),
        }),
      ),
    );
  }

  // ── CRUD ──────────────────────────────────────────────────────────────────

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form) return;

    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name,
        type: form.type,
        color: form.color,
        parentId: form.parentId || null,
      }),
    });

    if (!res.ok) {
      toast.error("Failed to create category");
      return;
    }
    const created: Category = await res.json();
    setCats((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
    setForm(null);
    startTransition(() => router.refresh());
    toast.success(`Category "${created.name}" created`);
  }

  async function handleDelete(id: string, name: string) {
    const ok = await confirm({
      title: "Delete category",
      description: `Delete "${name}"? Any transactions using it will become uncategorised.`,
      confirmLabel: "Delete",
    });
    if (!ok) return false;

    const res = await fetch(`/api/categories/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: "Delete failed" }));
      toast.error(error);
      return false;
    }
    setCats((prev) =>
      prev.map((c) => (c.parentId === id ? { ...c, parentId: null } : c)).filter((c) => c.id !== id)
    );
    startTransition(() => router.refresh());
    toast.success(`Deleted "${name}"`);
    return true;
  }

  /** Save edits collected by the dialog. Splits the category-shape fields
   * (PATCH /api/categories/[id]) from the tax-rule fields (PATCH
   * /api/settings, deep-merged) and runs them in parallel so the dialog
   * closes promptly. Returns true on success so the dialog can dismiss. */
  async function handleEditSave(
    id: string,
    catPatch: Partial<{
      name: string;
      color: string;
      parentId: string | null;
      transferKind: "none" | "internal" | "external";
      // undefined = don't touch. null OR [] clears all tags.
      tags: string[] | null;
      jointGroupId: string | null;
      jointSplit: number | null;
    }>,
    taxPatch: { workUsePct: number; bundledInWfh: boolean } | null,
  ): Promise<boolean> {
    const requests: Promise<Response>[] = [];
    if (Object.keys(catPatch).length > 0) {
      requests.push(
        fetch(`/api/categories/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(catPatch),
        }),
      );
    }
    if (taxPatch) {
      requests.push(
        fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taxConfig: { categoryRules: { [id]: taxPatch } } }),
        }),
      );
    }
    if (requests.length === 0) return true;

    const results = await Promise.all(requests);
    if (results.some((r) => !r.ok)) {
      toast.error("Failed to save category");
      return false;
    }

    if (Object.keys(catPatch).length > 0) {
      const updated: Category = await results[0].json();
      setCats((prev) => prev.map((c) => (c.id === id ? updated : c)));
    }
    if (taxPatch) {
      setTaxRules((prev) => ({ ...prev, [id]: taxPatch }));
    }
    startTransition(() => router.refresh());
    toast.success("Saved");
    return true;
  }

  function toggleCollapse(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const income = parents.filter((c) => c.type === "income");
  const expense = parents.filter((c) => c.type === "expense");

  // ── Render ────────────────────────────────────────────────────────────────

  function renderCategory(cat: Category, depth = 0) {
    const children = childrenOf(cat.id);
    const isCollapsed = collapsed.has(cat.id);
    const isDragging = dragId === cat.id;
    const isDropTarget = dragOverTarget === cat.id;
    const canDrop = dragId ? isValidDrop(dragId, cat.id) : false;
    const subtreeCount = txCounts[cat.id] ?? 0;
    const signedAmount = txAmounts[cat.id] ?? 0;
    const displayAmount = Math.abs(signedAmount);

    // Sibling-position context for the up/down reorder buttons.
    // Hide ↑ at the top and ↓ at the bottom of the group.
    const siblings = cat.parentId
      ? children // unused — cat is a parent here
      : null;
    void siblings;
    const sameLevel = sortSiblings(
      cats.filter((c) => c.parentId === cat.parentId && c.type === cat.type),
    );
    const siblingIdx = sameLevel.findIndex((s) => s.id === cat.id);
    const canMoveUp = siblingIdx > 0;
    const canMoveDown = siblingIdx >= 0 && siblingIdx < sameLevel.length - 1;

    return (
      <div key={cat.id}>
        <div
          draggable
          onDragStart={(e) => {
            setDragId(cat.id);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", cat.id);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDragOverTarget(null);
          }}
          {...(canDrop || isDropTarget ? dragOverHandlers(cat.id) : {
            onDragOver(e: React.DragEvent) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "none";
            },
            onDrop(e: React.DragEvent) { e.preventDefault(); },
          })}
          // Inline-style the grid because Safari kept dropping
          // `grid-template-columns` from Tailwind's arbitrary value (and
          // from named CSS classes too — observed pre-refactor). Inline
          // style is the only delivery channel that survives whatever
          // Safari is doing to multi-track templates with `minmax()`.
          style={{
            display: "grid",
            // 7 cols: drag handle | reorder ↑↓ | name | kind chip
            //         | amount / tx-count | edit
            // ↑↓ column is hover-visible (lg:opacity-0 lg:group-hover:opacity-100)
            gridTemplateColumns: "16px 1.25rem minmax(0, 1fr) 3rem 5rem 2rem",
            alignItems: "center",
            columnGap: "0.5rem",
          }}
          className={cn(
            "py-1.5 px-2 rounded-md group transition-colors",
            isDragging && "opacity-40",
            isDropTarget
              ? "bg-indigo-500/10 ring-1 ring-inset ring-indigo-400/50"
              : "hover:bg-muted/50",
            dragId && !isDragging && !canDrop && "cursor-not-allowed",
          )}
        >
          {/* Col 1: drag handle. Cosmetic only — the row itself is
              `draggable`, so any non-button area in the row initiates
              the drag. */}
          <span
            className="flex items-center justify-center text-muted-foreground/60 cursor-grab active:cursor-grabbing shrink-0"
            title="Drag to move (or drop another row onto this one to nest)"
          >
            <GripVertical className="h-4 w-4" />
          </span>

          {/* Col 2: ↑↓ reorder buttons. Hover-visible on desktop
              (lg:opacity-0 lg:group-hover:opacity-100 per AGENTS.md
              touch-fallback convention — touch viewports without
              :hover see them always). Each click swaps sortOrder
              with the adjacent sibling via the moveSibling helper. */}
          <span
            className="flex flex-col items-center justify-center -my-1 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
            // Inline style so the column has predictable height
            // and the two icons stack tightly without a flex gap.
            style={{ lineHeight: 0 }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void moveSibling(cat.id, "up");
              }}
              disabled={!canMoveUp}
              className={`${HIT_AREA_X} h-3.5 w-4 flex items-center justify-center text-muted-foreground/70 hover:text-foreground disabled:opacity-0 disabled:pointer-events-none`}
              aria-label={`Move ${cat.name} up`}
              title="Move up"
            >
              <ChevronUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void moveSibling(cat.id, "down");
              }}
              disabled={!canMoveDown}
              className={`${HIT_AREA_X} h-3.5 w-4 flex items-center justify-center text-muted-foreground/70 hover:text-foreground disabled:opacity-0 disabled:pointer-events-none`}
              aria-label={`Move ${cat.name} down`}
              title="Move down"
            >
              <ChevronDown className="h-3 w-3" />
            </button>
          </span>

          {/* Col 2: indent + chevron + dot + name (link). */}
          <div
            className="flex items-center gap-2 min-w-0"
            style={
              depth >= 1
                ? {
                    marginLeft: depth === 1 ? "0.25rem" : `${0.25 + 1.25 * (depth - 1)}rem`,
                    paddingLeft: "1.25rem",
                    borderLeft: "1px solid var(--border)",
                  }
                : undefined
            }
          >
            {children.length > 0 ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); toggleCollapse(cat.id); }}
                className={`${HIT_AREA} text-muted-foreground hover:text-foreground shrink-0`}
                aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${cat.name}`}
                aria-expanded={!isCollapsed}
              >
                {isCollapsed
                  ? <ChevronRight className="h-3 w-3" />
                  : <ChevronDown className="h-3 w-3" />}
              </button>
            ) : (
              <span className="w-3 shrink-0" />
            )}
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: cat.color }}
              title={
                cat.transferKind === "internal"
                  ? "Inner transfer category"
                  : cat.transferKind === "external"
                    ? "External payment category"
                    : undefined
              }
            />
            {subtreeCount > 0 ? (
              <Link
                href={`/transactions?categoryId=${cat.id}`}
                onClick={(e) => e.stopPropagation()}
                className="text-sm flex-1 min-w-0 truncate hover:underline hover:text-indigo-600 dark:hover:text-indigo-400"
                title={`Open transactions filtered to ${cat.name}`}
              >
                {cat.name}
              </Link>
            ) : (
              <span className="text-sm flex-1 min-w-0 truncate">
                {cat.name}
              </span>
            )}
            {/* Tiny kind chip beside the name — keeps the row scannable
                without resurrecting a full column. Suppressed for the
                default ("none") so 99% of rows stay quiet. */}
            {cat.transferKind === "internal" && (
              <span
                className="shrink-0 text-[9px] px-1 py-0 rounded bg-amber-500/15 text-amber-600"
                title="Inner transfer — excluded from cashflow"
              >
                ⇅
              </span>
            )}
            {cat.transferKind === "external" && (
              <span
                className="shrink-0 text-[9px] px-1 py-0 rounded bg-sky-500/15 text-sky-600"
                title="External payment — counted as expense"
              >
                $
              </span>
            )}
          </div>

          {/* Col 3: count (read-only value, never a link). */}
          <span
            className={cn(
              "text-[10px] tabular-nums text-right",
              subtreeCount === 0 ? "text-muted-foreground/30" : "text-muted-foreground",
            )}
            title={`${subtreeCount} transaction${subtreeCount !== 1 ? "s" : ""}`}
          >
            {subtreeCount}
          </span>

          {/* Col 4: |sum(amount)|. Refunds reduce the displayed magnitude. */}
          <span
            className={cn(
              "text-[10px] tabular-nums whitespace-nowrap text-right",
              displayAmount === 0 ? "text-muted-foreground/30" : "text-muted-foreground",
            )}
            title={signedAmount < 0 ? "Outflow total (all-time)" : "Inflow total (all-time)"}
          >
            {displayAmount > 0 ? formatAUDShort(displayAmount) : "—"}
          </span>

          {/* Col 5: single Edit button. Opens the dialog with everything
              else (rename, parent, colour, transfer kind, tax rules,
              delete) laid out with proper labels. */}
          <button
            onClick={(e) => { e.stopPropagation(); setEditingId(cat.id); }}
            className="text-muted-foreground/60 hover:text-foreground px-1 justify-self-end"
            title="Edit category"
            aria-label={`Edit ${cat.name}`}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>

        {!isCollapsed && children.map((child) => renderCategory(child, depth + 1))}
      </div>
    );
  }

  function SectionDropZone({ target, label }: { target: "income-root" | "expense-root"; label: string }) {
    const isOver = dragOverTarget === target;
    const canDrop = dragId ? isValidDrop(dragId, target) : false;
    return (
      <div
        {...dragOverHandlers(target)}
        className={cn(
          "text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 px-1 py-1 rounded transition-colors",
          isOver && canDrop && "bg-indigo-500/10 text-indigo-600 ring-1 ring-inset ring-indigo-400/50",
        )}
      >
        {label}
      </div>
    );
  }

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h2 className="font-medium">Categories</h2>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setForm(form ? null : { ...EMPTY_FORM })}
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          New Category
        </Button>
      </div>

      {/* Create form */}
      {form && (
        <form onSubmit={handleCreate} className="px-4 py-3 bg-muted/40 border-b space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Name *</Label>
              <Input
                autoFocus
                value={form.name}
                onChange={(e) => setForm((f) => f && { ...f, name: e.target.value })}
                placeholder="e.g. Insurance"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Type *</Label>
              <Select
                value={form.type}
                onValueChange={(v) => setForm((f) => f && { ...f, type: v as "income" | "expense" })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="expense">Expense</SelectItem>
                  <SelectItem value="income">Income</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Parent (optional)</Label>
              <CategoryDropdown
                value={form.parentId || null}
                onChange={(v) => setForm((f) => f && { ...f, parentId: v ?? "" })}
                categories={cats}
                typeFilter={form.type === "income" ? "income" : "expense"}
                maxDepth={1}
                uncategorisedLabel="Top-level"
                // Opening another Add-Category dialog from inside the
                // editor is recursive and confusing — keep this picker
                // strict-pick.
                allowCreate={false}
                triggerClassName="h-9 text-sm px-3 w-full"
                popoverClassName="w-[var(--anchor-width)] p-0 gap-0 overflow-hidden min-w-72"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Colour</Label>
              <div className="flex gap-1.5 flex-wrap pt-1">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm((f) => f && { ...f, color: c })}
                    className={cn(
                      "w-5 h-5 rounded-full border-2 transition-transform",
                      form.color === c ? "border-slate-800 scale-110" : "border-transparent"
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!form.name}>
              {form.parentId
                ? `Add subcategory under ${cats.find((c) => c.id === form.parentId)?.name ?? "parent"}`
                : "Add category"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      <div className="p-4 space-y-5">
        <div>
          <SectionDropZone target="income-root" label="Income" />
          {income.length === 0 && (
            <p className="text-xs text-muted-foreground pl-2">No income categories yet.</p>
          )}
          {income.map((c) => renderCategory(c))}
        </div>

        <div>
          <SectionDropZone target="expense-root" label="Expenses" />
          {expense.length === 0 && (
            <p className="text-xs text-muted-foreground pl-2">No expense categories yet.</p>
          )}
          {expense.map((c) => renderCategory(c))}
        </div>
      </div>

      {editingId && (() => {
        const editingCat = cats.find((c) => c.id === editingId);
        if (!editingCat) return null;
        return (
          <CategoryEditDialog
            // Re-mount when the editing target changes so local field state
            // re-initialises from the new category cleanly. Without the key,
            // switching from row A to row B would keep A's draft state.
            key={editingCat.id}
            cat={editingCat}
            cats={cats}
            taxRule={taxRules[editingCat.id]}
            catMeta={catMeta}
            childrenOf={childrenOf}
            parents={parents}
            isDescendantOf={isDescendantOf}
            onSave={(catPatch, taxPatch) =>
              handleEditSave(editingCat.id, catPatch, taxPatch)
            }
            onDelete={async () => {
              const ok = await handleDelete(editingCat.id, editingCat.name);
              if (ok) setEditingId(null);
            }}
            onClose={() => setEditingId(null)}
          />
        );
      })()}
    </div>
  );
}

// ── Edit dialog ─────────────────────────────────────────────────────────────

/** Single-category edit dialog. Collects all editable fields in one panel
 * — name, colour, parent, transfer kind, tax rule (work-use %, WFH bundle
 * for expense categories) — and the destructive Delete action. Save runs
 * two parallel PATCHes (category + tax-config) and closes on success. */
function CategoryEditDialog({
  cat,
  cats,
  taxRule,
  catMeta,
  childrenOf,
  parents,
  isDescendantOf,
  onSave,
  onDelete,
  onClose,
}: {
  cat: Category;
  cats: Category[];
  taxRule: { workUsePct: number; bundledInWfh: boolean } | undefined;
  catMeta: ReturnType<typeof buildCategoryMeta>["meta"];
  childrenOf: (id: string) => Category[];
  parents: Category[];
  isDescendantOf: (candidateId: string, ancestorId: string) => boolean;
  onSave: (
    catPatch: Partial<{
      name: string;
      color: string;
      parentId: string | null;
      transferKind: "none" | "internal" | "external";
      tags: string[] | null;
      jointGroupId: string | null;
      jointSplit: number | null;
    }>,
    taxPatch: { workUsePct: number; bundledInWfh: boolean } | null,
  ) => Promise<boolean>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const path = catMeta.get(cat.id)?.path ?? [cat.name];
  const auto = classifyCategoryDefault(path);
  const initialWorkUsePct = taxRule?.workUsePct ?? auto.defaultPct;
  const initialBundledInWfh = taxRule?.bundledInWfh ?? auto.bundledInWfh;

  const [name, setName] = useState(cat.name);
  const [color, setColor] = useState(cat.color);
  const [parentId, setParentId] = useState(cat.parentId ?? "");
  const [transferKind, setTransferKind] = useState<"none" | "internal" | "external">(cat.transferKind);
  const [workUsePct, setWorkUsePct] = useState<number>(initialWorkUsePct);
  const [bundledInWfh, setBundledInWfh] = useState<boolean>(initialBundledInWfh);
  const [tags, setTags] = useState<string[]>(cat.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [jointGroupId, setJointGroupId] = useState(cat.jointGroupId ?? "");
  const [jointSplit, setJointSplit] = useState(cat.jointSplit ? String(cat.jointSplit) : "");
  const { data: jointGroups = [] } = useSwrJson<{ id: string; name: string; defaultSplit: number }[]>(
    "/api/joint-groups",
  );
  // Nearest ancestor with a default — shown as the inherited value.
  const inheritedJoint = (() => {
    let cur = cat.parentId ? cats.find((c) => c.id === cat.parentId) : undefined;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      const g = cur.jointGroupId ? jointGroups.find((x) => x.id === cur!.jointGroupId) : undefined;
      if (g) return { from: cur.name, name: g.name, split: cur.jointSplit ?? g.defaultSplit };
      cur = cur.parentId ? cats.find((c) => c.id === cur!.parentId) : undefined;
    }
    return null;
  })();
  const [saving, setSaving] = useState(false);
  // Autocomplete: every non-empty tag on any other cat (case-preserving,
  // deduped). Used for the Enter / comma-commit path so operators can
  // hit an existing tag without re-typing case.
  const allTagsSuggestion = (() => {
    const set = new Set<string>();
    for (const c of cats) for (const t of c.tags ?? []) if (t.trim()) set.add(t);
    return [...set].sort((a, b) => a.localeCompare(b));
  })();

  function addTag(raw: string) {
    const t = raw.trim();
    if (!t) return;
    // Case-insensitive collision check against the current set; keeps
    // the case the user typed if new, else silent no-op.
    if (tags.some((x) => x.toLowerCase() === t.toLowerCase())) return;
    setTags((prev) => [...prev, t]);
    setTagInput("");
  }
  function removeTag(t: string) {
    setTags((prev) => prev.filter((x) => x !== t));
  }
  function handleTagKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Enter or comma commit; Backspace on empty input removes the last chip.
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag(tagInput);
    } else if (e.key === "Backspace" && tagInput === "" && tags.length > 0) {
      e.preventDefault();
      setTags((prev) => prev.slice(0, -1));
    }
  }

  const isExpense = cat.type === "expense";

  // Valid-parent filter: same type, not the category itself, not a
  // descendant (cycle-prevention). The depth check matches the drag-drop
  // validator: target depth + dragged subtree depth must stay ≤ 2.
  function descendantDepth(id: string): number {
    const kids = cats.filter((c) => c.parentId === id);
    if (kids.length === 0) return 0;
    return 1 + Math.max(...kids.map((k) => descendantDepth(k.id)));
  }
  const myDepth = descendantDepth(cat.id);
  // The CategoryDropdown enforces the same-type, exclude-self,
  // exclude-descendants and max-depth rules via its
  // typeFilter / excludeIds / maxDepth props. No standalone helper
  // needed; everything that consumed `parentOptions` / `isValidParent`
  // is now in the dropdown.

  async function handleSave() {
    setSaving(true);
    // Any lingering input in the tag field gets committed on save so
    // the operator doesn't have to press Enter first.
    const finalTags = tagInput.trim()
      ? tags.some((x) => x.toLowerCase() === tagInput.trim().toLowerCase())
        ? tags
        : [...tags, tagInput.trim()]
      : tags;

    const catPatch: Parameters<typeof onSave>[0] = {};
    if (name.trim() && name.trim() !== cat.name) catPatch.name = name.trim();
    if (color !== cat.color) catPatch.color = color;
    if ((parentId || null) !== (cat.parentId ?? null)) {
      catPatch.parentId = parentId || null;
    }
    if (transferKind !== cat.transferKind) catPatch.transferKind = transferKind;
    const nextJointGroup = jointGroupId || null;
    const splitNum = jointSplit.trim() ? Number(jointSplit) : null;
    if (splitNum !== null && (!Number.isInteger(splitNum) || splitNum < 2 || splitNum > MAX_JOINT_SPLIT)) {
      toast.error(`Joint split must be a whole number from 2 to ${MAX_JOINT_SPLIT}`);
      setSaving(false);
      return;
    }
    const nextJointSplit = nextJointGroup ? splitNum : null;
    if (nextJointGroup !== (cat.jointGroupId ?? null)) catPatch.jointGroupId = nextJointGroup;
    if (nextJointSplit !== (cat.jointSplit ?? null)) catPatch.jointSplit = nextJointSplit;
    // Send tags when the set changed (deep-compare on the string
    // arrays — order matters at the wire level, so we sort before
    // comparing). Empty final set + previously empty = no-op; empty
    // final + previous non-empty sends `null` to clear.
    const prevSorted = [...(cat.tags ?? [])].sort();
    const nextSorted = [...finalTags].sort();
    const changed =
      prevSorted.length !== nextSorted.length ||
      prevSorted.some((v, i) => v !== nextSorted[i]);
    if (changed) {
      catPatch.tags = finalTags.length > 0 ? finalTags : null;
    }

    let taxPatch: Parameters<typeof onSave>[1] = null;
    if (
      isExpense &&
      (workUsePct !== initialWorkUsePct || bundledInWfh !== initialBundledInWfh)
    ) {
      taxPatch = {
        workUsePct: Math.max(0, Math.min(100, workUsePct)),
        bundledInWfh,
      };
    }

    const ok = await onSave(catPatch, taxPatch);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit category</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="cat-name">Name</Label>
            <Input
              id="cat-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <Label>Parent</Label>
            <CategoryDropdown
              value={parentId || null}
              onChange={(v) => setParentId(v ?? "")}
              categories={cats}
              typeFilter={cat.type === "income" ? "income" : "expense"}
              // Exclude the cat itself + its subtree; excludeDescendants
              // covers the "candidate isn't a descendant of cat" rule.
              excludeIds={[cat.id]}
              // Tree-depth ceiling is 2 (three-level tree). Re-parenting
              // a cat whose subtree depth is `myDepth` means the deepest
              // descendant lands at `candidate.depth + 1 + myDepth`,
              // which must stay ≤ 2 — so candidate.depth ≤ 1 - myDepth.
              maxDepth={1 - myDepth}
              uncategorisedLabel="Top-level"
              // Mirrors the New-Category form above — strict-pick only.
              allowCreate={false}
              triggerClassName="h-9 text-sm px-3 w-full"
              popoverClassName="w-[var(--anchor-width)] p-0 gap-0 overflow-hidden min-w-72"
            />
            <p className="text-[11px] text-muted-foreground">
              {cat.type === "income" ? "Income" : "Expense"} category — only same-type parents are valid. Max nesting depth is 3.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>Colour</Label>
            <div className="flex gap-1.5 flex-wrap">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={cn(
                    "w-6 h-6 rounded-full border-2 transition-transform",
                    color === c
                      ? "border-foreground scale-110"
                      : "border-transparent",
                  )}
                  style={{ backgroundColor: c }}
                  aria-label={`Colour ${c}`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cat-tags">Tags</Label>
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0">
              {tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs"
                >
                  #{t}
                  <button
                    type="button"
                    onClick={() => removeTag(t)}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={`Remove tag ${t}`}
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                id="cat-tags"
                list="cat-tags-suggestions"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleTagKeyDown}
                onBlur={() => addTag(tagInput)}
                placeholder={tags.length === 0 ? "Add a tag…" : ""}
                className="flex-1 min-w-24 border-0 bg-transparent p-0 text-sm outline-none placeholder:text-muted-foreground"
              />
              <datalist id="cat-tags-suggestions">
                {allTagsSuggestion
                  .filter((t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase()))
                  .map((t) => (
                    <option key={t} value={t} />
                  ))}
              </datalist>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Attaches this category to a cross-cutting group (e.g. a property or person). Each tag appears as a virtual row below the main Cashflow report. Enter or comma to add.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>Transfer kind</Label>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                {
                  v: "none" as const,
                  label: "Regular",
                  hint: "Default — counts in cashflow as income or expense.",
                },
                {
                  v: "internal" as const,
                  label: "Inner transfer",
                  hint: "Between accounts you own (Checking → Savings). Excluded from cashflow rollups.",
                },
                {
                  v: "external" as const,
                  label: "External payment",
                  hint: "Payment to an untracked debt (external loan / CC). Counts as an expense.",
                },
              ]).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setTransferKind(opt.v)}
                  className={cn(
                    "text-xs px-2 py-1.5 rounded-md border transition-colors text-left",
                    transferKind === opt.v
                      ? opt.v === "internal"
                        ? "border-amber-400/60 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : opt.v === "external"
                          ? "border-sky-400/60 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                          : "border-foreground/40 bg-muted text-foreground"
                      : "border-border text-muted-foreground hover:bg-muted/60",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {transferKind === "internal"
                ? "Money moves between your own accounts. Excluded from income/expense rollups; only affects balance."
                : transferKind === "external"
                  ? "Payment to a debt you don't track here. Counted as an expense in cashflow."
                  : "Regular income/expense category."}
            </p>
          </div>

          {jointGroups.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="cat-joint">Default joint group</Label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="cat-joint"
                  value={jointGroupId}
                  onChange={(e) => setJointGroupId(e.target.value)}
                  className="h-8 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                >
                  <option value="">
                    {inheritedJoint ? `Inherit: ${inheritedJoint.name} (1/${inheritedJoint.split})` : "None"}
                  </option>
                  {jointGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                {jointGroupId && (
                  <label className="flex items-center gap-1 text-xs text-muted-foreground">
                    split
                    <Input
                      type="number"
                      min={2}
                      max={MAX_JOINT_SPLIT}
                      value={jointSplit}
                      placeholder={String(jointGroups.find((g) => g.id === jointGroupId)?.defaultSplit ?? 2)}
                      onChange={(e) => setJointSplit(e.target.value)}
                      aria-label="Default joint split"
                      className="h-8 w-16"
                    />
                    ways
                  </label>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {inheritedJoint && !jointGroupId
                  ? `Inherited from ${inheritedJoint.from}. `
                  : ""}
                Transactions in this category and its subcategories count as joint, past and future, unless a
                transaction sets its own joint group or is marked not joint.
              </p>
            </div>
          )}

          {isExpense && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="cat-work-pct">Work-use %</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="cat-work-pct"
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={workUsePct}
                    onChange={(e) => {
                      const n = parseFloat(e.target.value);
                      setWorkUsePct(Number.isNaN(n) ? 0 : n);
                    }}
                    className="w-24"
                  />
                  <span className="text-xs text-muted-foreground">% claimable in the tax report</span>
                </div>
                {!taxRule && (
                  <p className="text-[11px] text-muted-foreground">
                    Default {auto.defaultPct}% (auto-classified from category path).
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 py-1">
                <div className="min-w-0">
                  <Label htmlFor="cat-wfh-bundle">Bundled in WFH</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Counts under the WFH fixed-rate hourly claim (utilities, internet, phone) instead of as a discrete deduction.
                  </p>
                </div>
                <Switch
                  id="cat-wfh-bundle"
                  checked={bundledInWfh}
                  onCheckedChange={setBundledInWfh}
                />
              </div>
            </>
          )}
        </div>

        <DialogFooter className="sm:justify-between gap-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={onDelete}
            disabled={saving}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" />
            Delete
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={handleSave} disabled={saving || !name.trim()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
