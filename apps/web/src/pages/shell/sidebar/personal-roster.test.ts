import { expect, it } from "vitest";
import { arrange } from "./personal-roster";

it("overlays personal pins and order without changing shared bots or restoring deleted bots", () => {
  const bots = [
    { id: "a", pinned: false },
    { id: "b", pinned: false },
    { id: "c", pinned: false },
  ];
  const result = arrange(bots, { order: ["deleted", "b", "a"], pins: { b: true } });
  expect(result.map((b) => b.id)).toEqual(["b", "a", "c"]);
  expect(result[0]?.pinned).toBe(true);
  expect(bots.map((b) => b.id)).toEqual(["a", "b", "c"]);
  expect(bots[1]?.pinned).toBe(false);
});
