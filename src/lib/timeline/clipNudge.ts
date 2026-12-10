import type { Clip } from "@/types";

const POSITION_EPSILON = 1e-6;

type TimelineClip = Pick<Clip, "id" | "trackId" | "startTime" | "duration">;

/**
 * Resolve a horizontal nudge without allowing the clip to cross another clip
 * on the same track. The drag path has its own richer placement preview; this
 * helper keeps keyboard edits subject to the same basic no-overlap invariant.
 */
export function resolveNudgedStartTime(
  clip: TimelineClip,
  clips: readonly TimelineClip[],
  delta: number,
): number {
  if (!Number.isFinite(delta) || delta === 0) return clip.startTime;

  const candidate = Math.max(0, clip.startTime + delta);
  const neighbours = clips.filter(
    (other) => other.trackId === clip.trackId && other.id !== clip.id,
  );

  if (delta < 0) {
    const previousEnd = neighbours.reduce((latestEnd, other) => {
      const otherEnd = other.startTime + other.duration;
      return otherEnd <= clip.startTime + POSITION_EPSILON
        ? Math.max(latestEnd, otherEnd)
        : latestEnd;
    }, 0);

    return Math.max(previousEnd, candidate);
  }

  const nextStart = neighbours.reduce((earliestStart, other) => {
    return other.startTime >= clip.startTime + clip.duration - POSITION_EPSILON
      ? Math.min(earliestStart, other.startTime)
      : earliestStart;
  }, Number.POSITIVE_INFINITY);

  if (!Number.isFinite(nextStart)) return candidate;
  return Math.min(candidate, Math.max(0, nextStart - clip.duration));
}

/**
 * Resolve a group nudge as one rigid movement per track. This preserves the
 * spacing within a multi-selection and prevents the group from crossing the
 * nearest unselected clip.
 */
export function resolveNudgedSelection(
  clips: readonly TimelineClip[],
  selectedClipIds: readonly string[],
  delta: number,
): Map<string, number> {
  const selectedIds = new Set(selectedClipIds);
  const selected = clips.filter((clip) => selectedIds.has(clip.id));
  const byTrack = new Map<string, TimelineClip[]>();

  for (const clip of selected) {
    const group = byTrack.get(clip.trackId) ?? [];
    group.push(clip);
    byTrack.set(clip.trackId, group);
  }

  const result = new Map<string, number>();
  for (const group of byTrack.values()) {
    const sorted = [...group].sort((a, b) => a.startTime - b.startTime);
    const firstStart = sorted[0].startTime;
    const groupEnd = Math.max(
      ...sorted.map((clip) => clip.startTime + clip.duration),
    );
    const neighbours = clips.filter(
      (clip) => clip.trackId === sorted[0].trackId && !selectedIds.has(clip.id),
    );

    let appliedDelta = delta;
    if (delta < 0) {
      const previousEnd = neighbours.reduce((latestEnd, clip) => {
        const clipEnd = clip.startTime + clip.duration;
        return clipEnd <= firstStart + POSITION_EPSILON
          ? Math.max(latestEnd, clipEnd)
          : latestEnd;
      }, 0);
      appliedDelta = Math.max(delta, Math.min(0, previousEnd - firstStart));
    } else if (delta > 0) {
      const nextStart = neighbours.reduce((earliestStart, clip) => {
        return clip.startTime >= groupEnd - POSITION_EPSILON
          ? Math.min(earliestStart, clip.startTime)
          : earliestStart;
      }, Number.POSITIVE_INFINITY);
      if (Number.isFinite(nextStart)) {
        appliedDelta = Math.min(delta, Math.max(0, nextStart - groupEnd));
      }
    }

    for (const clip of sorted) {
      result.set(clip.id, Math.max(0, clip.startTime + appliedDelta));
    }
  }

  return result;
}

