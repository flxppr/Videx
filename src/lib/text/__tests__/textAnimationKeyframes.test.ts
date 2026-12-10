import { describe, expect, it } from "vitest";
import { evaluateVisualPropertyKeyframes } from "@/core/evaluation/animation";
import { toRustProject, validateAndMigrateProjectPayload } from "@/types/serialization";
import type { Project, TextAnimation, Track } from "@/types";
import {
  compileTextAnimationKeyframes,
  type AnimationPreset,
} from "../textAnimation";

const baseTextClip = {
  x: 100,
  y: 200,
  width: 600,
  height: 120,
  rotation: 0,
  opacity: 1,
};

const animation = (
  type: TextAnimation["type"],
  duration: number,
  easing: TextAnimation["easing"] = "linear",
): TextAnimation => ({ type, duration, easing, keyframeDriven: true });

describe("text animation presets backed by visualKeyframes", () => {
  it("compiles a fade entrance into editable opacity keyframes", () => {
    const tracks = compileTextAnimationKeyframes(
      baseTextClip,
      animation("fade", 0.5),
      undefined,
    );

    expect(tracks.opacity).toMatchObject([
      { time: 0, value: 0, anchor: "start" },
      { time: 0.5, value: 1, anchor: "start" },
    ]);
    expect(evaluateVisualPropertyKeyframes(tracks.opacity, 0.25, 1, 5)).toBeCloseTo(0.5);
  });

  it("compiles slide and scale entrances using the existing transform tracks", () => {
    const slide = compileTextAnimationKeyframes(
      baseTextClip,
      animation("slide-up", 0.6, "ease-out"),
      undefined,
    );
    const scale = compileTextAnimationKeyframes(
      baseTextClip,
      animation("scale", 0.5, "ease-out"),
      undefined,
    );

    expect(slide.y?.[0]).toMatchObject({ value: 500, anchor: "start" });
    expect(slide.y?.[1]).toMatchObject({ value: 200, anchor: "start" });
    expect(scale.width?.[0]).toMatchObject({ value: 0, anchor: "start" });
    expect(scale.width?.[1]).toMatchObject({ value: 600, anchor: "start" });
  });

  it("compiles an exit preset relative to clip end and preserves authored tracks", () => {
    const authored = {
      ...baseTextClip,
      visualKeyframes: {
        rotation: [{ id: "authored-rotation", time: 1, value: 12, easing: "linear" as const }],
      },
    };
    const tracks = compileTextAnimationKeyframes(
      authored,
      undefined,
      animation("fade", 0.4, "ease-in"),
    );

    expect(tracks.rotation).toEqual(authored.visualKeyframes.rotation);
    expect(tracks.opacity).toMatchObject([
      { time: 0.4, value: 1, anchor: "end" },
      { time: 0, value: 0, anchor: "end" },
    ]);
  });

  it("supports the first text preset set without introducing a second animation model", () => {
    const presetTypes: Array<AnimationPreset["type"]> = [
      "fade",
      "slide-up",
      "slide-down",
      "slide-left",
      "slide-right",
      "scale",
    ];
    for (const type of presetTypes) {
      const tracks = compileTextAnimationKeyframes(baseTextClip, animation(type, 0.5), undefined);
      expect(Object.values(tracks).some((track) => track?.some((keyframe) => keyframe.id.startsWith("m-in-")))).toBe(true);
    }
  });

  it("preserves generated text animation tracks through save and reopen", () => {
    const visualKeyframes = compileTextAnimationKeyframes(
      baseTextClip,
      animation("slide-up", 0.6, "ease-out"),
      undefined,
    );
    const track: Track = {
      id: "text-preset-track",
      type: "text",
      name: "Text",
      muted: false,
      locked: false,
      visible: true,
      height: 56,
    };
    const clip = {
      ...baseTextClip,
      id: "text-preset-clip",
      kind: "text" as const,
      trackId: track.id,
      mediaId: "",
      startTime: 0,
      duration: 3,
      trimIn: 0,
      trimOut: 3,
      text: "Motion",
      fontSize: 48,
      fontFamily: "Inter",
      color: "#fff",
      align: "center" as const,
      valign: "middle" as const,
      lineHeight: 1.2,
      paddingX: 16,
      paddingY: 16,
      visualKeyframes,
    };
    const project: Project = {
      id: "text-preset-project",
      name: "Text preset",
      createdAt: 1,
      updatedAt: 1,
      aspectRatio: "16:9",
      canvasWidth: 1920,
      canvasHeight: 1080,
      frameRate: 30,
      duration: 3,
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
    expect(reopened.clips[0].visualKeyframes).toEqual(visualKeyframes);
  });
});
