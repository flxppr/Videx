import React, { useMemo, useRef, useState } from "react";
import { ArrowLeftRight, CheckCircle, KeyRound, Loader2, Plus, RefreshCw, Square, Waves } from "lucide-react";
import type { Clip, MediaAsset } from "@/types";
import { platform } from "@/core/platform";
import { useTtsStore } from "@/features/tts/ttsStore";
import {
  commitVoiceIsolationAsset,
  generateIsolatedVoiceAsset,
  type VoiceIsolationCommitMode,
} from "@/features/voice-isolation/voiceIsolationWorkflow";
import type { VoiceIsolationProgress } from "@/features/voice-isolation/elevenLabsVoiceIsolationService";
import { PropertySection } from "./primitives/PropertySection";

interface VoiceIsolationSectionProps {
  selectedClip: Clip;
  selectedAsset?: MediaAsset;
}

export const VoiceIsolationSection: React.FC<VoiceIsolationSectionProps> = ({ selectedClip, selectedAsset }) => {
  const { apiKey, setApiKey } = useTtsStore();
  const [status, setStatus] = useState<"idle" | "loading" | "preview" | "success" | "error">("idle");
  const [progress, setProgress] = useState<VoiceIsolationProgress>({ stage: "reading", progress: 0 });
  const [message, setMessage] = useState<string | null>(null);
  const [isolatedAsset, setIsolatedAsset] = useState<MediaAsset | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const source = useMemo<MediaAsset | undefined>(() => {
    if (selectedAsset?.type === "audio" || selectedAsset?.type === "video") return selectedAsset;
    if (selectedClip.audioPath && (selectedClip.kind === "audio" || selectedClip.kind === "video")) {
      return {
        id: selectedClip.mediaId,
        name: selectedClip.name || "Selected audio",
        path: selectedClip.audioPath,
        type: "audio",
        duration: selectedClip.duration,
        size: 0,
      };
    }
    return undefined;
  }, [selectedAsset, selectedClip]);

  if (!source) return null;

  const runIsolation = async () => {
    if (!source.path) {
      setStatus("error");
      setMessage("The selected source has no readable media path. Relink it and retry.");
      return;
    }
    setStatus("loading");
    setMessage(null);
    setIsolatedAsset(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await generateIsolatedVoiceAsset({
        apiKey,
        sourceAsset: source,
        sourceClip: selectedClip,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setIsolatedAsset(result.asset);
      setStatus("preview");
      setMessage(result.duplicate ? "This isolation result already exists; previewing the existing derivative." : "Voice isolated. Preview it before adding or replacing audio.");
    } catch (error) {
      if (controller.signal.aborted) {
        setStatus("idle");
        setMessage("Voice isolation cancelled.");
      } else {
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "Voice isolation failed. Retry.");
      }
    } finally {
      abortRef.current = null;
    }
  };

  const commit = (mode: VoiceIsolationCommitMode) => {
    if (!isolatedAsset) return;
    commitVoiceIsolationAsset(isolatedAsset, selectedClip, source, mode);
    setStatus("success");
    setMessage(mode === "replace" ? "Original audio is preserved and muted; the isolated replacement is on the timeline." : "Isolated voice added as a new audio clip; the original remains unchanged.");
  };

  const retry = () => {
    setStatus("idle");
    setMessage(null);
    setIsolatedAsset(null);
  };

  return (
    <PropertySection title="Voice Isolation" icon={<Waves className="h-3.5 w-3.5" />} defaultCollapsed>
      <div className="space-y-2.5">
        <p className="text-[10px] leading-relaxed text-text-muted">Clean spoken voice from this {source.type} without altering the original file.</p>
        <div className="flex items-center gap-1.5 rounded-md border border-white/10 bg-black/15 px-2">
          <KeyRound className="h-3.5 w-3.5 shrink-0 text-text-muted" />
          <input
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="ElevenLabs API key"
            className="h-7 min-w-0 flex-1 bg-transparent text-[10px] text-text-primary outline-none placeholder:text-text-muted/60"
          />
        </div>

        {status === "loading" && (
          <div className="rounded-md border border-accent/20 bg-accent/5 p-2">
            <div className="mb-1 flex justify-between text-[10px] text-text-muted">
              <span>{progress.stage === "reading" ? "Reading source…" : progress.stage === "processing" ? "Processing voice…" : "Uploading source…"}</span>
              <span>{Math.round(progress.progress * 100)}%</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.max(8, progress.progress * 100)}%` }} /></div>
          </div>
        )}

        {message && <p className={`text-[10px] leading-relaxed ${status === "error" ? "text-red-300" : status === "success" ? "text-emerald-300" : "text-text-muted"}`}>{message}</p>}

        {isolatedAsset && status !== "loading" && (
          <div className="space-y-2 rounded-md border border-emerald-400/20 bg-emerald-400/5 p-2">
            <div className="flex items-center gap-1.5 text-[10px] font-medium text-emerald-300"><CheckCircle className="h-3.5 w-3.5" /> Isolated result ready</div>
            <audio controls src={platform.convertFileSrc(isolatedAsset.path)} className="h-7 w-full" />
            {status !== "success" && (
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => commit("add")} className="flex items-center justify-center gap-1 rounded-md bg-accent/15 px-2 py-1.5 text-[10px] font-semibold text-accent hover:bg-accent/25"><Plus className="h-3 w-3" /> Keep original + add</button>
                <button type="button" onClick={() => commit("replace")} className="flex items-center justify-center gap-1 rounded-md bg-white/8 px-2 py-1.5 text-[10px] font-semibold text-text-primary hover:bg-white/12"><ArrowLeftRight className="h-3 w-3" /> Replace audio</button>
              </div>
            )}
          </div>
        )}

        {status === "loading" ? (
          <button type="button" onClick={() => abortRef.current?.abort()} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-white/10 text-[10px] font-semibold text-text-muted hover:bg-white/5 hover:text-text-primary"><Square className="h-3 w-3 fill-current" /> Cancel</button>
        ) : status === "preview" || status === "success" ? (
          <button type="button" onClick={retry} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-white/10 text-[10px] font-semibold text-text-muted hover:bg-white/5 hover:text-text-primary"><RefreshCw className="h-3 w-3" /> Retry isolation</button>
        ) : (
          <button type="button" onClick={runIsolation} disabled={!apiKey.trim()} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-accent text-[10px] font-semibold text-white hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-40"><Waves className="h-3.5 w-3.5" /> Isolate Voice</button>
        )}
      </div>
    </PropertySection>
  );
};
