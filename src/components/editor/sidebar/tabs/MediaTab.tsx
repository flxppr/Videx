import React, { useState, useCallback, useMemo } from "react";
import { CloudUpload, AlertTriangle, Smartphone, Search, X } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { useMediaImport } from "@/hooks/useMediaImport";
import { useFileDrop } from "@/hooks/useFileDrop";
import { useProjectStore } from "@/store/projectStore";
import { useUIStore } from "@/store/uiStore";
import { useTimelineStore } from "@/store/timelineStore";
import { useHistoryStore } from "@/store/historyStore";
import { RippleDeleteCommand } from "@/core/history/commands/RippleDeleteCommand";
import { DeleteClipCommand } from "@/core/history/commands/DeleteClipCommand";
import type { VideoMetadata } from "@/types";
import type { MediaTabProps } from "../types";
import { MediaCard } from "@/components/ui/MediaCard";
import { importMediaPaths } from "@/hooks/useMediaImport";

export const MediaTab: React.FC<MediaTabProps> = ({ onAddToTimeline }) => {
  const { mediaAssets, removeMediaAsset } = useProjectStore();
  const { importMedia, isLoading } = useMediaImport();
  // previewMediaId is used for visual selection state only.
  // Preview rendering is now timeline-driven, not media-selection driven.
  const { setPreviewMedia, previewMediaId } = useUIStore();
  const { clips } = useTimelineStore();
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    mediaId: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "video" | "audio" | "image">("all");

  // Track which media assets are used in the timeline
  const usedMediaIds = useMemo(() => {
    return new Set(clips.map((clip) => clip.mediaId));
  }, [clips]);

  const missingAssets = useMemo(() => {
    return mediaAssets.filter((a) => a.isMissing);
  }, [mediaAssets]);

  const filteredAssets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return mediaAssets.filter((asset) => {
      if (typeFilter !== "all" && asset.type !== typeFilter) return false;
      if (!query) return true;
      return `${asset.name} ${asset.path}`.toLowerCase().includes(query);
    });
  }, [mediaAssets, searchQuery, typeFilter]);

  const handleTauriFileDrop = useCallback(
    async (paths: string[]) => {
      await importMediaPaths(paths);
    },
    [],
  );

  // Use the file drop hook
  const { containerRef, isDraggingOver } = useFileDrop({
    onDrop: handleTauriFileDrop,
    enabled: true,
  });

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 flex flex-col overflow-hidden transition-colors duration-200 ${isDraggingOver ? "bg-accent/5" : ""}`}
    >
      {isDraggingOver && (
        <div
          className="pointer-events-none absolute inset-1 z-20 flex items-center justify-center rounded-md border border-dashed border-accent/80 bg-surface-app/90 text-xs font-semibold text-accent shadow-lg"
          data-testid="media-drop-overlay"
        >
          <span className="flex items-center gap-2">
            <CloudUpload className="h-4 w-4" />
            Drop media to import
          </span>
        </div>
      )}

      <div className="flex items-center gap-1 border-b border-border p-1">
        <Button
          variant="secondary"
          size="sm"
          className="flex-1 border-dashed cursor-pointer"
          onClick={importMedia}
          disabled={isLoading}
        >
          <CloudUpload className="w-4 h-4" />
          {isLoading ? "Importing..." : "Import Media"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="border-dashed cursor-pointer text-accent hover:bg-accent/10 px-2.5 shrink-0"
          onClick={() => useUIStore.getState().setTransferModal(true)}
          title="Transfer from Phone (Local WiFi)"
        >
          <Smartphone className="w-4 h-4" />
        </Button>
      </div>

      <div className="space-y-1 border-b border-border/70 p-1">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search media"
            aria-label="Search media"
            className="h-7 w-full rounded border border-border bg-surface-app pl-7 pr-7 text-[11px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent/70 focus:ring-1 focus:ring-accent/30"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear media search"
              onClick={() => setSearchQuery("")}
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1" role="toolbar" aria-label="Media type filter">
          {(["all", "video", "audio", "image"] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={typeFilter === type}
              onClick={() => setTypeFilter(type)}
              className={`rounded px-2 py-1 text-[10px] capitalize transition-colors ${typeFilter === type ? "bg-accent/15 text-accent" : "text-text-muted hover:bg-surface-raised hover:text-text-primary"}`}
            >
              {type === "all" ? "All" : `${type}s`}
            </button>
          ))}
          <span className="ml-auto text-[10px] tabular-nums text-text-muted">
            {filteredAssets.length}/{mediaAssets.length}
          </span>
        </div>
      </div>

      {missingAssets.length > 0 && (
        <div
          data-testid="missing-media-banner"
          className="m-1.5 p-2 bg-red-950/40 border border-red-500/30 rounded-lg flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-1.5 text-xs text-red-300">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            <span className="font-medium">
              {missingAssets.length} offline file
              {missingAssets.length > 1 ? "s" : ""}
            </span>
          </div>
          <Button
            variant="secondary"
            size="xs"
            className="text-[10px] h-6 px-2 border-red-500/40 text-red-200 hover:bg-red-500/20 cursor-pointer"
            onClick={() => {
              if (missingAssets[0]) {
                void useProjectStore
                  .getState()
                  .promptRelinkMedia(missingAssets[0].id);
              }
            }}
          >
            Relink...
          </Button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {mediaAssets.length === 0 ? (
          <EmptyState
            icon={CloudUpload}
            title="No media imported"
            description="Import videos, audio, or images to get started"
          />
        ) : filteredAssets.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No matching media"
            description="Try a different name or media type"
          />
        ) : (
          <div className="grid grid-cols-2 gap-2 p-1">
            {filteredAssets.map((asset) => (
              <MediaCard
                key={asset.id}
                asset={asset}
                isSelected={previewMediaId === asset.id}
                isUsedInTimeline={usedMediaIds.has(asset.id)}
                onClick={() => setPreviewMedia(asset.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    mediaId: asset.id,
                  });
                }}
                onAddToTimeline={() => onAddToTimeline?.(asset, "media")}
              />
            ))}
          </div>
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          items={[
            {
              label: "Relink Media...",
              onClick: () => {
                const targetMediaId = contextMenu.mediaId;
                setContextMenu(null);
                void useProjectStore
                  .getState()
                  .promptRelinkMedia(targetMediaId);
              },
            },
            usedMediaIds.has(contextMenu.mediaId)
              ? {
                  label: "Remove from Timeline",
                  onClick: () => {
                    const {
                      normalizeTrack,
                      removeEmptyNonMainTracks,
                      withBatch,
                    } = useTimelineStore.getState();
                    const { execute, beginTransaction, commitTransaction } =
                      useHistoryStore.getState();
                    const affectedTracks = new Set<string>();

                    // Find all clips using this media asset
                    const clipsToRemove = clips.filter(
                      (c) => c.mediaId === contextMenu.mediaId,
                    );

                    // Use transaction to group all deletes into a single undo/redo unit
                    beginTransaction("Remove from Timeline");

                    // Remove all clips using this asset
                    const { rippleEditEnabled } = useTimelineStore.getState();
                    clipsToRemove.forEach((clip) => {
                      affectedTracks.add(clip.trackId);
                      // Use ripple delete if ripple mode is enabled, otherwise regular delete
                      if (rippleEditEnabled) {
                        execute(new RippleDeleteCommand(clip.id));
                      } else {
                        execute(new DeleteClipCommand(clip.id));
                      }
                    });

                    commitTransaction();

                    // Remove empty tracks after deletion (not part of undo/redo)
                    withBatch(() => {
                      removeEmptyNonMainTracks(Array.from(affectedTracks));
                    });
                  },
                }
              : {
                  label: "Add to Track",
                  onClick: () => {
                    const asset = mediaAssets.find(
                      (a) => a.id === contextMenu.mediaId,
                    );
                    if (asset) onAddToTimeline?.(asset, "media");
                  },
                },
            {
              label: "Delete",
              onClick: () => removeMediaAsset(contextMenu.mediaId),
              danger: true,
            },
          ]}
          position={{ x: contextMenu.x, y: contextMenu.y }}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
