import { create } from "zustand";
import { persist } from "zustand/middleware";

interface TtsStore {
  apiKey: string;
  voiceId: string;
  modelId: string;
  setApiKey: (apiKey: string) => void;
  setVoiceId: (voiceId: string) => void;
  setModelId: (modelId: string) => void;
}

export const useTtsStore = create<TtsStore>()(
  persist(
    (set) => ({
      apiKey: "",
      voiceId: "",
      modelId: "eleven_multilingual_v2",
      setApiKey: (apiKey) => set({ apiKey }),
      setVoiceId: (voiceId) => set({ voiceId }),
      setModelId: (modelId) => set({ modelId }),
    }),
    {
      name: "videx-elevenlabs-settings",
      // Credentials remain local settings and are never written to .videx files.
      partialize: (state) => ({
        apiKey: state.apiKey,
        voiceId: state.voiceId,
        modelId: state.modelId,
      }),
    },
  ),
);
