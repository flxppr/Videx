import React, { useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Crosshair, Link2, Loader2, Plus, RotateCcw, Trash2, Unlink } from "lucide-react";
import type { Clip, MediaAsset, TrackingMode, TrackingResult } from "@/types";
import { useProjectStore } from "@/store/projectStore";
import { useTimelineStore } from "@/store/timelineStore";
import { useHistoryStore } from "@/store/historyStore";
import { usePlaybackClock } from "@/hooks/usePlaybackClock";
import { analyzeTracking } from "@/core/tracking/trackingAnalysis";
import { attachTrackingToClip, detachTrackingFromClip, hasEquivalentTrackingResult } from "@/core/tracking/trackingOps";
import { TrackingSnapshotCommand } from "@/core/history/commands/TrackingCommands";
import { PropertySection } from "./primitives/PropertySection";

interface TrackingSectionProps {
  selectedClip: Clip;
  selectedAsset?: MediaAsset;
}

// Zustand's snapshot must be referentially stable. Do not use `?? []` in a
// selector: when older projects have no trackingData field, that expression
// creates a new array on every getSnapshot and React can enter an update loop.
const EMPTY_TRACKING_DATA: TrackingResult[] = [];

function isTextClip(clip: Clip): boolean {
  return clip.kind === "text" || clip.kind === "text-template" || "text" in clip;
}

function friendlyTrackingError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/model.*not found/i.test(message)) return "The local face model is not installed. Download it in Settings → Whisper/AI Models, then retry.";
  if (/cancel/i.test(message)) return "Tracking cancelled.";
  if (/decoder|decode|codec|file/i.test(message)) return "This media could not be decoded. Check that the source file is available and supported.";
  return message || "Tracking failed. Try a shorter clip or a different target.";
}

