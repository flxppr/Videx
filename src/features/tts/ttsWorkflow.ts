import { platform } from "@/core/platform";
import { GeneratedAudioCommand } from "@/core/history/commands/GeneratedAudioCommand";
import { useHistoryStore } from "@/store/historyStore";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import { getPlaybackClock } from "@/hooks/usePlaybackClock";
import { createClipFromAsset } from "@/lib/timeline/timelineClip";
import { generateId } from "@/lib/utils/id";
import type { MediaAsset } from "@/types";
import {
  DEFAULT_ELEVENLABS_MODEL,
  synthesizeSpeech,
  type SynthesizeSpeechOptions,
  type SynthesizedSpeech,
} from "./elevenLabsTtsService";

export interface TtsGenerationInput {
  apiKey: string;
  voiceId: string;
  modelId?: string;
  text: string;
  signal?: AbortSignal;
  onProgress?: SynthesizeSpeechOptions["onProgress"];
}

export interface TtsCommitResult {
  asset: MediaAsset;
  clipId: string | null;
  duplicate: boolean;
}

function hashText(value: string): string {
  // Stable, synchronous fingerprint for duplicate prevention. The full text
  // is also persisted in generatedAudio for collision-safe inspection.
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function buildTtsFingerprint(text: string, voiceId: string, modelId = DEFAULT_ELEVENLABS_MODEL): string {
  const canonical = `${voiceId.trim()}\u0000${modelId.trim()}\u0000${text.trim()}`;
  return `${hashText(canonical)}:${canonical.length}`;
}

export function createGeneratedAudioAsset({
  path,
  size,
  duration,
  text,
  voiceId,
  modelId = DEFAULT_ELEVENLABS_MODEL,
}: {
  path: string;
  size: number;
  duration: number;
  text: string;
  voiceId: string;
  modelId?: string;
}): MediaAsset {
  const id = generateId("tts-asset");
  return {
    id,
    name: `Voiceover - ${text.trim().slice(0, 42) || "Generated audio"}.mp3`,
    path,
    type: "audio",
    duration: Math.max(0.01, duration),
    size,
    generatedAudio: {
      provider: "elevenlabs",
      fingerprint: buildTtsFingerprint(text, voiceId, modelId),
      voiceId: voiceId.trim(),
      modelId: modelId.trim(),
      text: text.trim(),
      createdAt: Date.now(),
    },
  };
}

export function commitGeneratedAudioAssetToTimeline(asset: MediaAsset): TtsCommitResult {
  const project = useProjectStore.getState();
  const timeline = useTimelineStore.getState();
  const fingerprint = asset.generatedAudio?.fingerprint;
  const existing = fingerprint
    ? project.mediaAssets.find((candidate) => candidate.generatedAudio?.fingerprint === fingerprint)
    : undefined;
  const selectedAsset = existing ?? asset;

  if (existing && timeline.clips.some((clip) => clip.mediaId === existing.id)) {
    return { asset: existing, clipId: null, duplicate: true };
  }

  const before = {
    mediaAssets: project.mediaAssets,
    clips: timeline.clips,
    tracks: timeline.tracks,
  };
  const trackId = timeline.ensureTrackForType("audio", selectedAsset.id);
  const afterTimeline = useTimelineStore.getState();
  const startTime = Math.max(getPlaybackClock().time, afterTimeline.getTimelineEndTime());
  const clip = createClipFromAsset({
    asset: selectedAsset,
    trackId,
    startTime,
    width: project.project?.canvasWidth ?? 1920,
    height: project.project?.canvasHeight ?? 1080,
  });
  const after = {
    mediaAssets: existing ? project.mediaAssets : [...project.mediaAssets, selectedAsset],
    clips: [...afterTimeline.clips, clip],
    tracks: afterTimeline.tracks,
  };

  useHistoryStore.getState().execute(new GeneratedAudioCommand(before, after));
  return { asset: selectedAsset, clipId: clip.id, duplicate: Boolean(existing) };
}

export async function generateAndAddElevenLabsAudio(input: TtsGenerationInput): Promise<TtsCommitResult> {
  const modelId = input.modelId?.trim() || DEFAULT_ELEVENLABS_MODEL;
  const fingerprint = buildTtsFingerprint(input.text, input.voiceId, modelId);
  const existing = useProjectStore.getState().mediaAssets.find(
    (asset) => asset.generatedAudio?.fingerprint === fingerprint,
  );
  if (existing) return commitGeneratedAudioAssetToTimeline(existing);

  const speech: SynthesizedSpeech = await synthesizeSpeech({ ...input, modelId });
  const assetId = generateId("tts-asset");
  const path = await platform.saveRecording(`${assetId}.${speech.extension}`, speech.bytes);
  const metadata = await platform.getMediaMetadata(path);
  const asset = createGeneratedAudioAsset({
    path,
    size: speech.bytes.byteLength,
    duration: metadata.duration,
    text: input.text,
    voiceId: input.voiceId,
    modelId,
  });
  // Keep the generated file identity stable for the saved project while still
  // using the normal asset factory metadata.
  asset.id = assetId;
  return commitGeneratedAudioAssetToTimeline(asset);
}
