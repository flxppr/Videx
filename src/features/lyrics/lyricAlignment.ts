/**
 * Automatic lyric synchronization.
 *
 * Takes the lyrics a creator already knows (pasted text or an .lrc file) and
 * produces line + word timing against a song. Plain lyrics are aligned to the
 * local Whisper transcript at the character level, so Whisper's sub-word
 * tokens, misheard words and skipped lines degrade gracefully instead of
 * breaking the whole song. The output always uses the creator's own text.
 *
 * All times in this module are source-relative milliseconds (relative to the
 * start of the audio file), matching Whisper and LRC timestamps. Use
 * `lyricLinesToCaptionArtifacts` to map them onto a timeline clip.
 */

import { secondsToTicks } from "@/types/captions";
import type { CaptionArtifact, CaptionWorkflowClip } from "@/features/subtitles/captionWorkflow";

export interface LyricWordTiming {
  word: string;
  startMs: number;
  endMs: number;
  /** True when the time came from the transcript/LRC rather than interpolation. */
  anchored: boolean;
}

export interface LyricLineTiming {
  text: string;
  startMs: number;
  endMs: number;
  words: LyricWordTiming[];
}

export interface LyricAlignmentResult {
  lines: LyricLineTiming[];
  totalWords: number;
  anchoredWords: number;
  /** anchoredWords / totalWords, 0..1. */
  matchRatio: number;
}

/** A transcript token as returned by `generate_auto_captions` (word or sub-word). */
export interface TranscriptToken {
  word: string;
  startMs?: number;
  endMs?: number;
  start_ms?: number;
  end_ms?: number;
}

export interface TranscriptSegmentLike {
  text?: string;
  startMs?: number;
  endMs?: number;
  start_ms?: number;
  end_ms?: number;
  words?: TranscriptToken[];
}

// ─── Parsing ────────────────────────────────────────────────────────────────

const SECTION_TAG = /^\s*(?:\[[^\]]*\]|\((?:verse|chorus|pre[- ]?chorus|bridge|intro|outro|hook|refrain|interlude|instrumental|break)[^)]*\)|(?:verse|chorus|pre[- ]?chorus|bridge|intro|outro|hook|refrain|interlude|instrumental)\s*\d*\s*:?)\s*$/i;

/**
 * Split pasted lyrics into sung lines. Blank lines and section labels such as
 * "[Chorus]", "(Verse 2)" or "Bridge:" are dropped.
 */
export function parseLyricsText(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0 && !SECTION_TAG.test(line) && normalizeForMatch(line).length > 0);
}

const LRC_TIME = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
const LRC_WORD_TIME = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g;

function lrcTimeToMs(minutes: string, seconds: string): number {
  const [whole, frac = ""] = seconds.replace(":", ".").split(".");
  const fracMs = frac ? Math.round(Number(`0.${frac}`) * 1000) : 0;
  return Number(minutes) * 60_000 + Number(whole) * 1000 + fracMs;
}

/** True when the text contains at least one LRC line timestamp. */
export function isLrc(text: string): boolean {
  return /^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/m.test(text);
}

const DEFAULT_LAST_LINE_MS = 4000;
const MAX_LRC_LINE_MS = 10_000;

/**
 * Parse LRC (including multi-stamp lines, `[offset:]` and enhanced
 * `<mm:ss.xx>` word timing) into line timings.
 */
