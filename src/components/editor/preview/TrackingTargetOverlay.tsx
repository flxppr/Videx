import React, { useMemo } from "react";
import { usePlaybackClock } from "@/hooks/usePlaybackClock";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import { useUIStore } from "@/store/uiStore";
import { evaluateTracking } from "@/core/tracking/trackingOps";
import { canvasToScreen, type ViewportTransform } from "@/lib/utils/coordinateSystem";
import type { TrackingResult } from "@/types";

const EMPTY_TRACKING_DATA: TrackingResult[] = [];

interface TrackingTargetOverlayProps {
  canvasWidth: number;
  canvasHeight: number;
  scale: number;
  viewport: ViewportTransform;
  displayWidth: number;
  displayHeight: number;
}

/** Editor-only target marker. It is never included in native export frames. */
export const TrackingTargetOverlay = React.memo(function TrackingTargetOverlay({
  canvasWidth,
  canvasHeight,
  scale,
  viewport,
  displayWidth,
  displayHeight,
}: TrackingTargetOverlayProps) {
  const selectedClipId = useUIStore((state) => state.selectedClipIds[0]);
  const clips = useTimelineStore((state) => state.clips);
  const trackingData = useProjectStore((state) => state.project?.trackingData ?? EMPTY_TRACKING_DATA);
  const { time } = usePlaybackClock();
  const selectedClip = clips.find((clip) => clip.id === selectedClipId);

  const marker = useMemo(() => {
    if (!selectedClip) return null;
    const trackingId = selectedClip.trackingAttachment?.trackingId;
    const sourceClip = trackingId
      ? clips.find((clip) => clip.id === selectedClip.trackingAttachment?.sourceClipId)
      : selectedClip;
    const result = trackingData.find((candidate) =>
      trackingId ? candidate.id === trackingId : candidate.sourceClipId === selectedClip.id,
    );
    if (!sourceClip || !result || time < sourceClip.startTime || time > sourceClip.startTime + sourceClip.duration) return null;
    const sample = evaluateTracking(result, time - sourceClip.startTime);
    if (!sample) return null;
    return {
      x: sourceClip.x + sample.x * sourceClip.width,
      y: sourceClip.y + sample.y * sourceClip.height,
      confidence: sample.confidence,
    };
  }, [clips, selectedClip, time, trackingData]);

  if (!marker) return null;
  const screen = canvasToScreen(
    marker.x,
    marker.y,
    viewport,
    { width: canvasWidth, height: canvasHeight },
    scale,
    { x: 0, y: 0 },
  );
  return (
    <div
      data-testid="tracking-target-marker"
      className="pointer-events-none absolute z-[16]"
      style={{ left: screen.x, top: screen.y, transform: "translate(-50%, -50%)" }}
      title={`Tracking target · ${Math.round(marker.confidence * 100)}% confidence`}
    >
      <div className="h-7 w-7 rounded-full border-2 border-cyan-300/90 bg-cyan-300/10 shadow-[0_0_14px_rgba(103,232,249,0.75)]" />
      <div className="absolute left-1/2 top-1/2 h-3 w-px -translate-x-1/2 -translate-y-1/2 bg-cyan-100" />
      <div className="absolute left-1/2 top-1/2 h-px w-3 -translate-x-1/2 -translate-y-1/2 bg-cyan-100" />
    </div>
  );
});
