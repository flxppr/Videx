import React, { useEffect } from "react";
// @ts-ignore - react-dnd types issue
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { EditorLayout } from "@/components/editor/EditorLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { usePlaybackControls } from "@/hooks/usePlaybackClock";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useGlobalSelectionDeselect } from "@/hooks/useGlobalSelectionDeselect";
import { useTimelineStore } from "@/store/timelineStore";
import { getTimelineContentEnd } from "@/lib/timeline/timelineClip";

interface EditorScreenProps {
  onRequestClose?: () => void;
}

export const EditorScreen: React.FC<EditorScreenProps> = ({ onRequestClose }) => {
  useKeyboardShortcuts();
  useGlobalSelectionDeselect();
  const { setDuration } = usePlaybackControls();
  const clips = useTimelineStore((s) => s.clips);
  const timelineDuration = getTimelineContentEnd(clips);

  useEffect(() => {
    setDuration(timelineDuration);
  }, [setDuration, timelineDuration]);

  // Force page/preview rendering when the editor screen mounts
  useEffect(() => {
    import("@/components/editor/preview/NativeProgramPreview")
      .then(({ forceRepaintNativeProgramPreview }) => {
        forceRepaintNativeProgramPreview();
      })
      .catch(() => {});
  }, []);

  return (
    <ErrorBoundary>
      <DndProvider backend={HTML5Backend}>
        <div className="w-full h-full overflow-hidden">
          <EditorLayout onRequestClose={onRequestClose} />
        </div>
      </DndProvider>
    </ErrorBoundary>
  );
};