export function TrackingSection({ selectedClip, selectedAsset }: TrackingSectionProps) {
  const project = useProjectStore((state) => state.project);
  const trackingData = useProjectStore((state) => state.project?.trackingData ?? EMPTY_TRACKING_DATA);
  const clips = useTimelineStore((state) => state.clips);
  const execute = useHistoryStore((state) => state.execute);
  const { time: currentTime } = usePlaybackClock();
  const [mode, setMode] = useState<TrackingMode>("face");
  const [objectX, setObjectX] = useState("0.5");
  const [objectY, setObjectY] = useState("0.5");
  const [selectedTrackingId, setSelectedTrackingId] = useState<string>("");
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [downloadingModel, setDownloadingModel] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const isSource = selectedAsset?.type === "video" || selectedClip.kind === "video";
  const isTarget = isTextClip(selectedClip);
  const sourceResults = useMemo(
    () => trackingData.filter((result) => result.sourceClipId === selectedClip.id),
    [trackingData, selectedClip.id],
  );
  const selectedResult = trackingData.find((result) => result.id === selectedTrackingId);
  const attached = selectedClip.trackingAttachment;

  if (!isSource && !isTarget) return null;

  const handleAnalyze = async () => {
    if (!selectedAsset?.path || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setProgress(0);
    setPhase("Preparing frames");
    setError(null);
    setNotice(null);
    try {
      const result = await analyzeTracking(
        {
          clipId: selectedClip.id,
          assetId: selectedClip.mediaId,
          mediaPath: selectedAsset.path,
          duration: selectedClip.duration,
          mode,
          sourceWidth: selectedAsset.width,
          sourceHeight: selectedAsset.height,
          objectPoint: { x: Number(objectX), y: Number(objectY) },
        },
        {
          signal: controller.signal,
          onProgress: (state) => {
            setProgress(state.progress);
            setPhase(state.phase === "decoding" ? "Reading video frames" : "Analyzing motion");
          },
        },
      );
      const before = [...trackingData];
      if (hasEquivalentTrackingResult(before, result)) {
        setNotice("An identical tracking result already exists for this clip.");
        return;
      }
      execute(
        new TrackingSnapshotCommand(
          { clips, trackingData: before },
          { clips, trackingData: [...before, result] },
          mode === "face" ? "Analyze Face Tracking" : "Analyze Object Tracking",
        ),
      );
      setSelectedTrackingId(result.id);
      setNotice(result.status === "partial" ? "Tracking completed with lost-target gaps." : "Tracking data saved to the project.");
    } catch (analysisError) {
      if ((analysisError as DOMException)?.name === "AbortError") setNotice("Tracking cancelled.");
      else setError(friendlyTrackingError(analysisError));
    } finally {
      abortRef.current = null;
      setRunning(false);
      setProgress(0);
      setPhase("");
    }
  };

  const clearResult = (resultId: string) => {
    const before = [...trackingData];
    const afterClips = clips.map((clip) =>
      clip.trackingAttachment?.trackingId === resultId ? detachTrackingFromClip(clip) : clip,
    );
    execute(
      new TrackingSnapshotCommand(
        { clips, trackingData: before },
        { clips: afterClips, trackingData: before.filter((result) => result.id !== resultId) },
        "Clear Tracking Data",
      ),
    );
    if (selectedTrackingId === resultId) setSelectedTrackingId("");
  };

  const attach = () => {
    if (!selectedResult) return;
    const sourceClip = clips.find((clip) => clip.id === selectedResult.sourceClipId);
    if (!sourceClip) {
      setError("The source clip for this tracking result is missing.");
      return;
    }
    try {
      const nextClip = attachTrackingToClip(
        selectedClip,
        sourceClip,
        selectedResult,
        project?.canvasWidth ?? 1920,
        project?.canvasHeight ?? 1080,
      );
      execute(
        new TrackingSnapshotCommand(
          { clips, trackingData },
          { clips: clips.map((clip) => (clip.id === selectedClip.id ? nextClip : clip)), trackingData },
          "Attach Tracking to Text",
        ),
      );
      setError(null);
      setNotice("Text is now driven by tracking keyframes. Authored keyframes were preserved.");
    } catch (attachmentError) {
      setError(friendlyTrackingError(attachmentError));
    }
  };

  const detach = () => {
    execute(
      new TrackingSnapshotCommand(
        { clips, trackingData },
        { clips: clips.map((clip) => (clip.id === selectedClip.id ? detachTrackingFromClip(clip) : clip)), trackingData },
        "Detach Tracking",
      ),
    );
    setNotice("Tracking detached; authored keyframes remain.");
  };

  const downloadFaceModel = async () => {
    setDownloadingModel(true);
    setError(null);
    try {
      await invoke("download_mediapipe_model", { modelName: "face-detector-full-range" });
      setNotice("Face model downloaded. Start analysis when ready.");
    } catch (downloadError) {
      setError(friendlyTrackingError(downloadError));
    } finally {
      setDownloadingModel(false);
    }
  };

  return (
    <PropertySection title="Tracking" icon={<Crosshair className="w-3.5 h-3.5" />}>
      {isSource && (
        <div className="space-y-2.5">
          <div className="flex gap-1 rounded-md bg-white/[0.03] p-1">
            {(["face", "object"] as TrackingMode[]).map((option) => (
              <button
                key={option}
                type="button"
                disabled={running}
                onClick={() => setMode(option)}
                className={`flex-1 rounded px-2 py-1.5 text-[10px] font-semibold capitalize transition-colors ${mode === option ? "bg-accent/20 text-accent" : "text-text-muted hover:bg-white/[0.05]"}`}
              >
                Track {option}
              </button>
            ))}
          </div>
          {mode === "object" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-text-muted">Object X
                <input value={objectX} onChange={(event) => setObjectX(event.target.value)} disabled={running} className="mt-1 w-full rounded border border-white/10 bg-black/20 px-2 py-1 text-xs text-text-primary" inputMode="decimal" />
              </label>
              <label className="text-[10px] text-text-muted">Object Y
                <input value={objectY} onChange={(event) => setObjectY(event.target.value)} disabled={running} className="mt-1 w-full rounded border border-white/10 bg-black/20 px-2 py-1 text-xs text-text-primary" inputMode="decimal" />
              </label>
            </div>
          )}
          <button type="button" onClick={running ? () => abortRef.current?.abort() : handleAnalyze} className="flex w-full items-center justify-center gap-2 rounded-md bg-accent/15 px-3 py-2 text-[11px] font-semibold text-accent hover:bg-accent/25 disabled:opacity-50">
            {running ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cancel {Math.round(progress * 100)}%</> : <><Plus className="h-3.5 w-3.5" /> Start analysis</>}
          </button>
          {running && <div className="text-[10px] text-text-muted">{phase} · playhead {currentTime.toFixed(2)}s</div>}
          {sourceResults.length > 0 && (
            <div className="space-y-1.5">
              {sourceResults.map((result) => (
                <div key={result.id} className="flex items-center gap-1.5 rounded border border-white/10 bg-white/[0.02] px-2 py-1.5">
                  <button type="button" onClick={() => setSelectedTrackingId(result.id)} className={`min-w-0 flex-1 text-left text-[10px] ${selectedTrackingId === result.id ? "text-accent" : "text-text-muted"}`}>
                    {result.mode === "face" ? "Face" : "Object"} · {result.status} · {result.samples.filter((sample) => sample.valid).length}/{result.samples.length} samples
                  </button>
                  <button type="button" title="Clear tracking data" onClick={() => clearResult(result.id)} className="rounded p-1 text-text-muted hover:bg-red-500/10 hover:text-red-400"><Trash2 className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isTarget && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-[10px] text-text-muted"><Link2 className="h-3.5 w-3.5 text-accent" /> Attach this text to stored tracking</div>
          <select value={selectedTrackingId} onChange={(event) => setSelectedTrackingId(event.target.value)} className="w-full rounded border border-white/10 bg-black/20 px-2 py-1.5 text-[10px] text-text-primary">
            <option value="">Choose a tracking result…</option>
            {trackingData.filter((result) => result.status !== "failed").map((result) => <option key={result.id} value={result.id}>{result.mode === "face" ? "Face" : "Object"} · {result.sourceClipId.slice(-8)} · {result.status}</option>)}
          </select>
          {attached ? (
            <button type="button" onClick={detach} className="flex w-full items-center justify-center gap-2 rounded-md border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-[11px] font-semibold text-amber-300 hover:bg-amber-400/15"><Unlink className="h-3.5 w-3.5" /> Detach tracking</button>
          ) : (
            <button type="button" disabled={!selectedResult} onClick={attach} className="flex w-full items-center justify-center gap-2 rounded-md bg-accent/15 px-3 py-2 text-[11px] font-semibold text-accent hover:bg-accent/25 disabled:opacity-40"><Link2 className="h-3.5 w-3.5" /> Attach to tracking</button>
          )}
          {attached && <div className="text-[10px] text-emerald-400">Attached with authored-keyframe preservation.</div>}
        </div>
      )}

      {(error || notice) && <div className={`mt-2 rounded border px-2 py-1.5 text-[10px] ${error ? "border-red-400/20 bg-red-400/10 text-red-300" : "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"}`}>{error ?? notice}</div>}
      {error && /model.*not installed|model.*not found/i.test(error) && mode === "face" && (
        <button type="button" disabled={downloadingModel} onClick={downloadFaceModel} className="mt-1 flex w-full items-center justify-center gap-2 rounded-md border border-white/10 px-3 py-1.5 text-[10px] text-text-muted hover:bg-white/[0.05] disabled:opacity-50">
          {downloadingModel ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />} Download face model
        </button>
      )}
      {notice && !running && <button type="button" onClick={() => { setNotice(null); setError(null); }} className="mt-1 flex items-center gap-1 text-[10px] text-text-muted hover:text-text-primary"><RotateCcw className="h-3 w-3" /> Dismiss</button>}
    </PropertySection>
  );
}
