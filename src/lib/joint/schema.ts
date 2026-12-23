import { z } from "zod";

export const MAX_JOINT_SPLIT = 50;

export const jointGroupSchema = z.object({
  name: z.string().trim().min(1).max(60),
  defaultSplit: z.number().int().min(2).max(MAX_JOINT_SPLIT),
});

/** Joint fields on a transaction update: a group id (null = not joint) and
 *  an optional split; when omitted the group's default split is used. */
export const jointPatchSchema = z
  .object({
    groupId: z.string().uuid(),
    split: z.number().int().min(2).max(MAX_JOINT_SPLIT).optional(),
  })
  .nullable();
