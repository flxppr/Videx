import { generateId } from "@/lib/utils/id";
import type { KeyframeEasing } from "@/types/keyframes";
import type { VisualPropertyKeyframe, VisualPropertyKey } from "@/types";
import { sortKeyframes } from "./keyframeTrackOps";

/** The tolerance used by the editor when matching a playhead to a keyframe. */
export const VISUAL_KEYFRAME_TIME_EPSILON = 0.08;

export function getClipLocalTime(
  timelineTime: number,
  clipStartTime: number,
  clipDuration: number,
): number {
  return Math.max(0, Math.min(Math.max(0, clipDuration), timelineTime - clipStartTime));
}

export function findVisualKeyframeAtTime(
  keyframes: readonly VisualPropertyKeyframe[] | undefined,
  time: number,
  epsilon = VISUAL_KEYFRAME_TIME_EPSILON,
): VisualPropertyKeyframe | undefined {
  if (!keyframes?.length) return undefined;
  return keyframes.reduce<VisualPropertyKeyframe | undefined>((nearest, keyframe) => {
    const distance = Math.abs(keyframe.time - time);
    if (distance > epsilon) return nearest;
    if (!nearest || distance < Math.abs(nearest.time - time)) return keyframe;
    return nearest;
  }, undefined);
}

export function hasVisualKeyframeAtTime(
  keyframes: readonly VisualPropertyKeyframe[] | undefined,
  time: number,
  epsilon = VISUAL_KEYFRAME_TIME_EPSILON,
): boolean {
  return !!findVisualKeyframeAtTime(keyframes, time, epsilon);
}

/**
 * Inserts or updates one visual keyframe without changing its existing curve.
 * The operation is intentionally pure so UI commands can commit the returned
 * track through the existing TransformClipCommand/history path.
 */
export function upsertVisualKeyframe(
  keyframes: readonly VisualPropertyKeyframe[] | undefined,
  time: number,
  value: number,
  clipDuration: number,
  options: {
    easing?: KeyframeEasing;
    epsilon?: number;
    idFactory?: () => string;
  } = {},
): VisualPropertyKeyframe[] {
  const clampedTime = Math.max(0, Math.min(Math.max(0, clipDuration), time));
  const current = [...(keyframes ?? [])];
  const existing = findVisualKeyframeAtTime(current, clampedTime, options.epsilon);

  if (existing) {
    return sortKeyframes(
      current.map((keyframe) =>
        keyframe.id === existing.id
          ? { ...keyframe, value }
          : keyframe,
      ),
    );
  }

  return sortKeyframes([
    ...current,
    {
      id: (options.idFactory ?? (() => generateId("visual-kf")))(),
      time: Math.round(clampedTime * 1000) / 1000,
      value,
      easing: options.easing ?? "easeInOut",
    },
  ]);
}

export function deleteVisualKeyframeAtTime(
  keyframes: readonly VisualPropertyKeyframe[] | undefined,
  time: number,
  epsilon = VISUAL_KEYFRAME_TIME_EPSILON,
): VisualPropertyKeyframe[] {
  const current = [...(keyframes ?? [])];
  const target = findVisualKeyframeAtTime(current, time, epsilon);
  return target ? current.filter((keyframe) => keyframe.id !== target.id) : current;
}

export function deleteVisualKeyframeById(
  keyframes: readonly VisualPropertyKeyframe[] | undefined,
  keyframeId: string,
): VisualPropertyKeyframe[] {
  return (keyframes ?? []).filter((keyframe) => keyframe.id !== keyframeId);
}

/** Retimes the keyframe nearest a source time, preserving its ID and curve. */
export function retimeVisualKeyframeAtTime(
  keyframes: readonly VisualPropertyKeyframe[] | undefined,
  sourceTime: number,
  targetTime: number,
  clipDuration: number,
  options: { epsilon?: number; snapToTimes?: readonly number[]; snapThreshold?: number } = {},
): VisualPropertyKeyframe[] {
  const current = [...(keyframes ?? [])];
  const target = findVisualKeyframeAtTime(current, sourceTime, options.epsilon ?? 0.02);
  if (!target) return current;

  let nextTime = Math.max(0, Math.min(Math.max(0, clipDuration), targetTime));
  const snapThreshold = options.snapThreshold ?? 0.05;
  for (const snapTime of options.snapToTimes ?? []) {
    if (Math.abs(nextTime - snapTime) <= snapThreshold) {
      nextTime = Math.max(0, Math.min(Math.max(0, clipDuration), snapTime));
      break;
    }
  }

  return sortKeyframes(
    current.map((keyframe) =>
      keyframe.id === target.id ? { ...keyframe, time: nextTime } : keyframe,
    ),
  );
}

export function getVisualPropertyKeyframes(
  visualKeyframes: Partial<Record<VisualPropertyKey, VisualPropertyKeyframe[]>> | undefined,
  property: VisualPropertyKey,
): VisualPropertyKeyframe[] {
  return [...(visualKeyframes?.[property] ?? [])];
}
