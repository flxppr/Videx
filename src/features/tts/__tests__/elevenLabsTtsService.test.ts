import { describe, expect, it, vi } from "vitest";
import { listElevenLabsVoices, synthesizeSpeech } from "../elevenLabsTtsService";

describe("ElevenLabs TTS service", () => {
  it("sends user credentials and returns generated audio bytes", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    vi.stubGlobal("fetch", fetchMock);
    const progress: number[] = [];

    const result = await synthesizeSpeech({
      apiKey: "secret-key",
      voiceId: "voice-1",
      text: "Hello from Videx",
      onProgress: (state) => progress.push(state.progress),
    });

    expect(result.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.elevenlabs.io/v1/text-to-speech/voice-1",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "xi-api-key": "secret-key" }),
        body: JSON.stringify({ text: "Hello from Videx", model_id: "eleven_multilingual_v2" }),
      }),
    );
    expect(progress[progress.length - 1]).toBe(1);
  });

  it("surfaces API errors and loads selectable voices", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ detail: { message: "Invalid API key" } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ voices: [{ voice_id: "voice-1", name: "Narrator" }] }),
      });
    vi.stubGlobal("fetch", fetchMock);

    await expect(synthesizeSpeech({ apiKey: "bad", voiceId: "voice-1", text: "Hi" }))
      .rejects.toThrow("Invalid API key");
    await expect(listElevenLabsVoices("good")).resolves.toEqual([
      { voice_id: "voice-1", name: "Narrator" },
    ]);
  });
});
