/** Pure joint-inheritance rules, shared by the transactions list and the
 *  cashflow report. Precedence for a transaction:
 *    1. joint_opt_out → not joint
 *    2. its own joint group (+ its own split)
 *    3. the nearest category ancestor with a default group
 *       (category split, else the group's default split)
 */

export interface JointGroupInfo {
  id: string;
  name: string;
  defaultSplit: number;
}

export interface CategoryJointInput {
  id: string;
  parentId: string | null;
  jointGroupId: string | null;
  jointSplit: number | null;
}

export interface CategoryJointDefault {
  groupId: string;
  groupName: string;
  split: number;
  /** The category the default was set on (self or an ancestor). */
  fromCategoryId: string;
}

export type JointSource = "transaction" | "category" | null;

export interface EffectiveJoint {
  groupId: string | null;
  groupName: string | null;
  split: number | null;
  source: JointSource;
}

/** categoryId → its effective default (walking up parents). */
export function buildCategoryJointDefaults(
  categories: CategoryJointInput[],
  groups: JointGroupInfo[],
): Map<string, CategoryJointDefault> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const out = new Map<string, CategoryJointDefault>();
  for (const start of categories) {
    let cur: CategoryJointInput | undefined = start;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      const g = cur.jointGroupId ? groupById.get(cur.jointGroupId) : undefined;
      if (g) {
        out.set(start.id, {
          groupId: g.id,
          groupName: g.name,
          split: cur.jointSplit && cur.jointSplit >= 2 ? cur.jointSplit : g.defaultSplit,
          fromCategoryId: cur.id,
        });
        break;
      }
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return out;
}

export function effectiveJoint(
  t: { jointGroupId: string | null; jointSplit: number | null; jointOptOut: boolean | null; categoryId: string | null },
  defaults: Map<string, CategoryJointDefault>,
  groups: Map<string, JointGroupInfo>,
): EffectiveJoint {
  if (t.jointOptOut) return { groupId: null, groupName: null, split: null, source: null };
  if (t.jointGroupId) {
    const g = groups.get(t.jointGroupId);
    if (g) {
      return {
        groupId: g.id,
        groupName: g.name,
        split: t.jointSplit && t.jointSplit >= 2 ? t.jointSplit : g.defaultSplit,
        source: "transaction",
      };
    }
  }
  const d = t.categoryId ? defaults.get(t.categoryId) : undefined;
  if (d) return { groupId: d.groupId, groupName: d.groupName, split: d.split, source: "category" };
  return { groupId: null, groupName: null, split: null, source: null };
}
