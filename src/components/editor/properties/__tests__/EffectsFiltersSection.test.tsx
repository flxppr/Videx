import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EffectsFiltersSection } from "../EffectsFiltersSection";
import type { Clip } from "@/types";

const clipWithEffects: Clip = {
  id: "video-1",
  kind: "video",
  trackId: "track-1",
  mediaId: "media-1",
  startTime: 0,
  duration: 5,
  trimIn: 0,
  trimOut: 5,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  opacity: 1,
  rotation: 0,
  effects: [
    { id: "blur", effectId: "blur", renderer: "blur", type: "effect", name: "Blur", params: {}, intensity: 0.5, startTime: 0, duration: 5 },
    { id: "glitch", effectId: "glitch", renderer: "glitch", type: "effect", name: "Glitch", params: {}, intensity: 0.75, startTime: 0, duration: 5 },
  ],
};

describe("EffectsFiltersSection", () => {
  it("supports non-destructive bypass, ordering, removal, and reset", () => {
    const handleUpdate = vi.fn();
    render(<EffectsFiltersSection selectedClip={clipWithEffects} handleUpdate={handleUpdate} />);

    fireEvent.click(screen.getByRole("button", { name: /video effects/i }));
    fireEvent.click(screen.getByRole("button", { name: "Disable Blur" }));
    expect(handleUpdate).toHaveBeenLastCalledWith("effects", [
      expect.objectContaining({ id: "blur", enabled: false }),
      expect.objectContaining({ id: "glitch" }),
    ]);

    fireEvent.click(screen.getAllByRole("button", { name: "Move effect down" })[0]);
    expect(handleUpdate).toHaveBeenLastCalledWith("effects", [
      expect.objectContaining({ id: "glitch" }),
      expect.objectContaining({ id: "blur" }),
    ]);

    fireEvent.click(screen.getAllByRole("button", { name: "Reset" })[0]);
    expect(handleUpdate).toHaveBeenLastCalledWith("effects", [
      expect.objectContaining({ id: "blur", intensity: 1, enabled: true, keyframes: undefined }),
      expect.objectContaining({ id: "glitch" }),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Remove Blur" }));
    expect(handleUpdate).toHaveBeenLastCalledWith("effects", [expect.objectContaining({ id: "glitch" })]);
  });
});
