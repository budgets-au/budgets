import { eq } from "drizzle-orm";
import { db } from "@/db";
import { jointGroups } from "@/db/schema";

/** Turn a `{ groupId, split? }` joint patch into column values. `null`
 *  clears both; a missing split falls back to the group's default.
 *  Returns null when the group doesn't exist. */
export async function resolveJointColumns(
  joint: { groupId: string; split?: number } | null,
): Promise<{ jointGroupId: string | null; jointSplit: number | null } | null> {
  if (joint === null) return { jointGroupId: null, jointSplit: null };
  const [group] = await db
    .select({ defaultSplit: jointGroups.defaultSplit })
    .from(jointGroups)
    .where(eq(jointGroups.id, joint.groupId))
    .limit(1);
  if (!group) return null;
  return { jointGroupId: joint.groupId, jointSplit: joint.split ?? group.defaultSplit };
}
