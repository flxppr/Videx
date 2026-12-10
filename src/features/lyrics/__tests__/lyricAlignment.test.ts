import { describe, expect, it } from "vitest";
import {
  alignLyricsToTranscript,
  generateLrc,
  isLrc,
  lyricLinesToCaptionArtifacts,
  lyricsPrompt,
  normalizeForMatch,
  parseLrc,
  parseLyricsText,
  type TranscriptSegmentLike,
} from "../lyricAlignment";

/** Build a Whisper-like segment from [word, startMs, endMs] tuples. */
function segment(words: Array<[string, number, number]>): TranscriptSegmentLike {
  return {
    text: words.map(([w]) => w).join(" "),
    startMs: words[0][1],
    endMs: words[words.length - 1][2],
    words: words.map(([word, startMs, endMs]) => ({ word, startMs, endMs })),
  };
}

describe("parseLyricsText", () => {
  it("drops blank lines and section labels but keeps sung parentheticals", () => {
    const lines = parseLyricsText(
      "[Verse 1]\r\nHello  darkness\n\n(Chorus)\nChorus:\nmy old friend (oh yeah)\nBridge\n[Chorus x2]\n",
    );
    expect(lines).toEqual(["Hello darkness", "my old friend (oh yeah)"]);
  });
});

describe("normalizeForMatch", () => {
  it("folds case, accents and punctuation", () => {
    expect(normalizeForMatch("Café, DON'T!")).toBe("cafedont");
  });
});

describe("alignLyricsToTranscript", () => {
  it("uses transcript timing for matched words and the creator's text", () => {
    const result = alignLyricsToTranscript(
      ["Hello darkness, my old friend", "I've come to talk with you again"],
      [
        segment([["hello", 1000, 1400], ["darkness", 1400, 2000], ["my", 2100, 2300], ["old", 2300, 2600], ["friend", 2600, 3200]]),
        segment([["I've", 4000, 4200], ["come", 4200, 4500], ["to", 4500, 4600], ["talk", 4600, 5000], ["with", 5000, 5200], ["you", 5200, 5400], ["again", 5400, 6000]]),
      ],
    );

    expect(result.lines).toHaveLength(2);
    expect(result.matchRatio).toBe(1);
    expect(result.lines[0].text).toBe("Hello darkness, my old friend");
    expect(result.lines[0].words[0]).toMatchObject({ word: "Hello", startMs: 1000, endMs: 1400, anchored: true });
    expect(result.lines[0].words[1].word).toBe("darkness,");
    expect(result.lines[1].words[0].startMs).toBe(4000);
    // Lead-in before the first word, and lines never overlap.
    expect(result.lines[0].startMs).toBe(850);
    expect(result.lines[0].endMs).toBeLessThanOrEqual(result.lines[1].startMs);
  });

  it("handles Whisper sub-word tokens", () => {
    const result = alignLyricsToTranscript(
      ["beautiful sunrise"],
      [segment([["beaut", 500, 800], ["iful", 800, 1100], ["sun", 1200, 1450], ["rise", 1450, 1800]])],
    );
    expect(result.lines[0].words[0]).toMatchObject({ startMs: 500, endMs: 1100, anchored: true });
    expect(result.lines[0].words[1]).toMatchObject({ startMs: 1200, endMs: 1800, anchored: true });
  });

  it("tolerates misheard words and skips intro chatter", () => {
    const result = alignLyricsToTranscript(
      ["we will rock you"],
      [
        segment([["yeah", 0, 300], ["come", 300, 500], ["on", 500, 700]]),
        segment([["we", 2000, 2200], ["will", 2200, 2500], ["rack", 2500, 2900], ["you", 2900, 3300]]),
      ],
    );
    const [we, will, rock, you] = result.lines[0].words;
    expect(we.startMs).toBe(2000);
    expect(will.startMs).toBe(2200);
    expect(rock.anchored).toBe(true);
    expect(rock.startMs).toBeGreaterThanOrEqual(2500);
    expect(you.startMs).toBe(2900);
  });

  it("interpolates a line Whisper missed between its neighbours", () => {
    const result = alignLyricsToTranscript(
      ["first line here", "zzz qqq xxx", "third line now"],
      [
        segment([["first", 1000, 1300], ["line", 1300, 1600], ["here", 1600, 1900]]),
        segment([["third", 9000, 9300], ["line", 9300, 9600], ["now", 9600, 9900]]),
      ],
    );
    expect(result.lines).toHaveLength(3);
    const missing = result.lines[1];
    expect(missing.words.every((w) => !w.anchored)).toBe(true);
    // Placed in the gap, leading into the next anchored line.
    expect(missing.words[0].startMs).toBeGreaterThanOrEqual(1900);
    expect(missing.words[2].endMs).toBeLessThanOrEqual(9000);
    expect(missing.words[2].endMs).toBeGreaterThan(8000);
    expect(result.anchoredWords).toBe(6);
    expect(result.matchRatio).toBeCloseTo(6 / 9);
  });

  it("keeps repeated choruses in order", () => {
    const chorus: Array<[string, number, number]> = [["la", 0, 200], ["la", 200, 400], ["land", 400, 800]];
    const shift = (offset: number) => chorus.map(([w, s, e]) => [w, s + offset, e + offset] as [string, number, number]);
    const result = alignLyricsToTranscript(
      ["la la land", "la la land"],
      [segment(shift(1000)), segment(shift(5000))],
    );
    expect(result.lines[0].words[0].startMs).toBe(1000);
    expect(result.lines[1].words[0].startMs).toBe(5000);
  });

  it("returns no lines when the transcript is empty", () => {
    const result = alignLyricsToTranscript(["hello"], []);
    expect(result.lines).toEqual([]);
    expect(result.matchRatio).toBe(0);
  });
});

