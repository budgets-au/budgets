import { z } from "zod";

export const MAX_JOINT_SPLIT = 50;

export const jointGroupSchema = z.object({
  name: z.string().trim().min(1).max(60),
  defaultSplit: z.number().int().min(2).max(MAX_JOINT_SPLIT),
});

export const jointSplitSchema = z.number().int().min(2).max(MAX_JOINT_SPLIT);

/** Joint fields on a transaction update:
 *   null → no own setting (inherits the category default, if any)
 *   "none" → explicitly not joint
 *   { groupId, split? } → this group; split defaults to the group's */
export const jointPatchSchema = z.union([
  z.object({ groupId: z.string().uuid(), split: jointSplitSchema.optional() }),
  z.literal("none"),
  z.null(),
]);

export type JointPatch = z.infer<typeof jointPatchSchema>;
