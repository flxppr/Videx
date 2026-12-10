/**
 * Text Animation Controls Component
 *
 * UI controls for applying entrance and exit animations to text clips.
 * Uses handleUpdate/handleUpdateMultiple props to integrate with the
 * undo/redo history system (TransformClipCommand).
 */

import React, { useCallback } from "react";
import { Sparkles } from "lucide-react";
import type { TextClip, TextAnimation } from "@/types";
import {
  ENTRANCE_PRESETS,
  EXIT_PRESETS,
  createDefaultAnimation,
  compileTextAnimationKeyframes,
} from "@/lib/text/textAnimation";
import { PropertySlider } from "./primitives/PropertySlider";
import { PropertySelect } from "./primitives/PropertySelect";

interface TextAnimationControlsProps {
  clip: TextClip;
  handleUpdate: (key: string, value: any) => void;
  handleUpdateMultiple: (fields: Record<string, any>) => void;
  canvasWidth?: number;
  canvasHeight?: number;
}

const EASING_OPTIONS = [
  { value: "linear", label: "Linear" },
  { value: "ease-in", label: "Ease In" },
  { value: "ease-out", label: "Ease Out" },
  { value: "ease-in-out", label: "Ease In-Out" },
];

export const TextAnimationControls: React.FC<TextAnimationControlsProps> = ({
  clip,
  handleUpdateMultiple,
  canvasWidth = 1920,
  canvasHeight = 1080,
}) => {
  const updateAnimations = useCallback(
    (
      entranceAnimation: TextAnimation | undefined,
      exitAnimation: TextAnimation | undefined,
    ) => {
      const keyframeEntrance = entranceAnimation
        ? { ...entranceAnimation, keyframeDriven: true }
        : undefined;
      const keyframeExit = exitAnimation
        ? { ...exitAnimation, keyframeDriven: true }
        : undefined;
      const visualKeyframes = compileTextAnimationKeyframes(
        clip,
        keyframeEntrance,
        keyframeExit,
        canvasWidth,
        canvasHeight,
      );
      handleUpdateMultiple({
        entranceAnimation: keyframeEntrance,
        exitAnimation: keyframeExit,
        visualKeyframes,
      });
    },
    [clip, canvasWidth, canvasHeight, handleUpdateMultiple],
  );

  const handleEntranceChange = useCallback(
    (type: string) => {
      const animation =
        type === "none"
          ? undefined
          : {
              ...createDefaultAnimation(type as TextAnimation["type"]),
              keyframeDriven: true,
            };
      updateAnimations(animation, clip.exitAnimation);
    },
    [clip.exitAnimation, updateAnimations],
  );

  const handleExitChange = useCallback(
    (type: string) => {
      const animation =
        type === "none"
          ? undefined
          : {
              ...createDefaultAnimation(type as TextAnimation["type"]),
              keyframeDriven: true,
            };
      updateAnimations(clip.entranceAnimation, animation);
    },
    [clip.entranceAnimation, updateAnimations],
  );

  const handleEntranceDurationChange = useCallback(
    (duration: number) => {
      if (clip.entranceAnimation) {
        updateAnimations({
          ...clip.entranceAnimation,
          duration: Math.max(0.1, Math.min(duration, clip.duration / 2)),
          keyframeDriven: true,
        }, clip.exitAnimation);
      }
    },
    [clip.entranceAnimation, clip.exitAnimation, clip.duration, updateAnimations],
  );

  const handleExitDurationChange = useCallback(
    (duration: number) => {
      if (clip.exitAnimation) {
        updateAnimations(clip.entranceAnimation, {
          ...clip.exitAnimation,
          duration: Math.max(0.1, Math.min(duration, clip.duration / 2)),
          keyframeDriven: true,
        });
      }
    },
    [clip.entranceAnimation, clip.exitAnimation, clip.duration, updateAnimations],
  );

  const handleEntranceEasingChange = useCallback(
    (easing: string) => {
      if (clip.entranceAnimation) {
        updateAnimations({
          ...clip.entranceAnimation,
          easing: easing as TextAnimation["easing"],
          keyframeDriven: true,
        }, clip.exitAnimation);
      }
    },
    [clip.entranceAnimation, clip.exitAnimation, updateAnimations],
  );

  const handleExitEasingChange = useCallback(
    (easing: string) => {
      if (clip.exitAnimation) {
        updateAnimations(clip.entranceAnimation, {
          ...clip.exitAnimation,
          easing: easing as TextAnimation["easing"],
          keyframeDriven: true,
        });
      }
    },
    [clip.entranceAnimation, clip.exitAnimation, updateAnimations],
  );

  const entranceOptions = ENTRANCE_PRESETS.map((p) => ({
    value: p.type,
    label: p.name,
  }));
  const exitOptions = EXIT_PRESETS.map((p) => ({
    value: p.type,
    label: p.name,
  }));

  return (
    <div className="space-y-4">
      {/* Entrance Animation */}
      <div className="space-y-2.5">
        <PropertySelect
          label="Entrance"
          value={clip.entranceAnimation?.type || "none"}
          options={entranceOptions}
          onChange={handleEntranceChange}
        />

        {clip.entranceAnimation && clip.entranceAnimation.type !== "none" && (
          <div className="space-y-2.5 pl-2.5 border-l-2 border-accent/25">
            <PropertySlider
              label="Duration"
              value={clip.entranceAnimation.duration}
              min={0.1}
              max={Math.max(clip.duration / 2, 0.2)}
              step={0.1}
              suffix="s"
              onChange={handleEntranceDurationChange}
            />
            <PropertySelect
              label="Easing"
              value={clip.entranceAnimation.easing}
              options={EASING_OPTIONS}
              onChange={handleEntranceEasingChange}
            />
          </div>
        )}
      </div>

      {/* Exit Animation */}
      <div className="space-y-2.5">
        <PropertySelect
          label="Exit"
          value={clip.exitAnimation?.type || "none"}
          options={exitOptions}
          onChange={handleExitChange}
        />

        {clip.exitAnimation && clip.exitAnimation.type !== "none" && (
          <div className="space-y-2.5 pl-2.5 border-l-2 border-accent/25">
            <PropertySlider
              label="Duration"
              value={clip.exitAnimation.duration}
              min={0.1}
              max={Math.max(clip.duration / 2, 0.2)}
              step={0.1}
              suffix="s"
              onChange={handleExitDurationChange}
            />
            <PropertySelect
              label="Easing"
              value={clip.exitAnimation.easing}
              options={EASING_OPTIONS}
              onChange={handleExitEasingChange}
            />
          </div>
        )}
      </div>

      {/* Animation Info */}
      {(clip.entranceAnimation?.type !== "none" ||
        clip.exitAnimation?.type !== "none") && (
        <div className="text-[10px] text-text-muted/60 italic pt-2 border-t border-border/20 select-none">
          Animations preview during playback
        </div>
      )}
    </div>
  );
};
