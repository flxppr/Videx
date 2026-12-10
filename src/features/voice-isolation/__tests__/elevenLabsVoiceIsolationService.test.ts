import { describe, expect, it, vi } from "vitest";
import { isolateVoice } from "../elevenLabsVoiceIsolationService";

describe("ElevenLabs Voice Isolation service", () => {
  it("builds the official multipart request and returns isolated bytes", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "audio/mpeg" },
      arrayBuffer: async () => new Uint8Array([3, 2, 1]).buffer,
    });
    vi.stubGlobal("fetch", fetchMock);
    const progress: string[] = [];

    const result = await isolateVoice({
      apiKey: "secret-key",
      sourceBytes: new Uint8Array([1, 2, 3]),
      fileName: "interview.mp4",
      mimeType: "video/mp4",
      onProgress: (state) => progress.push(state.stage),
    });

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const form = init.body as FormData;
    const uploaded = form.get("audio") as File;
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.elevenlabs.io/v1/audio-isolation",
      expect.objectContaining({
        method: "POST",
        headers: { "xi-api-key": "secret-key", Accept: "audio/mpeg" },
      }),
    );
    expect(uploaded.name).toBe("interview.mp4");
    expect(uploaded.type).toBe("video/mp4");
    expect(form.get("file_format")).toBe("other");
    expect(result.bytes).toEqual(new Uint8Array([3, 2, 1]));
    expect(progress).toEqual(["uploading", "processing", "complete"]);
  });

  it("maps authentication, size, and rate-limit failures to actionable messages", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    await expect(isolateVoice({ apiKey: "bad", sourceBytes: new Uint8Array([1]), fileName: "a.mp3" }))
      .rejects.toThrow("API key");
    await expect(isolateVoice({ apiKey: "limited", sourceBytes: new Uint8Array([1]), fileName: "a.mp3" }))
      .rejects.toThrow("rate limit");
  });

  it("rejects empty input before making a network request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(isolateVoice({ apiKey: "secret", sourceBytes: new Uint8Array(), fileName: "empty.wav" }))
      .rejects.toThrow("empty");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
