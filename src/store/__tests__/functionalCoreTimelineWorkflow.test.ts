import { beforeEach, describe, expect, it } from "vitest";
import {
  AddClipCommand,
  DeleteClipCommand,
  MoveClipCommand,
  SplitClipCommand,
  TimelineTrimCommand,
} from "@/core/history/commands";
import { useHistoryStore } from "../historyStore";
import { useProjectStore } from "../projectStore";
import { useTimelineStore } from "../timelineStore";
import { toRustProject, validateAndMigrateProjectPayload } from "@/types/serialization";
import type { Clip, MediaAsset, Track } from "@/types";

const track: Track = {
  id: "video-track-1",
  type: "video",
  name: "Video 1",
  muted: false,
  locked: false,
  visible: true,
  height: 64,
};

const makeClip = (
  id: string,
  startTime: number,
  duration: number,
  mediaId: string,
): Clip => ({
  id,
  trackId: track.id,
  mediaId,
  startTime,
  duration,
  trimIn: 0,
  trimOut: duration,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  opacity: 1,
  rotation: 0,
  kind: "video",
});

describe("functional core timeline workflow", () => {
  beforeEach(() => {
    useHistoryStore.getState().clear();
    useTimelineStore.setState({
      tracks: [track],
      clips: [],
      transitions: [],
      gaps: [],
      mainVideoTrackId: track.id,
      epoch: 0,
    });
    useProjectStore.setState({
      project: {
        id: "workflow-project",
        name: "Workflow",
        createdAt: 1,
        updatedAt: 1,
        aspectRatio: "16:9",
        canvasWidth: 1920,
        canvasHeight: 1080,
        frameRate: 30,
        duration: 12,
      },
      mediaAssets: [
        {
          id: "media-a",
          name: "A-roll.mp4",
          path: "C:/media/a-roll.mp4",
          type: "video",
          duration: 12,
          size: 100,
        } satisfies MediaAsset,
        {
          id: "media-b",
          name: "B-roll.mp4",
          path: "C:/media/b-roll.mp4",
          type: "video",
          duration: 8,
          size: 100,
        } satisfies MediaAsset,
      ],
    });
  });

  it("supports move, trim, split, delete, add, undo/redo, and project reopen", () => {
    const history = useHistoryStore.getState();
    const original = makeClip("clip-a", 0, 8, "media-a");
    const addedLater = makeClip("clip-b", 8, 3, "media-b");

    // Import + add to timeline.
    history.execute(new AddClipCommand(original));
    expect(useTimelineStore.getState().clips).toHaveLength(1);

    // Move the clip, then trim it from eight seconds to six seconds.
    history.execute(new MoveClipCommand(original.id, track.id, track.id, 0, 1));
    const moved = useTimelineStore.getState().clips;
    const trimmed = moved.map((clip) =>
      clip.id === original.id ? { ...clip, duration: 6, trimOut: 6 } : clip,
    );
    history.execute(new TimelineTrimCommand(moved, trimmed, [], []));
    expect(useTimelineStore.getState().clips[0]).toMatchObject({
      startTime: 1,
      duration: 6,
      trimOut: 6,
    });

    // Split at the playhead, delete the left part, and add another clip.
    const splitSource = useTimelineStore.getState().clips[0];
    const split = new SplitClipCommand(splitSource.id, 4, 30, splitSource);
    history.execute(split);
    const splitIds = [split.getLeftClipId(), split.getRightClipId()];
    expect(splitIds.every(Boolean)).toBe(true);
    expect(useTimelineStore.getState().clips).toHaveLength(2);

    history.execute(new DeleteClipCommand(split.getLeftClipId()!));
    history.execute(new AddClipCommand(addedLater));
    const finalClips = useTimelineStore.getState().clips;
    expect(finalClips.map((clip) => clip.id)).toEqual([
      split.getRightClipId(),
      addedLater.id,
    ]);
    expect(finalClips[0]).toMatchObject({ startTime: 4, duration: 3 });
    expect(finalClips[1]).toMatchObject({ startTime: 8, duration: 3 });

    // Every edit above is one undoable history entry. Undo back to the empty
    // timeline, then redo the complete sequence and compare the final state.
    const expectedFinal = finalClips.map((clip) => ({
      id: clip.id,
      startTime: clip.startTime,
      duration: clip.duration,
      trimIn: clip.trimIn,
      trimOut: clip.trimOut,
    }));
    for (let index = 0; index < 6; index += 1) history.undo();
    expect(useTimelineStore.getState().clips).toHaveLength(0);
    expect(useHistoryStore.getState().state.canRedo).toBe(true);
    for (let index = 0; index < 6; index += 1) history.redo();

    expect(useTimelineStore.getState().clips.map((clip) => ({
      id: clip.id,
      startTime: clip.startTime,
      duration: clip.duration,
      trimIn: clip.trimIn,
      trimOut: clip.trimOut,
    }))).toEqual(expectedFinal);

    // Simulate the .videx save/open boundary and verify the timeline survives.
    const project = useProjectStore.getState().project!;
    const saved = toRustProject(project, {
      mediaAssets: useProjectStore.getState().mediaAssets,
      tracks: useTimelineStore.getState().tracks,
      clips: useTimelineStore.getState().clips,
      transitions: useTimelineStore.getState().transitions,
      gaps: useTimelineStore.getState().gaps,
      mainVideoTrackId: useTimelineStore.getState().mainVideoTrackId,
      updateModifiedTime: false,
    });
    const reopened = validateAndMigrateProjectPayload(saved);
    expect(reopened.mainVideoTrackId).toBe(track.id);
    expect(reopened.tracks.map((item) => item.id)).toEqual([track.id]);
    expect(reopened.clips.map((clip) => ({
      id: clip.id,
      trackId: clip.trackId,
      startTime: clip.startTime,
      duration: clip.duration,
      trimIn: clip.trimIn,
      trimOut: clip.trimOut,
    }))).toEqual(expectedFinal.map((clip) => ({
      ...clip,
      trackId: track.id,
    })));
  });
});

