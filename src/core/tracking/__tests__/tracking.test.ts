import { describe, expect, it, beforeEach } from "vitest";
import { analyzeTracking, type TrackingAnalysisAdapter } from "../trackingAnalysis";
import { attachTrackingToClip, detachTrackingFromClip, evaluateTracking, hasEquivalentTrackingResult } from "../trackingOps";
import { fromRustProject, toRustProject, validateAndMigrateProjectPayload } from "@/types/serialization";
import { TrackingSnapshotCommand } from "@/core/history/commands/TrackingCommands";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import type { Clip, Project, TrackingResult } from "@/types";

function trackingResult(overrides: Partial<TrackingResult> = {}): TrackingResult {
  return {
    id: "tracking-1",
    version: 1,
    mode: "face",
    sourceClipId: "video-1",
    sourceAssetId: "asset-1",
    duration: 2,
    samples: [
      { time: 0, x: 0.2, y: 0.3, width: 0.2, height: 0.2, confidence: 0.9, valid: true },
      { time: 1, x: 0.6, y: 0.5, width: 0.2, height: 0.2, confidence: 0.8, valid: true },
      { time: 2, x: 0.8, y: 0.7, width: 0.2, height: 0.2, confidence: 0.7, valid: true },
    ],
    status: "complete",
    backend: "native-mediapipe-face",
    backendVersion: "test",
    createdAt: 1,
    fingerprint: "fingerprint-1",
    ...overrides,
  };
}

function clip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: "text-1",
    kind: "text",
    trackId: "text-track",
    mediaId: "text-asset",
    startTime: 0,
    duration: 2,
    trimIn: 0,
    trimOut: 2,
    x: 100,
    y: 100,
    width: 200,
    height: 80,
    opacity: 1,
    rotation: 0,
    text: "Target",
    fontFamily: "Inter",
    fontSize: 42,
    color: "#fff",
    align: "center",
    valign: "middle",
    lineHeight: 1,
    paddingX: 0,
    paddingY: 0,
    ...overrides,
  } as Clip;
}

