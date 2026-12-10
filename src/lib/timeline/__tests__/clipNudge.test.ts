import { describe, expect, it } from "vitest";
import {
  resolveNudgedSelection,
  resolveNudgedStartTime,
} from "../clipNudge";

const clip = (
  id: string,
  startTime: number,
  duration: number,
  trackId = "video-1",
) => ({ id, trackId, startTime, duration });

describe("clip nudge placement", () => {
  it("keeps a single clip inside the timeline and out of its neighbours", () => {
    const clips = [clip("left", 0, 2), clip("active", 3, 2), clip("right", 6, 2)];

    expect(resolveNudgedStartTime(clips[1], clips, -10)).toBe(2);
    expect(resolveNudgedStartTime(clips[1], clips, 10)).toBe(4);
    expect(resolveNudgedStartTime(clips[1], clips, -1)).toBe(2);
  });

  it("moves multi-selection as a rigid group and preserves one history target per clip", () => {
    const clips = [
      clip("left", 0, 1),
      clip("selected-a", 2, 1),
      clip("selected-b", 4, 2),
      clip("right", 7, 1),
    ];

    const positions = resolveNudgedSelection(
      clips,
      ["selected-a", "selected-b"],
      10,
    );

    expect(positions.get("selected-a")).toBe(3);
    expect(positions.get("selected-b")).toBe(5);
    expect(positions.get("left")).toBeUndefined();
  });

  it("does not create a backwards move when the current selection is already touching a neighbour", () => {
    const clips = [clip("active", 2, 2), clip("right", 4, 2)];
    const positions = resolveNudgedSelection(clips, ["active"], 1);

    expect(positions.get("active")).toBe(2);
  });
});

