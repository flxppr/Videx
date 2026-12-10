import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/core/platform";
import { useHistoryStore } from "@/store/historyStore";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import type { Project } from "@/types";
import {
  buildTtsFingerprint,
  commitGeneratedAudioAssetToTimeline,
  createGeneratedAudioAsset,
  generateAndAddElevenLabsAudio,
} from "../ttsWorkflow";

const project: Project = {
  id: "project-tts",
  name: "TTS test",
  createdAt: 1,
  updatedAt: 1,
  aspectRatio: "16:9",
  canvasWidth: 1920,
  canvasHeight: 1080,
  frameRate: 30,
  duration: 0,
};

const videoTrack = {
  id: "track-video",
  type: "video" as const,
  name: "Video 1",
  muted: false,
  locked: false,
  visible: true,
  height: 80,
};

beforeEach(() => {
  useHistoryStore.getState().clear();
  useProjectStore.setState({ project, mediaAssets: [], isDirty: false });
  useTimelineStore.setState({ tracks: [videoTrack], clips: [], epoch: 0 });
});

describe("ElevenLabs generated audio workflow", () => {
  it("creates one normal asset and clip, then undoes and redoes both", () => {
    const asset = createGeneratedAudioAsset({
      path: "C:/app/voiceover.mp3",
      size: 123,
      duration: 2.5,
      text: "A voiceover",
      voiceId: "voice-1",
    });

    const first = commitGeneratedAudioAssetToTimeline(asset);
    expect(first.clipId).toBeTruthy();
    expect(useProjectStore.getState().mediaAssets).toHaveLength(1);
    expect(useTimelineStore.getState().clips).toHaveLength(1);
    expect(useTimelineStore.getState().clips[0].kind).toBe("audio");

    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().mediaAssets).toHaveLength(0);
    expect(useTimelineStore.getState().clips).toHaveLength(0);

    useHistoryStore.getState().redo();
    expect(useProjectStore.getState().mediaAssets).toHaveLength(1);
    expect(useTimelineStore.getState().clips).toHaveLength(1);
  });

  it("prevents duplicate generation but reuses an existing asset after its clip is removed", () => {
    const asset = createGeneratedAudioAsset({
      path: "C:/app/voiceover.mp3",
      size: 123,
      duration: 2.5,
      text: "A voiceover",
      voiceId: "voice-1",
    });
    const first = commitGeneratedAudioAssetToTimeline(asset);
    expect(commitGeneratedAudioAssetToTimeline(asset).duplicate).toBe(true);

    useTimelineStore.setState({ clips: [], tracks: [videoTrack], epoch: 4 });
    const reused = commitGeneratedAudioAssetToTimeline(asset);
    expect(reused.duplicate).toBe(true);
    expect(useProjectStore.getState().mediaAssets).toHaveLength(1);
    expect(useTimelineStore.getState().clips[0].mediaId).toBe(asset.id);
    expect(first.clipId).toBeTruthy();
  });

  it("persists generated provenance through the project media serializer", async () => {
    const { fromRustMediaAsset, toRustMediaAsset } = await import("@/types/serialization");
    const asset = createGeneratedAudioAsset({
      path: "C:/app/voiceover.mp3",
      size: 123,
      duration: 2.5,
      text: "Persist me",
      voiceId: "voice-1",
    });
    const roundTrip = fromRustMediaAsset(toRustMediaAsset(asset));
    expect(roundTrip.generatedAudio).toEqual(asset.generatedAudio);
  });

  it("generates, saves, probes, and commits the actual returned bytes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([9, 8, 7]).buffer,
    }));
    vi.spyOn(platform, "saveRecording").mockResolvedValue("C:/app/generated.mp3");
    vi.spyOn(platform, "getMediaMetadata").mockResolvedValue({ duration: 3, width: 0, height: 0 });

    const result = await generateAndAddElevenLabsAudio({
      apiKey: "secret",
      voiceId: "voice-1",
      text: "Generated once",
    });

    expect(result.duplicate).toBe(false);
    expect(useProjectStore.getState().mediaAssets[0].path).toBe("C:/app/generated.mp3");
    expect(useTimelineStore.getState().clips[0].duration).toBe(3);
    expect(buildTtsFingerprint("Generated once", "voice-1")).toBe(
      useProjectStore.getState().mediaAssets[0].generatedAudio?.fingerprint,
    );
  });
});
