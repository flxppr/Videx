/**
 * Caption text corrections deliberately operate on whole words only.  Whisper
 * timestamps belong to the word entries, so correcting a transcription must
 * never shift or recreate their timing.
 */
export interface CaptionWordLike {
  word: string;
  start: number;
  end: number;
  probability?: number;
}

export interface CaptionCorrectionResult<TWord extends CaptionWordLike = CaptionWordLike> {
  text: string;
  words: TWord[];
  replacements: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Replace matching caption words case-insensitively while preserving spacing. */
export function replaceCaptionWord<TWord extends CaptionWordLike>(
  text: string,
  words: readonly TWord[] | undefined,
  from: string,
  to: string,
): CaptionCorrectionResult<TWord> {
  const source = from.trim();
  const replacement = to.trim();
  if (!source || !replacement || source.localeCompare(replacement, undefined, { sensitivity: "accent" }) === 0) {
    return { text, words: [...(words || [])], replacements: 0 };
  }

  // Unicode-aware boundaries are not consistently available in every WebView,
  // so use an explicit letter/number guard. This handles "codeneck," and
  // punctuation without changing embedded strings such as "codec".
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRegExp(source)})(?=$|[^\\p{L}\\p{N}_])`, "giu");
  let replacements = 0;
  const nextText = text.replace(pattern, (_match, prefix: string) => {
    replacements += 1;
    return `${prefix}${replacement}`;
  });
  const nextWords = (words || []).map((word) => {
    const corrected = replaceCaptionWord(word.word, undefined, source, replacement);
    return corrected.replacements > 0 ? { ...word, word: corrected.text } : word;
  });
  return { text: nextText, words: nextWords, replacements };
}

export function countCaptionWordOccurrences(text: string, from: string): number {
  return replaceCaptionWord(text, undefined, from, `${from}__videx_noop__`).replacements;
}
