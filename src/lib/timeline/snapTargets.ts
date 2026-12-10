/**
 * Snap Targets System
 *
 * Separate from editing logic - handles magnetic snapping to timeline features.
 * Snap targets are represented uniformly (timeline-start, clip edges, playhead).
 */

import type { Clip } from "@/types";

export type SnapTarget =
  | { type: "timeline-start" }
  | { type: "clip-start"; clipId: string; time: number }
  | { type: "clip-end"; clipId: string; time: number }
  | { type: "playhead"; time: number }
  | { type: "keyframe"; clipId: string; time: number };

export interface SnapResult {
  snapped: boolean;
  originalTime: number;
  snappedTime?: number;
  snapTarget?: SnapTarget;
}

export interface FindSnapInput {
  candidateTime: number;
  trackClips: Clip[];
  draggedClipIds: string[];
  snapEnabled: boolean;
  snapThresholdSeconds?: number;
  snapThresholdPx?: number;
  pixelsPerSecond?: number;
  playheadTime?: number;
  /** Optional keyframe positions in absolute timeline time. */
  keyframeTimes?: Array<{ clipId: string; time: number }>;
}

/** Convert the canonical clip-relative keyframe tracks into timeline points. */
export function getKeyframeSnapTimes(
  clips: readonly Clip[],
): Array<{ clipId: string; time: number }> {
  const result: Array<{ clipId: string; time: number }> = [];

  for (const clip of clips) {
    const tracks = [
      ...Object.values(clip.visualKeyframes ?? {}).flatMap((keyframes) =>
        Array.isArray(keyframes) ? keyframes : [],
      ),
      ...(clip.volumeKeyframes ?? []),
    ];

    for (const keyframe of tracks) {
      const time =
        "anchor" in keyframe && keyframe.anchor === "absolute"
          ? keyframe.time
          : clip.startTime + keyframe.time;
      if (Number.isFinite(time)) result.push({ clipId: clip.id, time });
    }
  }

  return result;
}

export function findSnap(input: FindSnapInput): SnapResult {
  const {
    candidateTime,
    trackClips,
    draggedClipIds,
    snapEnabled,
    snapThresholdPx = 8,
    pixelsPerSecond,
    snapThresholdSeconds: explicitSeconds,
    playheadTime,
    keyframeTimes = [],
  } = input;

  if (!snapEnabled) {
    return { snapped: false, originalTime: candidateTime };
  }

  const snapThresholdSeconds =
    typeof explicitSeconds === "number" && !isNaN(explicitSeconds)
      ? explicitSeconds
      : typeof pixelsPerSecond === "number" && !isNaN(pixelsPerSecond) && pixelsPerSecond > 0
        ? snapThresholdPx / pixelsPerSecond
        : 0.1;

  const draggedSet = new Set(draggedClipIds);
  const rest = trackClips.filter((c) => !draggedSet.has(c.id));

  let closestSnap: { distance: number; target: SnapTarget; time: number } | null = null;

  // Timeline start
  const distToStart = Math.abs(candidateTime);
  if (distToStart < snapThresholdSeconds) {
    closestSnap = { distance: distToStart, target: { type: "timeline-start" }, time: 0 };
  }

  // Clip edges
  for (const clip of rest) {
    // Clip start
    const distToClipStart = Math.abs(candidateTime - clip.startTime);
    if (distToClipStart < snapThresholdSeconds && (!closestSnap || distToClipStart < closestSnap.distance)) {
      closestSnap = {
        distance: distToClipStart,
        target: { type: "clip-start", clipId: clip.id, time: clip.startTime },
        time: clip.startTime,
      };
    }

    // Clip end
    const clipEnd = clip.startTime + clip.duration;
    const distToClipEnd = Math.abs(candidateTime - clipEnd);
    if (distToClipEnd < snapThresholdSeconds && (!closestSnap || distToClipEnd < closestSnap.distance)) {
      closestSnap = {
        distance: distToClipEnd,
        target: { type: "clip-end", clipId: clip.id, time: clipEnd },
        time: clipEnd,
      };
    }
  }

  // Future: Playhead snap
  if (playheadTime !== undefined) {
    const distToPlayhead = Math.abs(candidateTime - playheadTime);
    if (distToPlayhead < snapThresholdSeconds && (!closestSnap || distToPlayhead < closestSnap.distance)) {
      closestSnap = {
        distance: distToPlayhead,
        target: { type: "playhead", time: playheadTime },
        time: playheadTime,
      };
    }
  }

  // Keyframes are useful alignment points when animating a clip beside other
  // clips. They are supplied as absolute timeline times so this helper stays
  // independent from the canonical clip-relative keyframe model.
  for (const keyframe of keyframeTimes) {
    if (draggedSet.has(keyframe.clipId)) continue;
    const distance = Math.abs(candidateTime - keyframe.time);
    if (
      distance < snapThresholdSeconds &&
      (!closestSnap || distance < closestSnap.distance)
    ) {
      closestSnap = {
        distance,
        target: {
          type: "keyframe",
          clipId: keyframe.clipId,
          time: keyframe.time,
        },
        time: keyframe.time,
      };
    }
  }

  if (closestSnap) {
    return {
      snapped: true,
      originalTime: candidateTime,
      snappedTime: closestSnap.time,
      snapTarget: closestSnap.target,
    };
  }

  return { snapped: false, originalTime: candidateTime };
}

/**
 * Asynchronously finds the closest snap target using the background TimelineSnap worker.
 */
export async function findSnapAsync(
  draggedClipId: string,
  proposedStartTime: number,
  trackId: string,
  options: {
    snapEnabled?: boolean;
    snapRadiusSeconds?: number;
    playheadTime?: number;
  } = {},
): Promise<import("@/workers/types").SnapResult> {
  const { getTimelineSnapWorkerClient } = await import(
    "@/core/workers/timelineSnapWorkerClient"
  );
  return getTimelineSnapWorkerClient().querySnap(
    draggedClipId,
    proposedStartTime,
    trackId,
    options,
  );
}

