import { describe, expect, it } from "vitest";
import { replaceCaptionWord } from "../captionCorrections";

describe("captionCorrections", () => {
  it("replaces whole words without changing word timing", () => {
    const words = [
      { word: "codeneck", start: 0, end: 0.4, probability: 0.3 },
      { word: "codec", start: 0.4, end: 0.8 },
    ];
    const result = replaceCaptionWord("codeneck, codec", words, "codeneck", "codex");
    expect(result.text).toBe("codex, codec");
    expect(result.replacements).toBe(1);
    expect(result.words).toEqual([
      { word: "codex", start: 0, end: 0.4, probability: 0.3 },
      words[1],
    ]);
  });

  it("matches case-insensitively and does not replace embedded strings", () => {
    const result = replaceCaptionWord("Codeneck codeneck codenecker", [], "codeneck", "Codex");
    expect(result.text).toBe("Codex Codex codenecker");
    expect(result.replacements).toBe(2);
  });
});
