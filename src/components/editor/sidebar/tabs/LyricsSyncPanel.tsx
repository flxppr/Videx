import React, { useMemo, useRef, useState } from "react";
import { AlertCircle, Download, FileText, Music2, Upload } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { platform } from "@/core/platform";
import { VidexProgressBar } from "@/components/ui/primitives";
import type { Clip, MediaAsset, TextClip } from "@/types";
import type { CaptionArtifact } from "@/features/subtitles/captionWorkflow";
import {
  alignLyricsToTranscript,
  generateLrc,
  isLrc,
  lyricLinesToCaptionArtifacts,
  lyricsPrompt,
  parseLrc,
  parseLyricsText,
  type LyricAlignmentResult,
  type TranscriptSegmentLike,
} from "@/features/lyrics/lyricAlignment";

export interface LyricsSyncPanelProps {
  clips: Clip[];
  mediaAssets: MediaAsset[];
  /** Existing caption/lyric clips, for LRC export. */
  lyricClips: TextClip[];
  whisperModel: string;
  whisperLanguage: string;
  whisperReady: boolean;
  onOpenSettings: () => void;
  onApply: (artifacts: CaptionArtifact[], label: string) => void;
}

/** Below this share of words heard in the audio, warn that timing is mostly estimated. */
const LOW_MATCH_RATIO = 0.5;
const MIN_MATCH_RATIO = 0.15;

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function cleanAssetName(name: string | undefined): string {
  const noExt = (name || "media").replace(/\.[^.]+$/, "");
  const cleaned = noExt.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
  return cleaned.length > 26 ? `${cleaned.slice(0, 26)}…` : cleaned;
}

