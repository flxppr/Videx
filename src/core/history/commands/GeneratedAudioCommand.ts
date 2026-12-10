import type { Command } from "../Command";
import { generateCommandId } from "../Command";
import type { MediaAsset, Clip, Track } from "@/types";
import { useProjectStore } from "@/store/projectStore";

interface TimelineSnapshot {
  clips: Clip[];
  tracks: Track[];
  epoch: number;
  [key: string]: any;
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Atomically adds/removes a generated audio asset and its timeline clip.
 * The project asset list is synchronized as part of the existing command
 * journal, so undo/redo cannot split the asset and timeline mutations.
 */
export class GeneratedAudioCommand implements Command {
  readonly id: string;
  readonly timestamp: number;
  readonly undoable = true;
  readonly label: string;
  private readonly beforeAssets: MediaAsset[];
  private readonly afterAssets: MediaAsset[];
  private readonly beforeClips: Clip[];
  private readonly afterClips: Clip[];
  private readonly beforeTracks: Track[];
  private readonly afterTracks: Track[];

  constructor(
    before: Pick<TimelineSnapshot, "clips" | "tracks"> & { mediaAssets: MediaAsset[] },
    after: Pick<TimelineSnapshot, "clips" | "tracks"> & { mediaAssets: MediaAsset[] },
    label = "Add Generated Voiceover",
  ) {
    this.id = generateCommandId();
    this.timestamp = Date.now();
    this.label = label;
    this.beforeAssets = clone(before.mediaAssets);
    this.afterAssets = clone(after.mediaAssets);
    this.beforeClips = clone(before.clips);
    this.afterClips = clone(after.clips);
    this.beforeTracks = clone(before.tracks);
    this.afterTracks = clone(after.tracks);
  }

  apply(state: TimelineSnapshot): TimelineSnapshot {
    useProjectStore.setState({ mediaAssets: clone(this.afterAssets), isDirty: true });
    return {
      ...state,
      clips: clone(this.afterClips),
      tracks: clone(this.afterTracks),
      epoch: state.epoch + 1,
    };
  }

  invert(): Command {
    return new GeneratedAudioCommand(
      { mediaAssets: this.afterAssets, clips: this.afterClips, tracks: this.afterTracks },
      { mediaAssets: this.beforeAssets, clips: this.beforeClips, tracks: this.beforeTracks },
      `Undo ${this.label}`,
    );
  }
}
