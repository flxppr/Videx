import React, { useMemo, useRef, useState } from "react";
import { CheckCircle, KeyRound, Loader2, Mic2, Square, Volume2 } from "lucide-react";
import { platform } from "@/core/platform";
import {
  DEFAULT_ELEVENLABS_MODEL,
  listElevenLabsVoices,
  type ElevenLabsVoice,
  type TtsProgress,
} from "@/features/tts/elevenLabsTtsService";
import { generateAndAddElevenLabsAudio } from "@/features/tts/ttsWorkflow";
import { useTtsStore } from "@/features/tts/ttsStore";

export const ElevenLabsTtsPanel: React.FC = () => {
  const { apiKey, voiceId, modelId, setApiKey, setVoiceId, setModelId } = useTtsStore();
  const [text, setText] = useState("");
  const [voices, setVoices] = useState<ElevenLabsVoice[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<TtsProgress>({ stage: "requesting", progress: 0 });
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [isLoadingVoices, setIsLoadingVoices] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const selectedVoiceName = useMemo(
    () => voices.find((voice) => voice.voice_id === voiceId)?.name,
    [voices, voiceId],
  );

  const loadVoices = async () => {
    setIsLoadingVoices(true);
    setMessage(null);
    try {
      const nextVoices = await listElevenLabsVoices(apiKey);
      setVoices(nextVoices);
      if (!voiceId && nextVoices[0]) setVoiceId(nextVoices[0].voice_id);
      setMessage(`${nextVoices.length} voices loaded.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load voices.");
    } finally {
      setIsLoadingVoices(false);
    }
  };

  const generate = async () => {
    setStatus("loading");
    setMessage(null);
    setPreviewPath(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await generateAndAddElevenLabsAudio({
        apiKey,
        voiceId,
        modelId: modelId || DEFAULT_ELEVENLABS_MODEL,
        text,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setPreviewPath(platform.convertFileSrc(result.asset.path));
      setStatus("success");
      setMessage(result.duplicate ? "This voiceover already exists; reused the existing asset." : "Voiceover added to the timeline.");
    } catch (error) {
      if (controller.signal.aborted) {
        setStatus("idle");
        setMessage("Generation cancelled.");
      } else {
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "Voiceover generation failed.");
      }
    } finally {
      abortRef.current = null;
    }
  };

  const cancel = () => abortRef.current?.abort();

  return (
    <section className="m-2 rounded-xl border border-white/10 bg-surface-raised/45 p-3 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Mic2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-xs font-semibold text-text-primary">ElevenLabs voiceover</h3>
            <p className="text-[10px] text-text-muted">Generate locally into your media library</p>
          </div>
        </div>
        {status === "success" && <CheckCircle className="h-4 w-4 shrink-0 text-emerald-400" />}
      </div>

      <label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-text-muted">API key</label>
      <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/15 px-2">
        <KeyRound className="h-3.5 w-3.5 shrink-0 text-text-muted" />
        <input
          type="password"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder="Stored only in local settings"
          className="h-8 min-w-0 flex-1 bg-transparent text-xs text-text-primary outline-none placeholder:text-text-muted/60"
        />
      </div>

      <div className="mb-2 flex gap-1.5">
        <input
          value={voiceId}
          onChange={(event) => setVoiceId(event.target.value)}
          placeholder="Voice ID"
          className="h-8 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/15 px-2 text-xs text-text-primary outline-none placeholder:text-text-muted/60 focus:border-accent/60"
        />
        <button
          type="button"
          onClick={loadVoices}
          disabled={isLoadingVoices || !apiKey.trim()}
          className="rounded-lg border border-white/10 px-2 text-[10px] font-semibold text-text-muted transition-colors hover:bg-white/5 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoadingVoices ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Load voices"}
        </button>
      </div>

      {voices.length > 0 && (
        <select
          value={voiceId}
          onChange={(event) => setVoiceId(event.target.value)}
          className="mb-2 h-8 w-full rounded-lg border border-white/10 bg-black/15 px-2 text-xs text-text-primary outline-none"
        >
          <option value="">Select a loaded voice</option>
          {voices.map((voice) => (
            <option key={voice.voice_id} value={voice.voice_id}>{voice.name} {voice.category ? `· ${voice.category}` : ""}</option>
          ))}
        </select>
      )}
      {selectedVoiceName && <p className="-mt-1 mb-2 text-[10px] text-text-muted">Selected: {selectedVoiceName}</p>}

      <select
        value={modelId || DEFAULT_ELEVENLABS_MODEL}
        onChange={(event) => setModelId(event.target.value)}
        className="mb-2 h-8 w-full rounded-lg border border-white/10 bg-black/15 px-2 text-xs text-text-primary outline-none"
      >
        <option value="eleven_multilingual_v2">Multilingual v2</option>
        <option value="eleven_turbo_v2_5">Turbo v2.5</option>
      </select>

      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Type the voiceover script…"
        rows={3}
        className="mb-2 w-full resize-y rounded-lg border border-white/10 bg-black/15 p-2 text-xs leading-relaxed text-text-primary outline-none placeholder:text-text-muted/60 focus:border-accent/60"
      />

      {status === "loading" && (
        <div className="mb-2 rounded-lg border border-accent/20 bg-accent/5 p-2">
          <div className="mb-1 flex items-center justify-between text-[10px] text-text-muted">
            <span>{progress.stage === "receiving" ? "Receiving audio…" : "Generating audio…"}</span>
            <span>{Math.round(progress.progress * 100)}%</span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.max(8, progress.progress * 100)}%` }} /></div>
        </div>
      )}

      {message && (
        <p className={`mb-2 text-[10px] leading-relaxed ${status === "error" ? "text-red-300" : "text-text-muted"}`}>{message}</p>
      )}

      {previewPath && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/5 p-2">
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
          <audio controls src={previewPath} className="h-7 min-w-0 flex-1" />
        </div>
      )}

      {status === "loading" ? (
        <button type="button" onClick={cancel} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 text-xs font-semibold text-text-muted transition-colors hover:bg-white/5 hover:text-text-primary">
          <Square className="h-3 w-3 fill-current" /> Cancel
        </button>
      ) : (
        <button
          type="button"
          onClick={generate}
          disabled={!apiKey.trim() || !voiceId.trim() || !text.trim()}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-accent text-xs font-semibold text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Volume2 className="h-3.5 w-3.5" /> Generate & add to timeline
        </button>
      )}
    </section>
  );
};
