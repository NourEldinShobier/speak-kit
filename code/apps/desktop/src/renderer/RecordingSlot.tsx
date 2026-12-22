import { RecordingChip } from "./features/meetings";

/** The title bar's place for the meeting recording chip, left of the bell. While it has a child, the search field keeps 8 px clear of it. */
export function RecordingSlot({ onOpenMeeting }: { onOpenMeeting(id: string): void }) {
  return <RecordingChip onOpenMeeting={onOpenMeeting} />;
}
