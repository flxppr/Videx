import { beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateTimelineScene } from "../evaluator";
import { useEffectsStore } from "@/features/text-effects/store/effectsStore";
import type { Project, TextClip, Track } from "@/types";

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://localhost/${path}`,
  invoke: vi.fn(),
}));

const project: Project = {
  id: "text-kf-project",
  name: "Text Keyframes",
  createdAt: 1,
  updatedAt: 1,
  aspectRatio: "16:9",
  canvasWidth: 1920,
  canvasHeight: 1080,
  frameRate: 30,
  duration: 5,
};

const track: Track = {
  id: "text-kf-track",
  type: "text",
  name: "Text",
  muted: false,
  locked: false,
  visible: true,
  height: 56,
};

describe("keyframe-driven text preview evaluation", () => {
  beforeEach(() => useEffectsStore.setState({ definitions: {} }));

  it("renders the visual keyframe value without applying the legacy animation twice", () => {
    const clip: TextClip = {
      id: "text-kf-clip",
      kind: "text",
      trackId: track.id,
      mediaId: "",
      startTime: 0,
      duration: 2,
      trimIn: 0,
      trimOut: 2,
      x: 100,
      y: 200,
      width: 600,
      height: 120,
      opacity: 1,
      rotation: 0,
      text: "Keyframed",
      fontSize: 48,
      fontFamily: "Inter",
      color: "#ffffff",
      align: "center",
      valign: "middle",
      lineHeight: 1.2,
      paddingX: 16,
      paddingY: 16,
      entranceAnimation: {
        type: "fade",
        duration: 0.5,
        easing: "linear",
        keyframeDriven: true,
      },
      visualKeyframes: {
        opacity: [
          { id: "m-in-o0", time: 0, anchor: "start", value: 0, easing: "linear" },
          { id: "m-in-o1", time: 0.5, anchor: "start", value: 1, easing: "linear" },
        ],
      },
    };

    const scene = evaluateTimelineScene(0.25, [clip], [track], [], project);
    const layer = scene.visualLayers[0];
    expect(layer.layerType).toBe("text");
    if (layer.layerType === "text") expect(layer.opacity).toBeCloseTo(0.5);
  });
});
