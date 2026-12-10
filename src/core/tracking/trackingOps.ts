import { generateId } from "@/lib/utils/id";
import type { Clip, TrackingResult, TrackingSample, VisualPropertyKeyframe } from "@/types";

export const TRACKING_KEYFRAME_EPSILON = 0.08;

function validSamples(result: TrackingResult): TrackingSample[] {
  return result.samples.filter((sample) => sample.valid && Number.isFinite(sample.time)).sort((a, b) => a.time - b.time);
}

/** Evaluates tracking without extrapolating across a lost-target gap. */
export function evaluateTracking(result: TrackingResult, time: number): TrackingSample | null {
  const samples = validSamples(result);
  if (!samples.length) return null;
  let previous: TrackingSample | undefined;
  let next: TrackingSample | undefined;
  for (const sample of samples) {
    if (sample.time <= time) previous = sample;
    if (sample.time >= time) {
      next = sample;
      break;
    }
  }
  if (!previous) return next ?? null;
  if (!next || previous === next) return previous;
  const span = next.time - previous.time;
  if (span <= 0 || span > 0.75) return null;
  const amount = Math.max(0, Math.min(1, (time - previous.time) / span));
  const lerp = (a: number | undefined, b: number | undefined): number | undefined =>
    a === undefined && b === undefined ? undefined : (a ?? b ?? 0) + ((b ?? a ?? 0) - (a ?? b ?? 0)) * amount;
  return {
    time,
    x: previous.x + (next.x - previous.x) * amount,
    y: previous.y + (next.y - previous.y) * amount,
    width: lerp(previous.width, next.width),
    height: lerp(previous.height, next.height),
    confidence: previous.confidence + (next.confidence - previous.confidence) * amount,
    valid: true,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isNear(a: number, b: number): boolean {
  return Math.abs(a - b) <= TRACKING_KEYFRAME_EPSILON;
}

function mergeGeneratedKeyframes(
  existing: VisualPropertyKeyframe[] | undefined,
  generated: VisualPropertyKeyframe[],
): VisualPropertyKeyframe[] {
  const authored = (existing ?? []).filter((keyframe) => !keyframe.generatedBy);
  const accepted = generated.filter((keyframe) => !authored.some((authoredKeyframe) => isNear(authoredKeyframe.time, keyframe.time)));
  return [...authored, ...accepted].sort((a, b) => a.time - b.time);
}

export function attachTrackingToClip(
  targetClip: Clip,
  sourceClip: Clip,
  result: TrackingResult,
  projectWidth: number,
  projectHeight: number,
): Clip {
  const samples = validSamples(result);
  if (!samples.length) throw new Error("This tracking result contains no usable target samples");
  const attachmentId = result.id;
  const existing = targetClip.trackingAttachment;
  let baseClip = existing ? detachTrackingFromClip(targetClip) : clone(targetClip);
  const generatedX: VisualPropertyKeyframe[] = [];
  const generatedY: VisualPropertyKeyframe[] = [];
  for (const sample of samples) {
    const timelineTime = sourceClip.startTime + sample.time;
    const targetLocalTime = timelineTime - targetClip.startTime;
    if (targetLocalTime < -TRACKING_KEYFRAME_EPSILON || targetLocalTime > targetClip.duration + TRACKING_KEYFRAME_EPSILON) continue;
    // Tracking points describe the target center; x/y are the text/overlay top-left.
    const x = sample.x * projectWidth - targetClip.width / 2;
    const y = sample.y * projectHeight - targetClip.height / 2;
    generatedX.push({ id: generateId("tracking-kf"), time: Math.max(0, Math.min(targetClip.duration, targetLocalTime)), value: x, easing: "linear", generatedBy: attachmentId });
    generatedY.push({ id: generateId("tracking-kf"), time: Math.max(0, Math.min(targetClip.duration, targetLocalTime)), value: y, easing: "linear", generatedBy: attachmentId });
  }
  if (!generatedX.length) throw new Error("The target clip does not overlap the tracked source clip");
  baseClip = {
    ...baseClip,
    visualKeyframes: {
      ...(baseClip.visualKeyframes ?? {}),
      x: mergeGeneratedKeyframes(baseClip.visualKeyframes?.x, generatedX),
      y: mergeGeneratedKeyframes(baseClip.visualKeyframes?.y, generatedY),
    },
    trackingAttachment: {
      trackingId: result.id,
      sourceClipId: sourceClip.id,
      attachedAt: Date.now(),
      conflictPolicy: "preserve-authored-keyframes",
      generatedKeyframeIds: [...generatedX, ...generatedY].map((keyframe) => keyframe.id),
    },
  };
  return baseClip;
}

export function detachTrackingFromClip(targetClip: Clip): Clip {
  const attachment = targetClip.trackingAttachment;
  if (!attachment) return clone(targetClip);
  const generated = new Set(attachment.generatedKeyframeIds);
  const visualKeyframes = { ...(targetClip.visualKeyframes ?? {}) };
  for (const property of ["x", "y"] as const) {
    const track = visualKeyframes[property];
    if (track) visualKeyframes[property] = track.filter((keyframe) => !generated.has(keyframe.id) && keyframe.generatedBy !== attachment.trackingId);
  }
  return {
    ...clone(targetClip),
    visualKeyframes,
    trackingAttachment: undefined,
  };
}

export function hasEquivalentTrackingResult(results: TrackingResult[], candidate: TrackingResult): boolean {
  return results.some((result) => result.sourceClipId === candidate.sourceClipId && result.mode === candidate.mode && result.fingerprint === candidate.fingerprint);
}