export const LyricsSyncPanel: React.FC<LyricsSyncPanelProps> = ({
  clips,
  mediaAssets,
  lyricClips,
  whisperModel,
  whisperLanguage,
  whisperReady,
  onOpenSettings,
  onApply,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [lyrics, setLyrics] = useState("");
  const [sourceClipId, setSourceClipId] = useState<string | null>(null);
  const [primeWhisper, setPrimeWhisper] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{ lines: number; ratio: number; fromLrc: boolean } | null>(null);

  // Candidate songs: timeline clips backed by an audio-bearing media file.
  const sources = useMemo(() => {
    const assetsById = new Map(mediaAssets.map((asset) => [asset.id, asset]));
    return clips
      .filter((clip) => (clip.kind === "audio" || clip.kind === "video") && (clip as any).mediaId && clip.duration > 0)
      .map((clip) => ({ clip, asset: assetsById.get((clip as any).mediaId) }))
      .filter((entry): entry is { clip: Clip; asset: MediaAsset } => !!entry.asset?.path)
      .sort((a, b) => {
        // Audio first (the song is usually on an audio track), then timeline order.
        if (a.clip.kind !== b.clip.kind) return a.clip.kind === "audio" ? -1 : 1;
        return a.clip.startTime - b.clip.startTime;
      });
  }, [clips, mediaAssets]);

  const source = sources.find((entry) => entry.clip.id === sourceClipId) ?? sources[0] ?? null;
  const lyricsAreLrc = isLrc(lyrics);
  const lineCount = useMemo(
    () => (lyricsAreLrc ? parseLrc(lyrics).lines.length : parseLyricsText(lyrics).length),
    [lyrics, lyricsAreLrc],
  );

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setLyrics(await file.text());
      setError(null);
      setLastResult(null);
    } catch (err: any) {
      setError(err?.message || "Could not read that file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleSync = async () => {
    setError(null);
    setLastResult(null);
    if (!source) {
      setError("Add the song (audio or video) to the timeline first.");
      return;
    }
    if (lineCount === 0) {
      setError("Paste the lyrics first, one sung line per line.");
      return;
    }

    const mediaClip = {
      id: source.clip.id,
      startTime: source.clip.startTime,
      duration: source.clip.duration,
      trimIn: (source.clip as any).trimIn || 0,
    };

    let result: LyricAlignmentResult;
    if (lyricsAreLrc) {
      result = parseLrc(lyrics);
    } else {
      if (platform.isCapacitor()) {
        setError("Lyric sync listens with the local Whisper model, which needs Videx Desktop. LRC files work everywhere.");
        return;
      }
      if (!whisperReady) {
        setError(`Whisper model "${whisperModel}" is not downloaded yet.`);
        onOpenSettings();
        return;
      }
      const lines = parseLyricsText(lyrics);
      setBusy(true);
      setProgress(`Listening to "${cleanAssetName(source.asset.name)}"…`);
      try {
        const segments = await invoke<TranscriptSegmentLike[]>("generate_auto_captions", {
          videoPath: source.asset.path,
          modelSize: whisperModel,
          language: whisperLanguage === "auto" ? null : whisperLanguage,
          initialPrompt: primeWhisper ? lyricsPrompt(lines) : null,
        });
        setProgress("Aligning lyrics to the vocals…");
        result = alignLyricsToTranscript(lines, segments ?? []);
      } catch (err: any) {
        setError(typeof err === "string" ? err : err?.message || "Whisper could not process this audio.");
        setBusy(false);
        setProgress(null);
        return;
      }
      setBusy(false);
      setProgress(null);

      if (result.matchRatio < MIN_MATCH_RATIO) {
        setError(
          "Couldn't hear these lyrics in the selected clip. Check it's the right song with vocals, or try a larger Whisper model in Settings.",
        );
        return;
      }
    }

    const artifacts = lyricLinesToCaptionArtifacts(result.lines, mediaClip);
    if (artifacts.length === 0) {
      setError("None of the lyric lines fall inside the selected clip's trimmed range.");
      return;
    }
    onApply(artifacts, lyricsAreLrc ? "Place LRC Lyrics" : "Sync Lyrics");
    setLastResult({ lines: artifacts.length, ratio: result.matchRatio, fromLrc: lyricsAreLrc });
  };

  const handleExportLrc = () => {
    const content = generateLrc(
      lyricClips.map((clip) => ({
        startTime: clip.startTime,
        duration: clip.duration,
        text: clip.text,
        words: clip.words,
      })),
      { enhanced: lyricClips.some((clip) => (clip.words?.length ?? 0) > 0), title: source ? cleanAssetName(source.asset.name) : undefined },
    );
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lyrics_${Date.now()}.lrc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-2 p-2.5 rounded-xl bg-surface-raised/40 border border-white/6">
      <input ref={fileRef} type="file" accept=".lrc,.txt" className="hidden" onChange={handleFile} />
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-widest text-text-muted/70 flex items-center gap-1.5">
          <Music2 className="w-3.5 h-3.5 text-accent" />
          Lyric Sync
        </span>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="text-[11px] text-accent hover:underline flex items-center gap-1 font-medium"
          title="Load lyrics from a .txt or timed .lrc file"
        >
          <Upload className="w-3 h-3" />
          Load .lrc / .txt
        </button>
      </div>

      <textarea
        value={lyrics}
        onChange={(e) => {
          setLyrics(e.target.value);
          setLastResult(null);
        }}
        placeholder={"Paste the song lyrics, one line per sung line.\n[Chorus] style labels are skipped.\nTimed .lrc text is placed directly."}
        rows={5}
        spellCheck={false}
        className="w-full resize-y min-h-[84px] max-h-[260px] rounded-lg bg-background/60 border border-white/8 focus:border-accent/50 outline-none px-2 py-1.5 text-[11px] leading-snug text-text-primary placeholder:text-text-muted/50"
        aria-label="Song lyrics"
      />

      <div className="flex items-center justify-between text-[10px] text-text-muted/70">
        <span className="flex items-center gap-1">
          <FileText className="w-3 h-3" />
          {lineCount} {lineCount === 1 ? "line" : "lines"}
          {lyricsAreLrc && <span className="ml-1 px-1 rounded bg-accent/15 text-accent font-semibold">LRC timed</span>}
        </span>
        {!lyricsAreLrc && (
          <label className="flex items-center gap-1 cursor-pointer select-none" title="Give Whisper the first lines of the lyrics so it recognises the words while listening">
            <input
              type="checkbox"
              checked={primeWhisper}
              onChange={(e) => setPrimeWhisper(e.target.checked)}
              className="accent-[var(--color-accent,#7c5cff)] w-3 h-3"
            />
            Hint Whisper with lyrics
          </label>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-[10px] font-semibold uppercase text-text-muted/60" htmlFor="lyrics-source">
          Song clip
        </label>
        {sources.length > 0 ? (
          <select
            id="lyrics-source"
            value={source?.clip.id ?? ""}
            onChange={(e) => setSourceClipId(e.target.value)}
            className="h-7 rounded-lg bg-background/60 border border-white/8 px-2 text-[11px] text-text-primary outline-none focus:border-accent/50"
          >
            {sources.map(({ clip, asset }) => (
              <option key={clip.id} value={clip.id}>
                {clip.kind === "audio" ? "♪" : "▶"} {cleanAssetName(asset.name)} · {formatClock(clip.startTime)}–{formatClock(clip.startTime + clip.duration)}
              </option>
            ))}
          </select>
        ) : (
          <div className="text-[11px] text-text-muted px-2 py-1.5 rounded-lg bg-black/20 border border-white/6">
            Add the song to the timeline to sync lyrics.
          </div>
        )}
      </div>

      {!lyricsAreLrc && !whisperReady && (
        <div className="flex items-start gap-2 p-2 rounded-lg bg-status-warning/8 border border-status-warning/20 text-[11px] text-status-warning">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <div className="flex-1">
            Lyric sync listens with Whisper "{whisperModel}", which isn't downloaded.{" "}
            <button type="button" onClick={onOpenSettings} className="underline font-semibold">Open Settings</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-[1fr_auto] gap-1.5">
        <button
          type="button"
          onClick={handleSync}
          disabled={busy || lineCount === 0 || !source}
          className={`h-8 flex items-center justify-center gap-2 rounded-lg text-xs font-bold transition-all ${
            busy
              ? "bg-accent/50 text-white/70 cursor-wait"
              : "bg-accent hover:bg-accent/85 active:scale-[0.99] text-white disabled:opacity-40 disabled:pointer-events-none"
          }`}
        >
          <Music2 className={`w-3.5 h-3.5 ${busy ? "animate-pulse" : ""}`} />
          {busy ? progress || "Syncing…" : lyricsAreLrc ? "Place Timed Lyrics" : "Sync Lyrics to Song"}
        </button>
        <button
          type="button"
          onClick={handleExportLrc}
          disabled={lyricClips.length === 0}
          className="h-8 flex items-center justify-center gap-1.5 px-2.5 rounded-lg bg-surface-raised border border-white/8 hover:border-accent/40 text-[11px] font-semibold text-text-primary transition-all disabled:opacity-35 disabled:pointer-events-none"
          title="Export the timeline's caption/lyric lines as an .lrc file"
        >
          <Download className="w-3 h-3 text-accent" />
          LRC
        </button>
      </div>
      {busy && <VidexProgressBar size="xs" variant="gradient" animated className="px-0.5" />}

      {error && (
        <div className="flex items-start gap-2 p-2 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-[11px]">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="flex-1">{error}</span>
        </div>
      )}

      {lastResult && !error && (
        <p className={`text-[10px] leading-tight ${!lastResult.fromLrc && lastResult.ratio < LOW_MATCH_RATIO ? "text-status-warning" : "text-text-muted/70"}`}>
          {lastResult.fromLrc
            ? `Placed ${lastResult.lines} timed lines from LRC.`
            : `Synced ${lastResult.lines} lines · ${Math.round(lastResult.ratio * 100)}% of words heard in the vocals, the rest estimated.`}
          {!lastResult.fromLrc && lastResult.ratio < LOW_MATCH_RATIO && " Low match: review timing in the cue list, or try a larger Whisper model."}
          {" "}Replaces the active caption track; Ctrl+Z to undo.
        </p>
      )}

      {!lastResult && !error && (
        <p className="text-[10px] text-text-muted/60 leading-tight">
          Uses your lyrics and the default caption style above. Word timing drives karaoke highlights.
        </p>
      )}
    </div>
  );
};
