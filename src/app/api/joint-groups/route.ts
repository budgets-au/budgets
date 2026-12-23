import { NextResponse } from "next/server";
import { asc, sql } from "drizzle-orm";
import { db } from "@/db";
import { jointGroups } from "@/db/schema";
import { withAuth } from "@/lib/api/route-guards";
import { parseJsonBody } from "@/lib/api/parse-body";
import { jointGroupSchema } from "@/lib/joint/schema";

/** GET /api/joint-groups — every group with how many transactions set it
 *  directly and how many categories use it as their default. */
export const GET = withAuth(async () => {
  const rows = await db
    .select({
      id: jointGroups.id,
      name: jointGroups.name,
      defaultSplit: jointGroups.defaultSplit,
      // Raw, table-qualified names: in a single-table select drizzle
      // renders column refs unqualified, so `${transactions.jointGroupId} =
      // ${jointGroups.id}` became `"joint_group_id" = "id"` and always
      // compared the subquery row with itself (counts stuck at 0).
      transactionCount: sql<number>`(SELECT COUNT(*) FROM transactions t WHERE t.joint_group_id = joint_groups.id)`,
      categoryCount: sql<number>`(SELECT COUNT(*) FROM categories c WHERE c.joint_group_id = joint_groups.id)`,
    })
    .from(jointGroups)
    .orderBy(asc(jointGroups.name));
  return NextResponse.json(rows);
});

/** POST /api/joint-groups — create a group (e.g. "Share house", 4 people). */
export const POST = withAuth(async (request) => {
  const parsed = await parseJsonBody(request, jointGroupSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const [row] = await db.insert(jointGroups).values(parsed.data).returning();
    return NextResponse.json(row, { status: 201 });
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) {
      return NextResponse.json({ error: "A joint group with that name already exists." }, { status: 409 });
    }
    throw e;
  }
});
