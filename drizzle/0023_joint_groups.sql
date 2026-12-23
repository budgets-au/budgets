-- Joint expenses / income (0.369). A named group of people sharing costs,
-- and per-transaction membership + split count. Reports keep the full
-- amount in the main totals and show the operator's share (amount ÷
-- joint_split) in per-group joint rows. Deleting a group un-marks its
-- transactions (ON DELETE SET NULL); amounts are untouched.
CREATE TABLE joint_groups (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  default_split INTEGER DEFAULT 2 NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX joint_groups_name_unique ON joint_groups (name);
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN joint_group_id TEXT REFERENCES joint_groups(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN joint_split INTEGER;
--> statement-breakpoint
CREATE INDEX transactions_joint_group_idx ON transactions (joint_group_id);
