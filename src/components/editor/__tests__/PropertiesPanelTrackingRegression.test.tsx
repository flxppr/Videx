import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PropertiesPanel } from "../PropertiesPanel";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import { useUIStore } from "@/store/uiStore";
import type { Clip, MediaAsset, Project, Track } from "@/types";

vi.mock("@/core/tracking/trackingAnalysis", () => ({
  analyzeTracking: vi.fn(),
}));

import { analyzeTracking } from "@/core/tracking/trackingAnalysis";

const videoTrack: Track = {
  id: "video-track",
  type: "video",
  name: "Video 1",
  muted: false,
  locked: false,
  visible: true,
  height: 80,
};

const videoAsset: MediaAsset = {
  id: "video-asset",
  name: "Sample video",
  path: "C:/media/sample.mp4",
  type: "video",
  duration: 5,
  width: 1920,
  height: 1080,
  size: 100,
};

const videoClip: Clip = {
  id: "video-clip",
  kind: "video",
  trackId: videoTrack.id,
  mediaId: videoAsset.id,
  startTime: 0,
  duration: 5,
  trimIn: 0,
  trimOut: 5,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  opacity: 1,
  rotation: 0,
};

const project: Project = {
  id: "project-1",
  name: "Tracking regression",
  createdAt: 1,
  updatedAt: 1,
  aspectRatio: "16:9",
  canvasWidth: 1920,
  canvasHeight: 1080,
  frameRate: 30,
  duration: 5,
  mediaAssets: [videoAsset],
};

describe("PropertiesPanel tracking selection regression", () => {
  afterEach(() => {
    useUIStore.getState().clearSelection();
    useTimelineStore.setState({ clips: [], tracks: [], gaps: [], transitions: [], captionTracks: [], epoch: 0 });
    useProjectStore.setState({ project: null, mediaAssets: [], isDirty: false });
    vi.clearAllMocks();
  });

  it("mounts with a selected video without mutating stores or starting tracking", async () => {
    useProjectStore.setState({ project, mediaAssets: [videoAsset], isDirty: false });
    useTimelineStore.setState({ clips: [videoClip], tracks: [videoTrack], gaps: [], transitions: [], captionTracks: [], epoch: 0 });
    useUIStore.setState({ selectedClipIds: [videoClip.id], selectedGapId: null, selectedTransitionId: null });

    let timelineMutations = 0;
    let projectMutations = 0;
    const unsubscribeTimeline = useTimelineStore.subscribe((next, previous) => {
      if (next.clips !== previous.clips || next.epoch !== previous.epoch) timelineMutations += 1;
    });
    const unsubscribeProject = useProjectStore.subscribe((next, previous) => {
      if (next.project !== previous.project || next.mediaAssets !== previous.mediaAssets) projectMutations += 1;
    });

    expect(() => render(<PropertiesPanel />)).not.toThrow();
    await act(async () => {});

    expect(screen.getByText("Tracking")).toBeInTheDocument();
    expect(timelineMutations).toBe(0);
    expect(projectMutations).toBe(0);
    expect(analyzeTracking).not.toHaveBeenCalled();

    await act(async () => {
      useUIStore.getState().selectClip(videoClip.id);
      useUIStore.getState().selectClip(videoClip.id);
    });
    expect(timelineMutations).toBe(0);
    expect(projectMutations).toBe(0);
    expect(analyzeTracking).not.toHaveBeenCalled();

    unsubscribeTimeline();
    unsubscribeProject();
  });
});

