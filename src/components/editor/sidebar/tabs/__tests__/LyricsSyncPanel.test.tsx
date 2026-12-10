import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Clip, MediaAsset } from "@/types";

const { mockInvoke } = vi.hoisted(() => ({ mockInvoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mockInvoke }));
vi.mock("@/core/platform", () => ({ platform: { isCapacitor: () => false } }));

import { LyricsSyncPanel } from "../LyricsSyncPanel";

const song = {
  id: "clip-song",
  kind: "audio",
  trackId: "track-audio",
  mediaId: "asset-song",
  startTime: 2,
  duration: 30,
  trimIn: 0,
} as unknown as Clip;

const asset = { id: "asset-song", name: "My Song.mp3", path: "C:/media/song.mp3" } as unknown as MediaAsset;

function renderPanel(overrides: Partial<React.ComponentProps<typeof LyricsSyncPanel>> = {}) {
  const onApply = vi.fn();
  const onOpenSettings = vi.fn();
  render(
    <LyricsSyncPanel
      clips={[song]}
      mediaAssets={[asset]}
      lyricClips={[]}
      whisperModel="base"
      whisperLanguage="auto"
      whisperReady
      onOpenSettings={onOpenSettings}
      onApply={onApply}
      {...overrides}
    />,
  );
  return { onApply, onOpenSettings };
}

describe("LyricsSyncPanel", () => {
  beforeEach(() => mockInvoke.mockReset());

  it("listens with Whisper (primed with the lyrics) and applies aligned lines on the song clip", async () => {
    mockInvoke.mockResolvedValue([
      {
        text: "hello world",
        startMs: 1000,
        endMs: 2000,
        words: [
          { word: "hello", startMs: 1000, endMs: 1400 },
          { word: "world", startMs: 1400, endMs: 2000 },
        ],
      },
      {
        text: "good night",
        startMs: 5000,
        endMs: 6000,
        words: [
          { word: "good", startMs: 5000, endMs: 5400 },
          { word: "night", startMs: 5400, endMs: 6000 },
        ],
      },
    ]);
    const { onApply } = renderPanel();

    fireEvent.change(screen.getByLabelText("Song lyrics"), {
      target: { value: "[Verse]\nHello world\nGood night!" },
    });
    expect(screen.getByText(/2 lines/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Sync Lyrics to Song/ }));

    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(mockInvoke).toHaveBeenCalledWith("generate_auto_captions", {
      videoPath: "C:/media/song.mp3",
      modelSize: "base",
      language: null,
      initialPrompt: "Hello world Good night!",
    });

    const [artifacts, label] = onApply.mock.calls[0];
    expect(label).toBe("Sync Lyrics");
    expect(artifacts.map((a: any) => a.cue.text)).toEqual(["Hello world", "Good night!"]);
    // Source 1.0s on a clip placed at 2s → timeline 3.0s, minus the 150ms lead-in.
    expect(artifacts[0].startTime).toBeCloseTo(2.85);
    expect(artifacts[0].words[0].word).toBe("Hello");
    expect(artifacts[0].words[0].start).toBeCloseTo(0.15);
    expect(await screen.findByText(/Synced 2 lines · 100% of words heard/)).toBeTruthy();
  });

  it("places LRC lyrics without running Whisper", async () => {
    const { onApply } = renderPanel({ whisperReady: false });
    fireEvent.change(screen.getByLabelText("Song lyrics"), {
      target: { value: "[00:01.00]first\n[00:04.00]second\n" },
    });
    expect(screen.getByText("LRC timed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Place Timed Lyrics/ }));

    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(mockInvoke).not.toHaveBeenCalled();
    const [artifacts, label] = onApply.mock.calls[0];
    expect(label).toBe("Place LRC Lyrics");
    expect(artifacts.map((a: any) => [a.cue.text, a.startTime])).toEqual([["first", 3], ["second", 6]]);
  });

  it("refuses to apply when the vocals don't match the lyrics", async () => {
    mockInvoke.mockResolvedValue([
      { text: "zzz", startMs: 0, endMs: 1000, words: [{ word: "qqqq", startMs: 0, endMs: 1000 }] },
    ]);
    const { onApply } = renderPanel();
    fireEvent.change(screen.getByLabelText("Song lyrics"), { target: { value: "hello world\ngood night" } });
    fireEvent.click(screen.getByRole("button", { name: /Sync Lyrics to Song/ }));

    expect(await screen.findByText(/Couldn't hear these lyrics/)).toBeTruthy();
    expect(onApply).not.toHaveBeenCalled();
  });

  it("sends the user to Settings when the Whisper model is missing", () => {
    const { onApply, onOpenSettings } = renderPanel({ whisperReady: false });
    fireEvent.change(screen.getByLabelText("Song lyrics"), { target: { value: "hello world" } });
    fireEvent.click(screen.getByRole("button", { name: /Sync Lyrics to Song/ }));
    expect(onOpenSettings).toHaveBeenCalled();
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });
});
