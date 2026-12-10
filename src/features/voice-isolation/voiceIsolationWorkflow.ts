import { platform } from "@/core/platform";
import { GeneratedAudioCommand } from "@/core/history/commands/GeneratedAudioCommand";
import { useHistoryStore } from "@/store/historyStore";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import { getPlaybackClock } from "@/hooks/usePlaybackClock";
import { createClipFromAsset } from "@/lib/timeline/timelineClip";
import { generateId } from "@/lib/utils/id";
import { synchronizeClipAudioProperties } from "@/types/audio";
import type { Clip, MediaAsset } from "@/types";
import {
  isolateVoice,
  VOICE_ISOLATION_MAX_DURATION_SECONDS,
  type IsolatedSpeech,
  type VoiceIsolationProgress,
} from "./elevenLabsVoiceIsolationService";

export type VoiceIsolationCommitMode = "add" | "replace";

export interface VoiceIsolationInput {
  apiKey: string;
  sourceAsset: MediaAsset;
  sourceClip: Clip;
  signal?: AbortSignal;
  onProgress?: (progress: VoiceIsolationProgress) => void;
}

export interface VoiceIsolationResult {
  asset: MediaAsset;
  duplicate: boolean;
}

function hash(value: string): string {
  let result = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(16).padStart(8, "0");
}

export function buildVoiceIsolationFingerprint(sourceAsset: MediaAsset, sourceClip: Clip): string {
  const canonical = [
    sourceAsset.id,
    sourceAsset.path,
    sourceClip.id,
    sourceClip.trimIn,
    sourceClip.trimOut,
  ].join("\u0000");
  return `${hash(canonical)}:${canonical.length}`;
}

export function createVoiceIsolationAsset({
  path,
  size,
  duration,
  speech,
  sourceAsset,
  sourceClip,
}: {
  path: string;
  size: number;
  duration: number;
  speech: IsolatedSpeech;
  sourceAsset: MediaAsset;
  sourceClip: Clip;
}): MediaAsset {
  return {
    id: generateId("isolated-asset"),
    name: `Isolated Voice - ${sourceAsset.name}`,
    path,
    type: "audio",
    duration: Math.max(0.01, duration),
    size,
    generatedDerivative: {
      provider: "elevenlabs",
      operation: "voice-isolation",
      fingerprint: buildVoiceIsolationFingerprint(sourceAsset, sourceClip),
      sourceAssetId: sourceAsset.id,
      sourceClipId: sourceClip.id,
      sourceTrimIn: sourceClip.trimIn,
      sourceTrimOut: sourceClip.trimOut,
      createdAt: Date.now(),
    },
  };
}

function sourceMimeType(asset: MediaAsset): string {
  const extension = asset.name.split(".").pop()?.toLowerCase();
  const known: Record<string, string> = {
    mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
    flac: "audio/flac", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
  };
  return (extension && known[extension]) || "application/octet-stream";
}

export function findExistingVoiceIsolationAsset(sourceAsset: MediaAsset, sourceClip: Clip): MediaAsset | undefined {
  const fingerprint = buildVoiceIsolationFingerprint(sourceAsset, sourceClip);
  return useProjectStore.getState().mediaAssets.find(
    (asset) => asset.generatedDerivative?.operation === "voice-isolation" && asset.generatedDerivative.fingerprint === fingerprint,
  );
}

