import type { Clip, TextClip } from "@/types";
import type { CaptionCue, SubtitleSegment } from "@/types/captions";
import { secondsToTicks } from "@/types/captions";
import {
  segmentWordTimestamps,
  type CaptionPacingPreset,
  type InputWordTimestamp,
} from "./segmentation";

export interface CaptionWorkflowInput {
  id: string;
  text?: string;
  startMs?: number;
  endMs?: number;
  start_ms?: number;
  end_ms?: number;
  words?: Array<{
    word: string;
    startMs?: number;
    endMs?: number;
    start_ms?: number;
    end_ms?: number;
    probability?: number;
  }>;
}

export interface CaptionArtifact {
  cue: CaptionCue;
  /** TextClip-compatible words, relative to the cue/clip start. */
  words: NonNullable<TextClip["words"]>;
  startTime: number;
  duration: number;
}

export interface CaptionWorkflowClip extends Pick<Clip, "id" | "startTime" | "duration" | "trimIn"> {}

/**
 * Convert one or more local Whisper results into the canonical caption model.
 * Whisper timestamps are source-relative; the returned cue/clip times are
 * timeline-relative while word times remain relative to each cue for the
 * existing native karaoke evaluator.
 */
export function buildCaptionArtifacts(
  segments: CaptionWorkflowInput[] | SubtitleSegment[],
  mediaClip: CaptionWorkflowClip,
  pacingPreset: CaptionPacingPreset = "standard",
  idPrefix = mediaClip.id,
): CaptionArtifact[] {
  const words: InputWordTimestamp[] = [];

  for (const segment of segments) {
    const rawSegment = segment as any;
    if (rawSegment.words && rawSegment.words.length > 0) {
      for (const rawWord of rawSegment.words as any[]) {
        const startMs = Number(rawWord.startMs ?? rawWord.start_ms ?? 0);
        const endMs = Number(rawWord.endMs ?? rawWord.end_ms ?? startMs);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
        words.push({ word: rawWord.word, startMs, endMs, probability: rawWord.probability });
      }
    } else {
      const startMs = Number(rawSegment.startMs ?? rawSegment.start_ms ?? 0);
      const endMs = Number(rawSegment.endMs ?? rawSegment.end_ms ?? startMs);
      if (rawSegment.text && Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
        words.push({ word: rawSegment.text, startMs, endMs });
      }
    }
  }

  const segmented = segmentWordTimestamps(words, { preset: pacingPreset });
  const clipStart = Number.isFinite(mediaClip.startTime) ? mediaClip.startTime : 0;
  const trimIn = Math.max(0, mediaClip.trimIn || 0);
  const clipDuration = Math.max(0, mediaClip.duration);

  return segmented.flatMap((segment, index) => {
    const relativeStart = segment.startMs / 1000 - trimIn;
    const relativeEnd = segment.endMs / 1000 - trimIn;
    if (relativeStart < 0 || relativeStart >= clipDuration || relativeEnd <= relativeStart) return [];

    const startTime = clipStart + relativeStart;
    const endTime = Math.min(clipStart + clipDuration, clipStart + relativeEnd);
    const duration = endTime - startTime;
    if (duration <= 0) return [];

    const id = `caption-${idPrefix}-${index}`;
    const wordsForCue = segment.words.map((word) => ({
      word: word.word,
      start: word.start,
      end: Math.max(word.end, word.start),
      probability: word.probability,
    }));

    return [{
      cue: {
        id,
        startTicks: secondsToTicks(startTime),
        endTicks: secondsToTicks(endTime),
        text: segment.text,
        words: wordsForCue,
        styleVersion: 1,
      },
      words: wordsForCue,
      startTime,
      duration,
    }];
  });
}

export function captionArtifactsForMediaClips(
  segmentsByClip: Array<{ clip: CaptionWorkflowClip; segments: CaptionWorkflowInput[] | SubtitleSegment[] }>,
  pacingPreset: CaptionPacingPreset,
): CaptionArtifact[] {
  return segmentsByClip.flatMap(({ clip, segments }) =>
    buildCaptionArtifacts(segments, clip, pacingPreset, clip.id),
  );
}
