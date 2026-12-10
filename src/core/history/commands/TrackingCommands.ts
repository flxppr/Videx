import type { Command } from "../Command";
import { generateCommandId } from "../Command";
import type { Clip, TrackingResult } from "@/types";
import { useProjectStore } from "@/store/projectStore";

interface TrackingTimelineSnapshot {
  clips: Clip[];
  trackingData: TrackingResult[];
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Atomic history bridge for tracking results and target attachments.
 * Tracking results live on Project while generated position keyframes live on
 * clips; keeping both snapshots in one command makes undo/redo reversible.
 */
export class TrackingSnapshotCommand implements Command {
  readonly id: string;
  readonly timestamp: number;
  readonly undoable = true;
  readonly label: string;
  private readonly before: TrackingTimelineSnapshot;
  private readonly after: TrackingTimelineSnapshot;

  constructor(before: TrackingTimelineSnapshot, after: TrackingTimelineSnapshot, label = "Update Tracking") {
    this.id = generateCommandId();
    this.timestamp = Date.now();
    this.label = label;
    this.before = clone(before);
    this.after = clone(after);
  }

  apply(state: any): any {
    useProjectStore.setState((current) => ({
      project: current.project
        ? { ...current.project, trackingData: clone(this.after.trackingData), updatedAt: Date.now() }
        : current.project,
      isDirty: true,
    }));
    return { ...state, clips: clone(this.after.clips), epoch: state.epoch + 1 };
  }

  invert(): Command {
    return new TrackingSnapshotCommand(this.after, this.before, `Undo ${this.label}`);
  }
}

