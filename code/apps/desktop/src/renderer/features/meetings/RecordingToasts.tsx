import { useEffect, useState } from "react";
import type { MeetingState } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { MeetingToast } from "./parts";
import { hidesReady, useViewing } from "./viewing";

/** The meeting just saved, once its text is in the library. */
function useTextReady(state: MeetingState) {
  const saved = state.state === "idle" ? state.saved?.meeting.id : undefined;
  const [waiting, setWaiting] = useState<string | null>(null);
  const [ready, setReady] = useState<{ id: string; title: string; minutes: number } | null>(null);
  useEffect(() => {
    // The library names a meeting's transcript after the recording.
    if (saved) setWaiting(`meeting-${saved}`);
  }, [saved]);
  useEffect(() => {
    const api = window.speakkitTranscripts;
    if (!waiting || !api) return;
    const check = () =>
      void api.list({}).then(
        (rows) => {
          const row = rows.find((r) => r.id === waiting && r.status === "done");
          if (!row) return;
          setReady({ id: row.id, title: row.title, minutes: Math.max(1, Math.round(row.durationSec / 60)) });
          setWaiting(null);
        },
        () => {},
      );
    check();
    return api.onPush(check);
  }, [waiting]);
  const shownId = ready?.id;
  // A meeting deleted while its toast is up takes the toast with it.
  useEffect(() => {
    const api = window.speakkitTranscripts;
    if (!shownId || !api) return;
    return api.onPush(
      () =>
        void api.list({}).then(
          (rows) => !rows.some((r) => r.id === shownId) && setReady(null),
          () => {},
        ),
    );
  }, [shownId]);
  return [ready, () => setReady(null)] as const;
}

const ends = {
  disk: ["red", "alert-circle", "meet.diskTitle", "meet.diskBody"],
  cap: ["orange", "info-circle", "meet.capTitle", "meet.capBody"],
  lost: ["red", "alert-circle", "meet.lostTitle", "meet.lostBody"],
} as const;

function endedWhy(state: MeetingState) {
  if (state.state === "idle" && state.saved?.endedBy === "cap") return "cap";
  if (state.state === "failed" && state.meetingId) return state.reason === "disk-full" ? "disk" : "lost";
  return null;
}

/** Why a recording ended by itself. */
export function RecordingToasts({ state, onOpenMeeting }: { state: MeetingState; onOpenMeeting(id: string): void }) {
  const { t } = useT();
  const [ready, dismissReady] = useTextReady(state);
  const viewing = useViewing();
  const why = endedWhy(state);
  const [shown, setShown] = useState<keyof typeof ends | null>(null);
  useEffect(() => {
    if (why) setShown(why);
  }, [why]);
  const hidden = !!ready && hidesReady(viewing, ready.id);
  useEffect(() => {
    if (hidden) dismissReady();
  }, [hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown) {
    if (!ready || hidden) return null;
    const open = () => {
      dismissReady();
      onOpenMeeting(ready.id);
    };
    return (
      <MeetingToast
        key={ready.id}
        timeoutMs={8000}
        tone="ok"
        icon="circle-check"
        title={t("meet.readyTitle")}
        body={t("meet.readyBody", { title: ready.title, minutes: ready.minutes })}
        onClose={dismissReady}
        action={{ label: t("meet.open"), onClick: open }}
      />
    );
  }
  const [tone, icon, title, body] = ends[shown];
  return <MeetingToast key={shown} tone={tone} icon={icon} title={t(title)} body={t(body)} onClose={() => setShown(null)} />;
}
