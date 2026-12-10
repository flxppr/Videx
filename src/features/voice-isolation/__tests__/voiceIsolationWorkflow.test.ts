import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/core/platform";
import { useHistoryStore } from "@/store/historyStore";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import { fromRustMediaAsset, toRustMediaAsset, toRustProject } from "@/types/serialization";
import type { Clip, MediaAsset, Project } from "@/types";
import {
  buildVoiceIsolationFingerprint,
  commitVoiceIsolationAsset,
  createVoiceIsolationAsset,
  generateIsolatedVoiceAsset,
} from "../voiceIsolationWorkflow";

const project: Project = {
  id: "project-isolation",
  name: "Isolation test",
  createdAt: 1,
  updatedAt: 1,
  aspectRatio: "16:9",
  canvasWidth: 1920,
  canvasHeight: 1080,
  frameRate: 30,
  duration: 10,
};

const sourceAsset: MediaAsset = {
  id: "asset-video",
  name: "interview.mp4",
  path: "C:/media/interview.mp4",
  type: "video",
  duration: 10,
  width: 1920,
  height: 1080,
  size: 20,
};

const sourceClip: Clip = {
  id: "clip-video",
  kind: "video",
  trackId: "track-video",
  mediaId: sourceAsset.id,
  name: sourceAsset.name,
  startTime: 2,
  duration: 6,
  trimIn: 1,
  trimOut: 7,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  opacity: 1,
  rotation: 0,
  volume: 1,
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

const isolatedSpeech = {
  bytes: new Uint8Array([4, 5, 6]),
  mimeType: "audio/mpeg",
  extension: "mp3" as const,
};

function makeAsset(): MediaAsset {
  return createVoiceIsolationAsset({
    path: "C:/app/isolated.mp3",
    size: 3,
    duration: 6,
    speech: isolatedSpeech,
    sourceAsset,
    sourceClip,
  });
}

beforeEach(() => {
  useHistoryStore.getState().clear();
  useProjectStore.setState({ project, mediaAssets: [sourceAsset], isDirty: false });
  useTimelineStore.setState({ tracks: [videoTrack], clips: [sourceClip], epoch: 0 });
});

describe("Voice Isolation workflow", () => {
  it("creates a derivative asset with source clip and asset provenance", () => {
    const asset = makeAsset();
    expect(asset.type).toBe("audio");
    expect(asset.generatedDerivative).toMatchObject({
      provider: "elevenlabs",
      operation: "voice-isolation",
      sourceAssetId: sourceAsset.id,
      sourceClipId: sourceClip.id,
      sourceTrimIn: 1,
      sourceTrimOut: 7,
    });
  });

  it("reuses an existing result instead of reading or calling the API again", async () => {
    const existing = makeAsset();
    useProjectStore.setState({ mediaAssets: [sourceAsset, existing] });
    const readFile = vi.spyOn(platform, "readFile");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateIsolatedVoiceAsset({
      apiKey: "secret",
      sourceAsset,
      sourceClip,
    });

    expect(result).toEqual({ asset: existing, duplicate: true });
    expect(readFile).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads, isolates, saves, and probes a new source result", async () => {
    vi.spyOn(platform, "readFile").mockResolvedValue(new Uint8Array([1, 2, 3]));
    vi.spyOn(platform, "saveRecording").mockResolvedValue("C:/app/isolated.mp3");
    vi.spyOn(platform, "getMediaMetadata").mockResolvedValue({ duration: 6, width: 0, height: 0 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "audio/mpeg" },
      arrayBuffer: async () => new Uint8Array([4, 5, 6]).buffer,
    }));

    const result = await generateIsolatedVoiceAsset({ apiKey: "secret", sourceAsset, sourceClip });
    expect(result.duplicate).toBe(false);
    expect(result.asset.path).toBe("C:/app/isolated.mp3");
    expect(result.asset.generatedDerivative?.fingerprint).toBe(buildVoiceIsolationFingerprint(sourceAsset, sourceClip));
  });

  it("replaces video audio non-destructively and restores the exact source on undo/redo", () => {
    const isolated = makeAsset();
    const before = JSON.parse(JSON.stringify(useTimelineStore.getState().clips));
    commitVoiceIsolationAsset(isolated, sourceClip, sourceAsset, "replace");
    const after = useTimelineStore.getState();
    expect(after.clips).toHaveLength(2);
    expect(after.clips.find((clip) => clip.id === sourceClip.id)?.volume).toBe(0);
    expect(after.clips.find((clip) => clip.id !== sourceClip.id)?.detachedFromClipId).toBe(sourceClip.id);
    expect(useProjectStore.getState().mediaAssets).toHaveLength(2);

    useHistoryStore.getState().undo();
    expect(useTimelineStore.getState().clips).toEqual(before);
    expect(useProjectStore.getState().mediaAssets).toEqual([sourceAsset]);

    useHistoryStore.getState().redo();
    expect(useTimelineStore.getState().clips).toHaveLength(2);
    expect(useProjectStore.getState().mediaAssets).toHaveLength(2);
  });

  it("keeps a generated result and credentials separate across project serialization", () => {
    const isolated = makeAsset();
    const rust = toRustProject(project, { mediaAssets: [sourceAsset, isolated], tracks: [videoTrack], clips: [sourceClip] });
    const payload = JSON.stringify(rust);
    expect(payload).toContain("voice-isolation");
    expect(payload).toContain(sourceAsset.id);
    expect(payload).not.toContain("secret-api-key");
    expect(fromRustMediaAsset(toRustMediaAsset(isolated)).generatedDerivative).toEqual(isolated.generatedDerivative);
  });
});
