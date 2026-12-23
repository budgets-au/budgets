import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { jointGroups, transactions } from "@/db/schema";
import { withAuthAndId } from "@/lib/api/route-guards";
import { parseJsonBody } from "@/lib/api/parse-body";
import { jointGroupSchema } from "@/lib/joint/schema";

/** PATCH /api/joint-groups/[id] — rename / change the default split.
 *  Existing transactions keep their own split count. */
export const PATCH = withAuthAndId(async (id, request) => {
  const parsed = await parseJsonBody(request, jointGroupSchema.partial());
  if (!parsed.ok) return parsed.response;
  try {
    const [row] = await db
      .update(jointGroups)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(jointGroups.id, id))
      .returning();
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(row);
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) {
      return NextResponse.json({ error: "A joint group with that name already exists." }, { status: 409 });
    }
    throw e;
  }
});

/** DELETE /api/joint-groups/[id] — transactions in the group become
 *  non-joint (FK ON DELETE SET NULL); their split count is cleared too. */
export const DELETE = withAuthAndId(async (id) => {
  const deleted = db.transaction((tx) => {
    tx.run(
      sql`UPDATE ${transactions} SET joint_group_id = NULL, joint_split = NULL WHERE ${transactions.jointGroupId} = ${id}`,
    );
    return tx.delete(jointGroups).where(eq(jointGroups.id, id)).returning({ id: jointGroups.id }).all();
  });
  if (deleted.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
});