export async function generateIsolatedVoiceAsset(input: VoiceIsolationInput): Promise<VoiceIsolationResult> {
  if (input.sourceAsset.type !== "audio" && input.sourceAsset.type !== "video") {
    throw new Error("Voice Isolation supports audio and video clips only.");
  }
  if (input.sourceAsset.duration > VOICE_ISOLATION_MAX_DURATION_SECONDS) {
    throw new Error("This media is longer than the one-hour Voice Isolation limit.");
  }

  const existing = findExistingVoiceIsolationAsset(input.sourceAsset, input.sourceClip);
  if (existing) return { asset: existing, duplicate: true };

  input.onProgress?.({ stage: "reading", progress: 0.05 });
  let sourceBytes: Uint8Array;
  try {
    sourceBytes = await platform.readFile(input.sourceAsset.path);
  } catch {
    throw new Error("Videx could not read the selected source media. Relink it and retry.");
  }

  const speech = await isolateVoice({
    apiKey: input.apiKey,
    sourceBytes,
    fileName: input.sourceAsset.name,
    mimeType: sourceMimeType(input.sourceAsset),
    signal: input.signal,
    onProgress: input.onProgress,
  });
  const assetId = generateId("isolated-asset");
  const path = await platform.saveRecording(`${assetId}.${speech.extension}`, speech.bytes);
  const metadata = await platform.getMediaMetadata(path);
  const asset = createVoiceIsolationAsset({
    path,
    size: speech.bytes.byteLength,
    duration: metadata.duration,
    speech,
    sourceAsset: input.sourceAsset,
    sourceClip: input.sourceClip,
  });
  asset.id = assetId;
  return { asset, duplicate: false };
}

export function commitVoiceIsolationAsset(
  asset: MediaAsset,
  sourceClip: Clip,
  sourceAsset: MediaAsset,
  mode: VoiceIsolationCommitMode,
): { clipId: string | null } {
  const project = useProjectStore.getState();
  const timeline = useTimelineStore.getState();
  const before = { mediaAssets: project.mediaAssets, clips: timeline.clips, tracks: timeline.tracks };
  let afterClips = timeline.clips;
  let afterTracks = timeline.tracks;
  let clipId: string | null = null;

  if (mode === "replace" && sourceClip.kind === "audio") {
    const replacementDuration = Math.min(sourceClip.duration, asset.duration);
    afterClips = timeline.clips.map((clip) => clip.id === sourceClip.id
      ? {
          ...clip,
          mediaId: asset.id,
          name: asset.name,
          audioPath: asset.path,
          duration: replacementDuration,
          trimOut: clip.trimIn + replacementDuration,
        }
      : clip);
    clipId = sourceClip.id;
  } else {
    const trackId = timeline.ensureTrackForType("audio", asset.id);
    const afterTimeline = useTimelineStore.getState();
    const startTime = mode === "replace"
      ? sourceClip.startTime
      : Math.max(getPlaybackClock().time, afterTimeline.getTimelineEndTime());
    const generatedClip = createClipFromAsset({
      asset,
      trackId,
      startTime,
      width: project.project?.canvasWidth ?? 1920,
      height: project.project?.canvasHeight ?? 1080,
    });
    const clipDuration = mode === "replace" ? Math.min(sourceClip.duration, asset.duration) : generatedClip.duration;
    const isolatedClip = {
      ...generatedClip,
      startTime,
      duration: clipDuration,
      trimIn: sourceClip.trimIn,
      trimOut: sourceClip.trimIn + clipDuration,
      ...(mode === "replace" ? {
        name: `${sourceClip.name || sourceAsset.name} — Isolated Voice`,
        detachedFromClipId: sourceClip.id,
        audio: {
          ...generatedClip.audio,
          origin: "detached" as const,
          linkState: "linked" as const,
          sourceClipId: sourceClip.id,
        },
      } : {}),
    } as Clip;
    afterTracks = afterTimeline.tracks;
    clipId = isolatedClip.id;
    afterClips = mode === "replace"
      ? [
          ...afterTimeline.clips.map((clip) => clip.id === sourceClip.id
            ? { ...clip, ...synchronizeClipAudioProperties(clip, { volume: 0 }) }
            : clip),
          isolatedClip,
        ]
      : [...afterTimeline.clips, isolatedClip];
  }

  const after = {
    mediaAssets: project.mediaAssets.some((candidate) => candidate.id === asset.id)
      ? project.mediaAssets
      : [...project.mediaAssets, asset],
    clips: afterClips,
    tracks: afterTracks,
  };
  useHistoryStore.getState().execute(new GeneratedAudioCommand(
    before,
    after,
    mode === "replace" ? "Replace Audio with Isolated Voice" : "Add Isolated Voice",
  ));
  return { clipId };
}
