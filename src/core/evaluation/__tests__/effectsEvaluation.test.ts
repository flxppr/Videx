import { describe, expect, it, vi } from "vitest";
import { evaluateTimelineScene } from "../evaluator";
import type { Clip, MediaAsset, Project, Track } from "@/types";

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://localhost/${path}`,
}));

const project: Project = {
  id: "effects-project",
  name: "Effects test",
  createdAt: 0,
  updatedAt: 0,
  aspectRatio: "16:9",
  canvasWidth: 1920,
  canvasHeight: 1080,
  frameRate: 30,
  duration: 5,
};

const track: Track = {
  id: "video-track",
  type: "video",
  name: "Video",
  muted: false,
  locked: false,
  visible: true,
  height: 80,
};

const asset: MediaAsset = {
  id: "asset-1",
  name: "Test video",
  path: "/tmp/test.mp4",
  type: "video",
  duration: 5,
  width: 1920,
  height: 1080,
  size: 1,
};

const clip: Clip = {
  id: "clip-1",
  kind: "video",
  trackId: track.id,
  mediaId: asset.id,
  startTime: 0,
  duration: 5,
  trimIn: 0,
  trimOut: 5,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  opacity: 1,
  rotation: 0,
  effects: [
    { id: "blur", effectId: "blur", renderer: "blur", type: "effect", params: {}, intensity: 0.8, startTime: 0, duration: 5 },
    { id: "glitch", effectId: "glitch", renderer: "glitch", type: "effect", params: {}, intensity: 0.6, enabled: false, startTime: 0, duration: 5 },
  ],
};

describe("direct video effect evaluation", () => {
  it("preserves effect order and bypasses disabled effects without removing them", () => {
    const scene = evaluateTimelineScene(1, [clip], [track], [asset], project);
    const effects = scene.visualLayers[0]?.effects;

    expect(effects).toHaveLength(2);
    expect(effects?.map((effect) => effect.effectId)).toEqual(["blur", "glitch"]);
    expect(effects?.map((effect) => effect.intensity)).toEqual([0.8, 0]);
  });
});
