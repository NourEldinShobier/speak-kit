import { RecordingChip } from "./features/meetings";

/** The title bar's place for the meeting recording chip, left of the bell. While it has a child, the search field keeps 6 px clear of it. */
export function RecordingSlot(p: { hidden: boolean; onOpenMeeting(id: string): void; onOpenRecording(): void }) {
  return <RecordingChip {...p} />;
}
