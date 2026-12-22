import { Button, Icon } from "@speakkit/ui";
import { voiceLine } from "../../features/voices";
import { speedLabel } from "../../shared/format";
import type { PopupModel } from "./types";

export function VoiceSpeedRow({ m, speedOpen, onVoice, onSpeed }: { m: PopupModel; speedOpen: boolean; onVoice: () => void; onSpeed: () => void }) {
  const list = m.voices.voices;
  return (
    <div className="pp-vs">
      <Button className="pp-voicebtn" onClick={onVoice}>
        <span className="sk-sr">Voice: </span>
        <span className="sk-grow">{voiceLine(list, m.voice)}</span>
        <Icon name="chevron-down" size={14} />
      </Button>
      <Button className="pp-speedbtn" aria-expanded={speedOpen} aria-label={`Speed ${speedLabel(m.speed)}`} onClick={onSpeed}>
        {speedLabel(m.speed)}
        <Icon name="chevron-down" size={14} />
      </Button>
    </div>
  );
}