export function parseLrc(text: string): LyricAlignmentResult {
  let offsetMs = 0;
  const entries: Array<{ startMs: number; body: string }> = [];

  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    const offsetMatch = rawLine.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/i);
    if (offsetMatch) {
      offsetMs = Number(offsetMatch[1]);
      continue;
    }
    const stamps: number[] = [];
    LRC_TIME.lastIndex = 0;
    let match: RegExpExecArray | null;
    let lastIndex = 0;
    while ((match = LRC_TIME.exec(rawLine)) && match.index === lastIndex) {
      stamps.push(lrcTimeToMs(match[1], match[2]));
      lastIndex = LRC_TIME.lastIndex;
    }
    if (stamps.length === 0) continue;
    const body = rawLine.slice(lastIndex).trim();
    for (const startMs of stamps) entries.push({ startMs, body });
  }

  // LRC offset: positive values make lyrics appear sooner.
  const sorted = entries
    .map((entry) => ({ ...entry, startMs: Math.max(0, entry.startMs - offsetMs) }))
    .sort((a, b) => a.startMs - b.startMs);

  const lines: LyricLineTiming[] = [];
  sorted.forEach((entry, index) => {
    const plain = entry.body.replace(LRC_WORD_TIME, "").replace(/\s+/g, " ").trim();
    // Empty LRC lines are explicit "clear the screen" markers.
    if (!plain || normalizeForMatch(plain).length === 0) return;
    const nextStart = sorted[index + 1]?.startMs;
    const endMs = nextStart !== undefined
      ? Math.min(nextStart, entry.startMs + MAX_LRC_LINE_MS)
      : entry.startMs + DEFAULT_LAST_LINE_MS;
    if (endMs <= entry.startMs) return;

    const timedWords = parseEnhancedWords(entry.body, entry.startMs, offsetMs);
    // Without word tags, sing at a natural pace instead of stretching words
    // across an instrumental gap before the next line.
    const plainWords = splitWords(plain);
    const pacedEnd = Math.min(endMs, entry.startMs + plainWords.reduce((sum, w) => sum + naturalWordMs(w), 0) * 1.4);
    const words = timedWords ?? distributeWords(plainWords, entry.startMs, pacedEnd, true);
    lines.push({ text: plain, startMs: entry.startMs, endMs, words: clampWords(words, entry.startMs, endMs) });
  });

  const totalWords = lines.reduce((sum, line) => sum + line.words.length, 0);
  return { lines, totalWords, anchoredWords: totalWords, matchRatio: totalWords > 0 ? 1 : 0 };
}

function parseEnhancedWords(body: string, lineStartMs: number, offsetMs: number): LyricWordTiming[] | null {
  LRC_WORD_TIME.lastIndex = 0;
  if (!LRC_WORD_TIME.test(body)) return null;
  const parts = body.split(/(<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>)/);
  const words: LyricWordTiming[] = [];
  let cursor = lineStartMs;
  for (const part of parts) {
    const stamp = part.match(/^<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>$/);
    if (stamp) {
      cursor = Math.max(0, lrcTimeToMs(stamp[1], stamp[2]) - offsetMs);
      continue;
    }
    for (const word of splitWords(part)) {
      words.push({ word, startMs: cursor, endMs: cursor, anchored: true });
    }
  }
  // Each word lasts until the next one starts.
  for (let i = 0; i < words.length; i++) {
    const next = words[i + 1];
    words[i].endMs = next && next.startMs > words[i].startMs
      ? next.startMs
      : words[i].startMs + naturalWordMs(words[i].word);
  }
  return words.length > 0 ? words : null;
}

// ─── Alignment ──────────────────────────────────────────────────────────────

/** Lowercase, strip accents and keep only letters/digits. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function splitWords(line: string): string[] {
  return line.split(/\s+/).map((w) => w.trim()).filter(Boolean);
}

function naturalWordMs(word: string): number {
  const len = Math.max(1, normalizeForMatch(word).length);
  return Math.min(900, Math.max(180, len * 75));
}

interface TimedChar {
  ch: string;
  startMs: number;
  endMs: number;
}

/** Flatten Whisper tokens into a per-character timeline. */
function transcriptChars(segments: TranscriptSegmentLike[]): TimedChar[] {
  const chars: TimedChar[] = [];
  for (const segment of segments) {
    const tokens: TranscriptToken[] = segment.words && segment.words.length > 0
      ? segment.words
      : segment.text
        ? [{ word: segment.text, startMs: segment.startMs ?? segment.start_ms, endMs: segment.endMs ?? segment.end_ms }]
        : [];
    for (const token of tokens) {
      const startMs = Number(token.startMs ?? token.start_ms);
      const endMsRaw = Number(token.endMs ?? token.end_ms ?? startMs);
      if (!Number.isFinite(startMs)) continue;
      const endMs = Number.isFinite(endMsRaw) && endMsRaw > startMs ? endMsRaw : startMs + 60;
      const norm = normalizeForMatch(token.word ?? "");
      if (!norm) continue;
      const step = (endMs - startMs) / norm.length;
      for (let i = 0; i < norm.length; i++) {
        chars.push({ ch: norm[i], startMs: startMs + step * i, endMs: startMs + step * (i + 1) });
      }
    }
  }
  return chars;
}

/** Above this many DP cells we fall back to proportional placement. */
const MAX_ALIGNMENT_CELLS = 80_000_000;

const MATCH = 2;
const MISMATCH = -1;
const GAP = -1;

/**
 * Global alignment of lyric characters against transcript characters with
 * free leading/trailing transcript gaps (intros, outros, ad-libs).
 * Returns, for each lyric character, the matched transcript index or -1.
 */