describe("tracking core", () => {
  it("interpolates valid samples and refuses long lost-target gaps", () => {
    const interpolated = trackingResult({
      samples: [
        { time: 0, x: 0, y: 0, confidence: 1, valid: true },
        { time: 0.5, x: 1, y: 1, confidence: 1, valid: true },
      ],
    });
    expect(evaluateTracking(interpolated, 0.25)?.x).toBe(0.5);
    const result = trackingResult({
      samples: [
        { time: 0, x: 0, y: 0, confidence: 1, valid: true },
        { time: 0.5, x: 0, y: 0, confidence: 0, valid: false },
        { time: 1, x: 1, y: 1, confidence: 1, valid: true },
      ],
    });
    expect(evaluateTracking(result, 0.25)).toBeNull();
    expect(evaluateTracking(result, 0.5)).toBeNull();
  });

  it("attaches position keyframes while preserving authored keyframes", () => {
    const target = clip({
      visualKeyframes: {
        x: [{ id: "authored-x", time: 1, value: 777, easing: "hold" }],
      },
    });
    const source = { ...target, id: "video-1", kind: "video" as const, mediaId: "asset-1" };
    const attached = attachTrackingToClip(target, source, trackingResult(), 1000, 1000);
    expect(attached.trackingAttachment?.generatedKeyframeIds.length).toBeGreaterThan(0);
    expect(attached.visualKeyframes?.x?.some((keyframe) => keyframe.id === "authored-x")).toBe(true);
    expect(attached.visualKeyframes?.x?.find((keyframe) => keyframe.id === "authored-x")?.value).toBe(777);
    const detached = detachTrackingFromClip(attached);
    expect(detached.trackingAttachment).toBeUndefined();
    expect(detached.visualKeyframes?.x).toEqual([{ id: "authored-x", time: 1, value: 777, easing: "hold" }]);
  });

  it("prevents duplicate tracking results by source, mode, and fingerprint", () => {
    const result = trackingResult();
    expect(hasEquivalentTrackingResult([result], { ...result, id: "tracking-2" })).toBe(true);
    expect(hasEquivalentTrackingResult([result], { ...result, mode: "object", id: "tracking-2" })).toBe(false);
  });

  it("builds a real native face request from decoded frames", async () => {
    const rgba = new Uint8Array(256 * 256 * 4).fill(127);
    let binary = "";
    for (const byte of rgba) binary += String.fromCharCode(byte);
    const dataUrl = `data:image/rgba;base64,${btoa(binary)}`;
    let requestedFrames = 0;
    const adapter: TrackingAnalysisAdapter = {
      decodeFrame: async () => dataUrl,
      runFaceTracking: async (_clipId, modelName, frames) => {
        expect(modelName).toBe("face-detector-full-range");
        requestedFrames = frames.length;
        expect(frames[0]?.pixels_u8.length).toBe(256 * 256 * 3);
        return frames.map((frame) => ({ timestamp_ms: frame.timestamp_ms, bounding_box: { x: 0.25, y: 0.25, width: 0.2, height: 0.2, confidence: 0.9 } }));
      },
      cancelFaceTracking: async () => undefined,
    };
    const result = await analyzeTracking({ clipId: "video-1", assetId: "asset-1", mediaPath: "video.mp4", duration: 1, mode: "face" }, { adapter });
    expect(requestedFrames).toBeGreaterThan(1);
    expect(result.backend).toBe("native-mediapipe-face");
    expect(result.samples.every((sample) => sample.valid && sample.x === 0.35)).toBe(true);
  });

  it("runs the deterministic local object tracker without native model data", async () => {
    const rgba = new Uint8Array(256 * 256 * 4);
    for (let y = 112; y < 144; y++) {
      for (let x = 112; x < 144; x++) {
        const offset = (y * 256 + x) * 4;
        rgba[offset] = 255;
        rgba[offset + 1] = 255;
        rgba[offset + 2] = 255;
        rgba[offset + 3] = 255;
      }
    }
    let binary = "";
    for (const byte of rgba) binary += String.fromCharCode(byte);
    const result = await analyzeTracking(
      { clipId: "video-1", assetId: "asset-1", mediaPath: "video.mp4", duration: 0.2, mode: "object", objectPoint: { x: 0.5, y: 0.5 } },
      { adapter: { decodeFrame: async () => `data:image/rgba;base64,${btoa(binary)}`, runFaceTracking: async () => [], cancelFaceTracking: async () => undefined } },
    );
    expect(result.backend).toBe("local-template-correlation");
    expect(result.status).toBe("complete");
    expect(result.samples.every((sample) => sample.valid)).toBe(true);
  });

  it("persists tracking results through the Rust project boundary", () => {
    const project: Project = {
      id: "project-1", name: "Tracking", createdAt: 1, updatedAt: 2, aspectRatio: "16:9", canvasWidth: 1000, canvasHeight: 1000, frameRate: 30, duration: 2,
      trackingData: [trackingResult()],
    };
    const rust = toRustProject(project);
    expect(rust.tracking_data).toHaveLength(1);
    expect(fromRustProject(rust).trackingData?.[0].fingerprint).toBe("fingerprint-1");
    const reopened = validateAndMigrateProjectPayload(JSON.stringify(rust));
    expect(reopened.project.trackingData?.[0].sourceClipId).toBe("video-1");
  });

  it("restores tracking and attached keyframes through the existing history bridge", () => {
    const beforeClip = clip();
    const result = trackingResult();
    const afterClip = attachTrackingToClip(beforeClip, { ...beforeClip, id: "video-1", kind: "video", mediaId: "asset-1" }, result, 1000, 1000);
    const beforeProject = useProjectStore.getState().project;
    useProjectStore.setState({ project: { ...(beforeProject ?? { id: "p", name: "p", createdAt: 1, updatedAt: 1, aspectRatio: "16:9", canvasWidth: 1000, canvasHeight: 1000, frameRate: 30, duration: 2 }), trackingData: [] } as Project });
    useTimelineStore.setState({ clips: [beforeClip], epoch: 0 });
    const command = new TrackingSnapshotCommand({ clips: [beforeClip], trackingData: [] }, { clips: [afterClip], trackingData: [result] });
    const applied = command.apply(useTimelineStore.getState());
    useTimelineStore.setState(applied);
    expect(useProjectStore.getState().project?.trackingData).toHaveLength(1);
    const undone = command.invert().apply(useTimelineStore.getState());
    useTimelineStore.setState(undone);
    expect(useProjectStore.getState().project?.trackingData).toHaveLength(0);
    expect(useTimelineStore.getState().clips[0].trackingAttachment).toBeUndefined();
  });
});