describe("LRC", () => {
  it("detects and parses multi-stamp lines, offsets and blank clear markers", () => {
    const text = "[ar:Someone]\n[offset:+500]\n[00:10.00][00:30.00]Chorus line\n[00:15.50]Verse words here\n[00:20.00]\n";
    expect(isLrc(text)).toBe(true);
    expect(isLrc("just plain lyrics")).toBe(false);

    const result = parseLrc(text);
    expect(result.lines.map((l) => [l.text, l.startMs, l.endMs])).toEqual([
      ["Chorus line", 9500, 15000],
      ["Verse words here", 15000, 19500],
      ["Chorus line", 29500, 33500],
    ]);
    const words = result.lines[1].words;
    expect(words[0].startMs).toBe(15000);
    // Un-timed words are paced naturally rather than stretched to the next line.
    expect(words[words.length - 1].endMs).toBeGreaterThan(15500);
    expect(words[words.length - 1].endMs).toBeLessThanOrEqual(19500);
  });

  it("parses enhanced word timing", () => {
    const result = parseLrc("[00:01.00]<00:01.00>Hey <00:01.50>there <00:02.25>you\n[00:04.00]next");
    expect(result.lines[0].text).toBe("Hey there you");
    expect(result.lines[0].words.map((w) => [w.word, w.startMs, w.endMs])).toEqual([
      ["Hey", 1000, 1500],
      ["there", 1500, 2250],
      ["you", 2250, 2475],
    ]);
  });

  it("round-trips timeline clips through generateLrc", () => {
    const lrc = generateLrc([
      { startTime: 1, duration: 2, text: "one", words: [{ word: "one", start: 0, end: 1 }] },
      { startTime: 3, duration: 1.5, text: "two" },
      { startTime: 65.25, duration: 2, text: "three" },
    ], { title: "Song" });
    expect(lrc).toBe("[ti:Song]\n[re:Videx]\n[00:01.00]one\n[00:03.00]two\n[00:04.50]\n[01:05.25]three\n[01:07.25]\n");
    const parsed = parseLrc(lrc);
    expect(parsed.lines.map((l) => [l.text, l.startMs, l.endMs])).toEqual([
      ["one", 1000, 3000],
      ["two", 3000, 4500],
      ["three", 65250, 67250],
    ]);

    const enhanced = generateLrc([{ startTime: 1, duration: 2, text: "a b", words: [{ word: "a", start: 0, end: 0.5 }, { word: "b", start: 0.5, end: 1 }] }], { enhanced: true });
    expect(enhanced).toContain("[00:01.00]<00:01.00>a <00:01.50>b");
  });
});

describe("lyricLinesToCaptionArtifacts", () => {
  const lines = parseLrc("[00:02.00]before trim\n[00:12.00]inside clip\n[00:19.00]crosses end\n[00:30.00]after").lines;

  it("maps source time through trimIn/startTime and clips to the media range", () => {
    // Song trimmed to start at 10s in the file, placed at 5s on the timeline, 10s long.
    const artifacts = lyricLinesToCaptionArtifacts(lines, { id: "song", startTime: 5, duration: 10, trimIn: 10 });
    expect(artifacts.map((a) => a.cue.text)).toEqual(["inside clip", "crosses end"]);
    expect(artifacts[0].startTime).toBeCloseTo(7);
    expect(artifacts[0].duration).toBeCloseTo(7);
    // Cut off at the media clip's end (timeline 15s).
    expect(artifacts[1].startTime).toBeCloseTo(14);
    expect(artifacts[1].duration).toBeCloseTo(1);
    // Words are relative to the cue and stay within it.
    for (const artifact of artifacts) {
      for (const w of artifact.words) {
        expect(w.start).toBeGreaterThanOrEqual(0);
        expect(w.end).toBeLessThanOrEqual(artifact.duration + 1e-9);
      }
    }
    expect(artifacts[0].cue.id).toBe("lyric-song-1");
  });
});

describe("lyricsPrompt", () => {
  it("caps the prompt length", () => {
    expect(lyricsPrompt(["a b c", "d e"], 4)).toBe("a b c d");
  });
});
