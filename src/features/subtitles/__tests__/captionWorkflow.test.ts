import { describe, expect, it } from "vitest";
import { buildCaptionArtifacts } from "../captionWorkflow";
import { CaptionTimelineSnapshotCommand } from "@/core/history/commands/CaptionCommands";
import { CommandJournal } from "@/core/history/CommandJournal";
import { CAPTION_MODEL_VERSION, DEFAULT_CAPTION_STYLE, type CaptionTrack } from "@/types/captions";
import { toRustProject, validateAndMigrateProjectPayload } from "@/types/serialization";
import type { Project, TextClip } from "@/types";

describe("caption workflow", () => {
  const mediaClip = { id: "video-1", startTime: 5, duration: 4, trimIn: 0 };

  it("maps Whisper word timestamps into clip-relative cues and words", () => {
    const artifacts = buildCaptionArtifacts([
      {
        id: "segment-1",
        text: "Hello world",
        words: [
          { word: "Hello", startMs: 100, endMs: 500, probability: 0.9 },
          { word: "world", startMs: 600, endMs: 1100, probability: 0.95 },
        ],
      },
    ], mediaClip, "standard");

    expect(artifacts).toHaveLength(1);
    expect(artifacts[0].cue.startTicks).toBe(5_100_000);
    expect(artifacts[0].cue.endTicks).toBe(6_100_000);
    expect(artifacts[0].cue.words).toEqual([
      { word: "Hello", start: 0, end: 0.4, probability: 0.9 },
      { word: "world", start: 0.5, end: 1, probability: 0.95 },
    ]);
    expect(artifacts[0].words).toEqual(artifacts[0].cue.words);
  });

  it("keeps regeneration in one undoable caption/timeline transaction", () => {
    const track: CaptionTrack = {
      id: "captions",
      captionModelVersion: CAPTION_MODEL_VERSION,
      name: "Captions",
      visible: true,
      locked: false,
      defaultStyle: { ...DEFAULT_CAPTION_STYLE },
      cues: [],
    };
    const before = { captionTracks: [track], activeCaptionTrackId: track.id, clips: [] as any[], epoch: 0 };
    const clip = { id: "caption-clip", kind: "text", trackId: "text-track", text: "Hello" } as any;
    const after = {
      ...before,
      captionTracks: [{ ...track, cues: [artifactsCue()] }],
      clips: [clip],
    };
    const journal = new CommandJournal({ maxSize: 10, enableCoalescing: false, coalescingWindowMs: 0 });
    const command = new CaptionTimelineSnapshotCommand(before, after, "Auto-Generate Captions");
    const applied = journal.execute(command, before);
    expect(applied.captionTracks[0].cues).toHaveLength(1);
    expect(applied.clips).toHaveLength(1);
    const undone = journal.undo(applied);
    expect(undone.captionTracks[0].cues).toHaveLength(0);
    expect(undone.clips).toHaveLength(0);
    const redone = journal.redo(undone);
    expect(redone.captionTracks[0].cues[0].text).toBe("Hello");
  });

  it("round-trips word timestamps, style overrides, and clip keyframes", () => {
    const cue = artifactsCue();
    const track: CaptionTrack = {
      id: "captions",
      captionModelVersion: CAPTION_MODEL_VERSION,
      name: "Captions",
      visible: true,
      locked: false,
      defaultStyle: { ...DEFAULT_CAPTION_STYLE },
      cues: [cue],
    };
    const clip = {
      id: "caption-clip",
      kind: "text",
      trackId: "text-track",
      mediaId: "",
      startTime: 0,
      duration: 1,
      trimIn: 0,
      trimOut: 1,
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      opacity: 1,
      rotation: 0,
      text: cue.text,
      textRole: "caption",
      captionCueId: cue.id,
      words: cue.words,
      fontFamily: "Inter Variable",
      fontSize: 36,
      color: "#fff",
      align: "center",
      valign: "middle",
      lineHeight: 1.2,
      paddingX: 0,
      paddingY: 0,
      visualKeyframes: { x: [{ id: "x1", time: 0, value: 10 }] },
    } as unknown as TextClip;
    const project: Project = {
      id: "project",
      name: "Caption project",
      createdAt: 1,
      updatedAt: 1,
      aspectRatio: "16:9",
      canvasWidth: 1920,
      canvasHeight: 1080,
      frameRate: 30,
      duration: 1,
    };
    const rust = toRustProject(project, { captionTracks: [track], clips: [clip], tracks: [{ id: "text-track", type: "text", name: "Captions", muted: false, locked: false, visible: true, height: 60 } as any], updateModifiedTime: false });
    const reopened = validateAndMigrateProjectPayload(rust);
    expect(reopened.captionTracks?.[0].cues[0].words?.[0].word).toBe("Hello");
    expect((reopened.clips[0] as any).captionCueId).toBe(cue.id);
    expect((reopened.clips[0] as any).visualKeyframes.x[0].value).toBe(10);
  });
});

function artifactsCue() {
  return {
    id: "cue-1",
    startTicks: 0,
    endTicks: 1_000_000,
    text: "Hello",
    words: [{ word: "Hello", start: 0, end: 0.5, probability: 0.9 }],
    styleOverride: { color: "#facc15" },
    styleVersion: 1,
  };
}
