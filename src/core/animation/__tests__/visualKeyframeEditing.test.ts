import { describe, expect, it } from "vitest";
import { evaluateVisualPropertyKeyframes } from "@/core/evaluation/animation";
import { SplitClipCommand } from "@/core/history/commands/SplitClipCommand";
import { TimelineTrimCommand } from "@/core/history/commands/TimelineTrimCommand";
import { TransformClipCommand } from "@/core/history/commands/TransformCommand";
import {
  deleteVisualKeyframeAtTime,
  retimeVisualKeyframeAtTime,
  upsertVisualKeyframe,
} from "../visualKeyframeOps";
import { toRustProject, validateAndMigrateProjectPayload } from "@/types/serialization";
import type { Clip, Project, Track, VisualPropertyKeyframe } from "@/types";

const track: Track = {
  id: "track-visual-kf",
  type: "video",
  name: "Video",
  muted: false,
  locked: false,
  visible: true,
  height: 64,
};

const makeClip = (): Clip => ({
  id: "clip-visual-kf",
  kind: "video",
  trackId: track.id,
  mediaId: "media-visual-kf",
  startTime: 5,
  duration: 4,
  trimIn: 0,
  trimOut: 4,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  opacity: 1,
  rotation: 0,
});

const xTrack: VisualPropertyKeyframe[] = [
  { id: "x-0", time: 0, value: 0, easing: "linear" },
  { id: "x-2", time: 2, value: 500, easing: "linear" },
];

describe("visual keyframe editing workflow", () => {
  it("creates a keyframe and updates the existing point without duplicates", () => {
    const created = upsertVisualKeyframe([], 1, 120, 4, { idFactory: () => "x-1" });
    const updated = upsertVisualKeyframe(created, 1.04, 180, 4, { idFactory: () => "unused" });

    expect(updated).toHaveLength(1);
    expect(updated[0]).toMatchObject({ id: "x-1", time: 1, value: 180 });
  });

  it("deletes the current keyframe at the playhead", () => {
    expect(deleteVisualKeyframeAtTime(xTrack, 2.03)).toEqual([xTrack[0]]);
  });

  it("interpolates between two visual keyframes", () => {
    expect(evaluateVisualPropertyKeyframes(xTrack, 1, 0)).toBe(250);
  });

  it("uses the existing easing evaluator for non-linear interpolation", () => {
    const eased: VisualPropertyKeyframe[] = [
      { id: "x-0", time: 0, value: 0, easing: "easeIn" },
      { id: "x-2", time: 2, value: 100, easing: "easeIn" },
    ];
    const value = evaluateVisualPropertyKeyframes(eased, 1, 0);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(50);
  });

  it("moves a keyframe with clipping and useful snapping", () => {
    const moved = retimeVisualKeyframeAtTime(xTrack, 2, 1.97, 4, {
      snapToTimes: [2],
      snapThreshold: 0.05,
    });
    expect(moved.find((keyframe) => keyframe.id === "x-2")?.time).toBe(2);
  });

  it("undoes and redoes a keyframe edit through TransformClipCommand", () => {
    const before = makeClip();
    const after = { ...before, visualKeyframes: { x: upsertVisualKeyframe([], 1, 250, 4, { idFactory: () => "x-1" }) } };
    const command = new TransformClipCommand(
      before.id,
      { visualKeyframes: before.visualKeyframes },
      { visualKeyframes: after.visualKeyframes },
      { before, after },
    );
    const applied = command.apply({ clips: [before], epoch: 0 });
    expect(applied.clips[0].visualKeyframes?.x?.[0].value).toBe(250);
    const undone = command.invert().apply(applied);
    expect(undone.clips[0].visualKeyframes).toBeUndefined();
    const redone = command.apply(undone);
    expect(redone.clips[0].visualKeyframes?.x?.[0].value).toBe(250);
  });

  it("moves a clip without changing clip-relative keyframe timing", () => {
    const before = { ...makeClip(), visualKeyframes: { x: xTrack } };
    const after = { ...before, startTime: 12 };
    const moved = new TransformClipCommand(before.id, { startTime: 12 }, { startTime: 12 }, { before, after })
      .apply({ clips: [before], epoch: 0 }).clips[0];
    expect(moved.startTime).toBe(12);
    expect(moved.visualKeyframes?.x?.map((keyframe) => keyframe.time)).toEqual([0, 2]);
  });

  it("trims a clip while preserving relative visual keyframe timing", () => {
    const before = { ...makeClip(), visualKeyframes: { x: xTrack } };
    const after = { ...before, duration: 3, trimOut: 3 };
    const trimmed = new TimelineTrimCommand([before], [after], [], []).apply({
      clips: [before],
      gaps: [],
      epoch: 0,
    });
    expect(trimmed.clips[0].visualKeyframes?.x).toEqual(xTrack);
  });

  it("partitions relative keyframes when a clip is split", () => {
    const clip = { ...makeClip(), startTime: 0, trimOut: 4, visualKeyframes: { x: xTrack } };
    const command = new SplitClipCommand(clip.id, 1, 30, clip);
    const result = command.apply({ clips: [clip], epoch: 0 });
    const left = result.clips.find((candidate) => candidate.id === command.getLeftClipId())!;
    const right = result.clips.find((candidate) => candidate.id === command.getRightClipId())!;

    expect(left.visualKeyframes?.x?.[left.visualKeyframes.x.length - 1]).toMatchObject({ time: 1, value: 250 });
    expect(right.visualKeyframes?.x?.[0]).toMatchObject({ time: 0, value: 250 });
    expect(right.visualKeyframes?.x?.[right.visualKeyframes.x.length - 1]).toMatchObject({ time: 1, value: 500 });
  });

  it("preserves keyframes through project save and reopen", () => {
    const clip = { ...makeClip(), visualKeyframes: { x: xTrack } };
    const project: Project = {
      id: "project-visual-kf",
      name: "Visual Keyframes",
      createdAt: 1,
      updatedAt: 1,
      aspectRatio: "16:9",
      canvasWidth: 1920,
      canvasHeight: 1080,
      frameRate: 30,
      duration: 9,
    };
    const saved = toRustProject(project, {
      tracks: [track],
      clips: [clip],
      mediaAssets: [],
      transitions: [],
      gaps: [],
      mainVideoTrackId: track.id,
      updateModifiedTime: false,
    });
    const reopened = validateAndMigrateProjectPayload(saved);
    expect(reopened.clips[0].visualKeyframes?.x).toEqual(xTrack);
  });
});