function alignCharacters(lyric: string, transcript: TimedChar[]): Int32Array {
  const n = lyric.length;
  const m = transcript.length;
  const width = m + 1;
  // 0 = diagonal, 1 = up (lyric gap), 2 = left (transcript gap)
  const trace = new Uint8Array((n + 1) * width);
  let prev = new Int32Array(width); // row 0: free leading transcript gap
  let curr = new Int32Array(width);
  for (let j = 1; j <= m; j++) trace[j] = 2;

  for (let i = 1; i <= n; i++) {
    curr[0] = i * GAP;
    trace[i * width] = 1;
    const lc = lyric.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const diag = prev[j - 1] + (transcript[j - 1].ch.charCodeAt(0) === lc ? MATCH : MISMATCH);
      const up = prev[j] + GAP;
      const left = curr[j - 1] + GAP;
      let best = diag;
      let dir = 0;
      if (up > best) { best = up; dir = 1; }
      if (left > best) { best = left; dir = 2; }
      curr[j] = best;
      trace[i * width + j] = dir;
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  // Free trailing transcript gap: end anywhere in the last row.
  let j = 0;
  for (let k = 1; k <= m; k++) if (prev[k] > prev[j]) j = k;

  const mapping = new Int32Array(n).fill(-1);
  let i = n;
  while (i > 0 && j >= 0) {
    const dir = j === 0 ? 1 : trace[i * width + j];
    if (dir === 0) {
      if (transcript[j - 1].ch === lyric[i - 1]) mapping[i - 1] = j - 1;
      i--; j--;
    } else if (dir === 1) {
      i--;
    } else {
      j--;
    }
  }
  return mapping;
}

interface FlatWord {
  line: number;
  word: string;
  norm: string;
  startMs: number;
  endMs: number;
  anchored: boolean;
}

/**
 * Align pasted lyric lines to a Whisper transcript of the song.
 */
export function alignLyricsToTranscript(
  lyricLines: string[],
  segments: TranscriptSegmentLike[],
): LyricAlignmentResult {
  const flat: FlatWord[] = [];
  lyricLines.forEach((line, lineIndex) => {
    for (const word of splitWords(line)) {
      flat.push({ line: lineIndex, word, norm: normalizeForMatch(word), startMs: 0, endMs: 0, anchored: false });
    }
  });
  const chars = transcriptChars(segments);
  if (flat.length === 0) return { lines: [], totalWords: 0, anchoredWords: 0, matchRatio: 0 };
  if (chars.length === 0) return { lines: [], totalWords: flat.length, anchoredWords: 0, matchRatio: 0 };

  const lyricString = flat.map((w) => w.norm).join("");

  if ((lyricString.length + 1) * (chars.length + 1) > MAX_ALIGNMENT_CELLS) {
    // Extremely long material: spread proportionally over the transcript span.
    const spanStart = chars[0].startMs;
    const spanEnd = chars[chars.length - 1].endMs;
    const placed = distributeWords(flat.map((w) => w.word), spanStart, spanEnd, false);
    placed.forEach((p, i) => { flat[i].startMs = p.startMs; flat[i].endMs = p.endMs; });
    return buildLines(lyricLines, flat);
  }

  const mapping = alignCharacters(lyricString, chars);

  let offset = 0;
  for (const word of flat) {
    const len = word.norm.length;
    let matched = 0;
    let first = -1;
    let last = -1;
    for (let k = 0; k < len; k++) {
      const t = mapping[offset + k];
      if (t >= 0) {
        matched++;
        if (first < 0) first = t;
        last = t;
      }
    }
    offset += len;
    if (len === 0 || matched === 0 || matched < Math.ceil(len * 0.5)) continue;
    const startMs = chars[first].startMs;
    const endMs = chars[last].endMs;
    // Scattered single-character matches across a long gap are not evidence.
    if (endMs - startMs > 2500 + len * 400) continue;
    word.startMs = startMs;
    word.endMs = Math.max(endMs, startMs + 60);
    word.anchored = true;
  }

  enforceMonotonicAnchors(flat);
  fillUnanchored(flat);
  return buildLines(lyricLines, flat);
}

function enforceMonotonicAnchors(flat: FlatWord[]): void {
  let prevEnd = -Infinity;
  for (const word of flat) {
    if (!word.anchored) continue;
    if (word.endMs <= prevEnd) {
      // Entirely before the previous anchor: timing is unreliable.
      word.anchored = false;
      continue;
    }
    if (word.startMs < prevEnd) word.startMs = prevEnd;
    prevEnd = word.endMs;
  }
}

/** Place each run of unanchored words using its neighbours and line membership. */
function fillUnanchored(flat: FlatWord[]): void {
  const anchors = flat.map((w, i) => (w.anchored ? i : -1)).filter((i) => i >= 0);
  if (anchors.length === 0) return;

  let i = 0;
  while (i < flat.length) {
    if (flat[i].anchored) { i++; continue; }
    const runStart = i;
    while (i < flat.length && !flat[i].anchored) i++;
    const runEnd = i; // exclusive
    const before = runStart > 0 ? flat[runStart - 1] : null;
    const after = runEnd < flat.length ? flat[runEnd] : null;
    const run = flat.slice(runStart, runEnd);

    if (!before && after) {
      placeBackward(run, after.startMs, 0);
    } else if (before && !after) {
      placeForward(run, before.endMs, Infinity);
    } else if (before && after) {
      const gapStart = before.endMs;
      const gapEnd = Math.max(gapStart, after.startMs);
      // Words on the previous anchor's line follow it; the rest lead into the next anchor.
      const tail = run.filter((w) => w.line === before.line && w.line !== after.line);
      const head = run.slice(tail.length);
      const need = [...tail, ...head].reduce((s, w) => s + naturalWordMs(w.word), 0);
      if (need >= gapEnd - gapStart) {
        const placed = distributeWords(run.map((w) => w.word), gapStart, gapEnd, false);
        placed.forEach((p, k) => { run[k].startMs = p.startMs; run[k].endMs = p.endMs; });
      } else {
        const tailEnd = placeForward(tail, gapStart, gapEnd);
        placeBackward(head, gapEnd, tailEnd);
      }
    }
  }
}

function placeForward(words: FlatWord[], fromMs: number, limitMs: number): number {
  let cursor = fromMs;
  for (const word of words) {
    const dur = naturalWordMs(word.word);
    word.startMs = cursor;
    word.endMs = Math.min(limitMs, cursor + dur);
    cursor = word.endMs;
  }
  return cursor;
}

function placeBackward(words: FlatWord[], toMs: number, limitMs: number): void {
  let cursor = toMs;
  for (let k = words.length - 1; k >= 0; k--) {
    const dur = naturalWordMs(words[k].word);
    words[k].endMs = cursor;
    words[k].startMs = Math.max(limitMs, cursor - dur);
    cursor = words[k].startMs;
  }
}

/** Spread words across [startMs, endMs] weighted by length. */
function distributeWords(words: string[], startMs: number, endMs: number, anchored: boolean): LyricWordTiming[] {
  const weights = words.map((w) => Math.max(1, normalizeForMatch(w).length) + 1);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const span = Math.max(0, endMs - startMs);
  let cursor = startMs;
  return words.map((word, k) => {
    const dur = (span * weights[k]) / total;
    const timing = { word, startMs: cursor, endMs: cursor + dur, anchored };
    cursor += dur;
    return timing;
  });
}

function clampWords(words: LyricWordTiming[], startMs: number, endMs: number): LyricWordTiming[] {
  return words.map((w) => {
    const s = Math.min(Math.max(w.startMs, startMs), endMs);
    return { ...w, startMs: s, endMs: Math.min(Math.max(w.endMs, s), endMs) };
  });
}

const LINE_LEAD_IN_MS = 150;
const LINE_HOLD_MS = 600;
const MIN_LINE_MS = 500;

function buildLines(lyricLines: string[], flat: FlatWord[]): LyricAlignmentResult {
  const lines: LyricLineTiming[] = [];
  const byLine = new Map<number, FlatWord[]>();
  for (const word of flat) {
    const list = byLine.get(word.line) ?? [];
    list.push(word);
    byLine.set(word.line, list);
  }

  const raw = lyricLines
    .map((text, index) => ({ text, words: byLine.get(index) ?? [] }))
    .filter((line) => line.words.length > 0);

  raw.forEach((line, index) => {
    const firstStart = line.words[0].startMs;
    const lastEnd = line.words[line.words.length - 1].endMs;
    const prevEnd = lines.length > 0 ? lines[lines.length - 1].endMs : 0;
    const nextFirst = raw[index + 1]?.words[0]?.startMs ?? Infinity;
    const startMs = Math.max(prevEnd, Math.max(0, firstStart - LINE_LEAD_IN_MS));
    let endMs = Math.min(nextFirst, lastEnd + LINE_HOLD_MS);
    endMs = Math.max(endMs, Math.min(nextFirst, startMs + MIN_LINE_MS), lastEnd);
    if (endMs <= startMs) endMs = startMs + MIN_LINE_MS;
    lines.push({
      text: line.text,
      startMs,
      endMs,
      words: line.words.map((w) => ({ word: w.word, startMs: w.startMs, endMs: w.endMs, anchored: w.anchored })),
    });
  });

  const totalWords = flat.length;
  const anchoredWords = flat.filter((w) => w.anchored).length;
  return { lines, totalWords, anchoredWords, matchRatio: totalWords > 0 ? anchoredWords / totalWords : 0 };
}

// ─── Timeline mapping ───────────────────────────────────────────────────────

/**
 * Map source-relative lyric lines onto a timeline media clip, producing the
 * same artifacts the caption workflow uses (cue + karaoke words relative to
 * the cue start). Lines outside the clip's trimmed range are dropped.
 */
export function lyricLinesToCaptionArtifacts(
  lines: LyricLineTiming[],
  mediaClip: CaptionWorkflowClip,
  idPrefix = mediaClip.id,
): CaptionArtifact[] {
  const clipStart = Number.isFinite(mediaClip.startTime) ? mediaClip.startTime : 0;
  const trimIn = Math.max(0, mediaClip.trimIn || 0);
  const clipDuration = Math.max(0, mediaClip.duration);
  const clipEnd = clipStart + clipDuration;

  return lines.flatMap((line, index) => {
    const relStart = line.startMs / 1000 - trimIn;
    const relEnd = line.endMs / 1000 - trimIn;
    if (relEnd <= 0 || relStart >= clipDuration || relEnd <= relStart) return [];
    // Every word was sung before the trim point: nothing audible remains.
    const lastWord = line.words[line.words.length - 1];
    if (lastWord && lastWord.endMs / 1000 - trimIn <= 0) return [];

    const startTime = clipStart + Math.max(0, relStart);
    const endTime = Math.min(clipEnd, clipStart + relEnd);
    const duration = endTime - startTime;
    if (duration <= 0.05) return [];

    const words = line.words.map((w) => {
      const start = Math.max(0, clipStart + (w.startMs / 1000 - trimIn) - startTime);
      const end = Math.max(start, clipStart + (w.endMs / 1000 - trimIn) - startTime);
      return { word: w.word, start: Math.min(start, duration), end: Math.min(end, duration) };
    });

    const id = `lyric-${idPrefix}-${index}`;
    return [{
      cue: {
        id,
        startTicks: secondsToTicks(startTime),
        endTicks: secondsToTicks(endTime),
        text: line.text,
        words,
        styleVersion: 1,
      },
      words,
      startTime,
      duration,
    }];
  });
}

// ─── Export ─────────────────────────────────────────────────────────────────

function formatLrcTime(seconds: number): string {
  const totalCs = Math.max(0, Math.round(seconds * 100));
  const minutes = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export interface LrcExportLine {
  startTime: number;
  duration: number;
  text: string;
  words?: Array<{ word: string; start: number; end: number }>;
}

/**
 * Generate an LRC file from timeline lyric/caption clips. With
 * `enhanced`, word timing is written as `<mm:ss.xx>` tags.
 */
export function generateLrc(clips: LrcExportLine[], options: { enhanced?: boolean; title?: string } = {}): string {
  const sorted = [...clips].filter((c) => c.text?.trim()).sort((a, b) => a.startTime - b.startTime);
  const out: string[] = [];
  if (options.title) out.push(`[ti:${options.title.replace(/[\]\r\n]/g, " ")}]`);
  out.push("[re:Videx]");
  sorted.forEach((clip, index) => {
    const text = clip.text.replace(/\s+/g, " ").trim();
    let body = text;
    if (options.enhanced && clip.words && clip.words.length > 0) {
      body = clip.words.map((w) => `<${formatLrcTime(clip.startTime + w.start)}>${w.word}`).join(" ");
    }
    out.push(`[${formatLrcTime(clip.startTime)}]${body}`);
    const end = clip.startTime + clip.duration;
    const next = sorted[index + 1];
    // Emit a blank line to clear the display when there is a real gap.
    if (!next || next.startTime - end > 0.05) out.push(`[${formatLrcTime(end)}]`);
  });
  return `${out.join("\n")}\n`;
}

/** First ~N words of the lyrics, used to bias Whisper toward the right vocabulary. */
export function lyricsPrompt(lines: string[], maxWords = 120): string {
  const words = lines.join(" ").split(/\s+/).filter(Boolean);
  return words.slice(0, maxWords).join(" ");
}
