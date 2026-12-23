import { describe, expect, it } from "vitest";
import { buildCategoryJointDefaults, effectiveJoint } from "./effective";

const groups = [
  { id: "house", name: "Share house", defaultSplit: 4 },
  { id: "biz", name: "Partnership", defaultSplit: 2 },
];
const groupMap = new Map(groups.map((g) => [g.id, g]));
const cats = [
  { id: "household", parentId: null, jointGroupId: "house", jointSplit: null },
  { id: "utilities", parentId: "household", jointGroupId: null, jointSplit: null },
  { id: "gas", parentId: "utilities", jointGroupId: null, jointSplit: null },
  { id: "internet", parentId: "utilities", jointGroupId: "biz", jointSplit: 3 },
  { id: "food", parentId: null, jointGroupId: null, jointSplit: null },
];
const defaults = buildCategoryJointDefaults(cats, groups);
const txn = (o: Partial<Parameters<typeof effectiveJoint>[0]>) =>
  effectiveJoint({ jointGroupId: null, jointSplit: null, jointOptOut: null, categoryId: null, ...o }, defaults, groupMap);

describe("joint inheritance", () => {
  it("inherits the nearest ancestor's default with the group's split", () => {
    expect(defaults.get("gas")).toEqual({ groupId: "house", groupName: "Share house", split: 4, fromCategoryId: "household" });
    expect(txn({ categoryId: "gas" })).toEqual({ groupId: "house", groupName: "Share house", split: 4, source: "category" });
  });

  it("a closer category default (with its own split) wins over an ancestor's", () => {
    expect(txn({ categoryId: "internet" })).toMatchObject({ groupId: "biz", split: 3, source: "category" });
  });

  it("the transaction's own group beats the category default", () => {
    expect(txn({ categoryId: "gas", jointGroupId: "biz", jointSplit: 5 })).toMatchObject({ groupId: "biz", split: 5, source: "transaction" });
    expect(txn({ categoryId: "gas", jointGroupId: "biz" })).toMatchObject({ split: 2 });
  });

  it("opt-out beats everything; no default means not joint", () => {
    expect(txn({ categoryId: "gas", jointOptOut: true }).groupId).toBeNull();
    expect(txn({ categoryId: "food" }).source).toBeNull();
    expect(txn({ categoryId: null }).source).toBeNull();
  });

  it("survives a parent cycle without looping", () => {
    const loop = buildCategoryJointDefaults(
      [
        { id: "a", parentId: "b", jointGroupId: null, jointSplit: null },
        { id: "b", parentId: "a", jointGroupId: null, jointSplit: null },
      ],
      groups,
    );
    expect(loop.size).toBe(0);
  });
});
