import { describe, expect, it } from "vitest";
import {
  buildPlainTextEffectConfig,
  parsePlainTextGradient,
} from "../textRasterizer";

describe("plain text gradient rendering", () => {
  it("converts persisted hex stops into the engine gradient contract", () => {
    expect(parsePlainTextGradient("#ff0066, #7c6fff, #00e5ff")).toEqual([
      { color: "#ff0066", offset: 0 },
      { color: "#7c6fff", offset: 50 },
      { color: "#00e5ff", offset: 100 },
    ]);

    const config = buildPlainTextEffectConfig(
      {
        color: "#ff0066, #7c6fff",
        text: "Gradient",
        fontFamily: "Inter Variable",
        fontSize: 64,
        fontWeight: "normal",
        fontStyle: "normal",
        letterSpacing: 0,
        lineHeight: 1.2,
        textRole: "title",
        width: 500,
        height: 100,
      } as any,
      500,
      100,
      64,
      1,
      1,
    );

    expect(config.fillType).toBe("linear");
    expect(config.fillGradientStops).toEqual([
      { color: "#ff0066", offset: 0 },
      { color: "#7c6fff", offset: 100 },
    ]);
  });

  it("keeps comma-containing CSS colors as solid fills", () => {
    expect(parsePlainTextGradient("rgba(255, 255, 255, 0.8)")).toBeNull();
  });
});
