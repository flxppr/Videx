import { useState, useEffect, useCallback, useRef, RefObject } from "react";
import { useDragLayer } from "react-dnd";
import { listen } from "@tauri-apps/api/event";
import { useTimelineStore } from "@/store/timelineStore";
import { useProjectStore } from "@/store/projectStore";
import { createClipFromAsset } from "@/lib/timeline/timelineClip";
import { autoAdaptSequenceForFirstVisualClip } from "@/lib/timeline/sequenceAutoAspect";
import { DEFAULT_PLACEMENT_POLICY, resolveClipStartTime, resolvePreferredTrackId, resolveTargetTrackType } from "@/lib/timeline/placementPolicy";
import { importMediaPaths } from "@/hooks/useMediaImport";

export function useTimelineTauriDrop(containerRef: RefObject<HTMLDivElement | null>) {
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const isProcessingDropRef = useRef(false);

  const { project, updateProject } = useProjectStore();
  const { addClip, addTrack } = useTimelineStore();

  // Monitor drag state from MediaTab
  const { isDragging: isMediaDragging } = useDragLayer((monitor) => ({
    isDragging: monitor.isDragging() && monitor.getItemType() === "MEDIA_ASSET",
  }));

  useEffect(() => {
    setIsDraggingMedia(isMediaDragging);
  }, [isMediaDragging]);

  const handleTauriFileDrop = useCallback(
    async (paths: string[]) => {
      // Import once through the same path used by the media library so image
      // durations, metadata, posters, corrupt-file handling, and offline
      // validation stay consistent across both drop targets.
      await importMediaPaths(paths);

      for (const filePath of paths) {
        try {
          const asset = useProjectStore
            .getState()
            .mediaAssets.find((candidate) => candidate.path === filePath);
          if (!asset) continue;

          const dropTime = resolveClipStartTime({
            intent: "timeline_end",
            timelineEndTime: useTimelineStore.getState().getTimelineEndTime(),
          });

          // Add clip to timeline at end
          const targetTrackType = resolveTargetTrackType(asset);
          let targetTrackId = resolvePreferredTrackId({
            tracks: useTimelineStore.getState().tracks,
            asset,
          });

          // If no track exists for this type, create one
          if (!targetTrackId) {
            addTrack(targetTrackType);
            targetTrackId = resolvePreferredTrackId({
              tracks: useTimelineStore.getState().tracks,
              asset,
            });
          }

          if (targetTrackId) {
            if (DEFAULT_PLACEMENT_POLICY.autoAdaptSequenceForFirstVisualClip) {
              const activeClips = useTimelineStore.getState().clips;
              const currentProject = useProjectStore.getState().project;
              autoAdaptSequenceForFirstVisualClip({
                project: currentProject,
                existingClips: activeClips,
                asset,
                updateProject,
              });
            }
            const nextProject = useProjectStore.getState().project;

            const newClip = createClipFromAsset({
              asset,
              trackId: targetTrackId,
              startTime: dropTime,
              width: nextProject?.canvasWidth || project?.canvasWidth || 1920,
              height: nextProject?.canvasHeight || project?.canvasHeight || 1080,
            });

            addClip(newClip);
          }
        } catch (error) {
          // Platform-aware filename extraction in error message
          const pathParts = filePath.replace(/\\/g, "/").split("/");
          const filename = pathParts.pop() || "file";
          console.error(`[Timeline] Failed to import ${filePath}:`, error);
          useProjectStore.getState().showToast(`Failed to import ${filename}`, "error");
        }
      }
    },
    [addClip, addTrack, project, updateProject],
  );

  // Listen for drag events and handle file drops
  useEffect(() => {
    let isMounted = true;
    const unlistenFns: Array<() => void | Promise<void>> = [];

    const setupListener = async () => {
      try {
        // Listen for drag over
        const unlistenHover = await listen<{ position: { x: number; y: number } }>("tauri://drag-over", (event) => {
          if (!isMounted || !containerRef.current) return;

          const rect = containerRef.current.getBoundingClientRect();
          const { x, y } = event.payload.position;

          // Check if mouse is over this container
          const isOver = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
          setIsDraggingOver(isOver);
        });
        if (isMounted) unlistenFns.push(unlistenHover);
        else void Promise.resolve(unlistenHover()).catch(() => {});

        // Listen for drop and process files
        const unlistenDrop = await listen<{
          paths: string[];
          position: { x: number; y: number };
        }>("tauri://drag-drop", async (event) => {
          if (!isMounted) return;
          setIsDraggingOver(false);

          if (!containerRef.current || isProcessingDropRef.current) {
            return;
          }

          const rect = containerRef.current.getBoundingClientRect();
          const { x, y } = event.payload.position;

          // Check if dropped over this container
          const isOver = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

          if (isOver) {
            isProcessingDropRef.current = true;
            try {
              await handleTauriFileDrop(event.payload.paths);
            } finally {
              isProcessingDropRef.current = false;
            }
          }
        });
        if (isMounted) unlistenFns.push(unlistenDrop);
        else void Promise.resolve(unlistenDrop()).catch(() => {});

        // Listen for drag cancelled
        const unlistenCancel = await listen("tauri://drag-cancelled", () => {
          if (!isMounted) return;
          setIsDraggingOver(false);
        });
        if (isMounted) unlistenFns.push(unlistenCancel);
        else void Promise.resolve(unlistenCancel()).catch(() => {});
      } catch (error) {
        console.error("[Timeline] Failed to setup drag listeners:", error);
      }
    };

    setupListener();

    return () => {
      isMounted = false;
      unlistenFns.forEach((fn) => {
        try {
          void Promise.resolve(fn()).catch(() => {});
        } catch (e) {
          // Ignore cleanup errors
        }
      });
      unlistenFns.length = 0;
    };
  }, [handleTauriFileDrop, containerRef]);

  return { isDraggingOver, isDraggingMedia };
}
