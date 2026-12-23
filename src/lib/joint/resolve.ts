import { eq } from "drizzle-orm";
import { db } from "@/db";
import { categories, jointGroups } from "@/db/schema";
import { buildCategoryJointDefaults, type CategoryJointDefault, type JointGroupInfo } from "./effective";
import type { JointPatch } from "./schema";

/** Turn a joint patch into column values:
 *   null              → clear the transaction's own setting (inherit the category default)
 *   "none"            → explicitly not joint
 *   { groupId, split? } → this group; a missing split uses the group's default
 *  Returns null when the group doesn't exist. */
export async function resolveJointColumns(
  joint: JointPatch,
): Promise<{ jointGroupId: string | null; jointSplit: number | null; jointOptOut: boolean | null } | null> {
  if (joint === null) return { jointGroupId: null, jointSplit: null, jointOptOut: null };
  if (joint === "none") return { jointGroupId: null, jointSplit: null, jointOptOut: true };
  const [group] = await db
    .select({ defaultSplit: jointGroups.defaultSplit })
    .from(jointGroups)
    .where(eq(jointGroups.id, joint.groupId))
    .limit(1);
  if (!group) return null;
  return { jointGroupId: joint.groupId, jointSplit: joint.split ?? group.defaultSplit, jointOptOut: null };
}

/** Every group plus each category's effective default (ancestors included). */
export async function loadJointContext(): Promise<{
  groups: Map<string, JointGroupInfo>;
  defaults: Map<string, CategoryJointDefault>;
}> {
  const groupRows = await db
    .select({ id: jointGroups.id, name: jointGroups.name, defaultSplit: jointGroups.defaultSplit })
    .from(jointGroups);
  if (groupRows.length === 0) return { groups: new Map(), defaults: new Map() };
  const catRows = await db
    .select({
      id: categories.id,
      parentId: categories.parentId,
      jointGroupId: categories.jointGroupId,
      jointSplit: categories.jointSplit,
    })
    .from(categories);
  return {
    groups: new Map(groupRows.map((g) => [g.id, g])),
    defaults: buildCategoryJointDefaults(catRows, groupRows),
  };
}
