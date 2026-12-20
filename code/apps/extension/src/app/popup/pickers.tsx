import { Avatar, Button, Icon } from "@speakkit/ui";
import { voiceLine, voiceName } from "../../features/voices";
import { speedLabel } from "../../shared/format";
import type { PopupModel } from "./types";

export function VoiceSpeedRow({ m, speedOpen, onVoice, onSpeed }: { m: PopupModel; speedOpen: boolean; onVoice: () => void; onSpeed: () => void }) {
  const list = m.voices.voices;
  return (
    <div className="pp-vs">
      <Button className="pp-voicebtn" onClick={onVoice}>
        <span className="sk-sr">Voice: </span>
        <Avatar name={voiceName(list, m.voice)} size={20} tone="accent" aria-hidden />
        <span className="sk-grow">{voiceLine(list, m.voice)}</span>
        <Icon name="chevron-down" size={14} />
      </Button>
      <Button className="pp-speedbtn" aria-expanded={speedOpen} aria-label={`Speed ${speedLabel(m.speed)}`} onClick={onSpeed}>
        {speedLabel(m.speed)}
      </Button>
    </div>
  );
}
