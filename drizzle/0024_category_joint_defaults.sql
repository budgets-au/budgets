-- Category default joint groups (0.370). Transactions inherit the nearest
-- category ancestor's default at read time unless they set their own joint
-- group or opt out (joint_opt_out = 1). Nullable, no defaults: nothing to
-- backfill and no extra bound values on bulk inserts.
ALTER TABLE categories ADD COLUMN joint_group_id TEXT REFERENCES joint_groups(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE categories ADD COLUMN joint_split INTEGER;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN joint_opt_out INTEGER;
