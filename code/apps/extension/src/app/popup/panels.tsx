import { Button, Icon, Slider } from "@speakkit/ui";
import { VoiceList } from "../../features/voices";
import { clampSpeed, speedLabel } from "../../shared/format";
import type { PopupActions, PopupModel } from "./types";

const SPEEDS = [0.5, 1, 1.2, 1.5, 2, 3];

/** Speed and voice panels: closed at start, so the popup loads them on demand (size budget). */
export function SpeedPanel({ m, a }: { m: PopupModel; a: PopupActions }) {
  return (
    <section className="pp-speed">
      <div className="pp-srow">
        <span>Speed</span>
        <output aria-live="polite">{speedLabel(m.speed)}</output>
      </div>
      <Slider aria-label="Speed" value={m.speed} min={0.5} max={3} step={0.1} onChange={(v) => a.setSpeed(clampSpeed(v))} />
      <div className="pp-slider-l">
        <span>0.5x</span>
        <span>3x</span>
      </div>
      <div className="lm-seg pp-presets" role="group" aria-label="Speed presets">
        {SPEEDS.map((s) => (
          <button key={s} type="button" className="lm-seg__opt" aria-pressed={Math.abs(s - m.speed) < 0.05} onClick={() => a.setSpeed(s)}>
            <span className="lm-seg__label" data-label={speedLabel(s)}>
              {speedLabel(s)}
            </span>
          </button>
        ))}
      </div>
      <div className="pp-speed-f">
        <Button variant="ghost" size="sm" iconLeft="refresh" onClick={() => a.setSpeed(1)}>
          Reset to 1x
        </Button>
        <span>Arrow keys change speed by 0.1x</span>
      </div>
    </section>
  );
}

/** Voice picker: header, search and filters, voice list with preview buttons, one note. No player strip. */
export function VoicePanel({ m, a, onDone }: { m: PopupModel; a: PopupActions; onDone: () => void }) {
  return (
    <>
      <div className="sk-voices__head">
        <h2>Voice</h2>
        <button type="button" className="sk-link" onClick={onDone}>
          Done
          <Icon name="chevron-up" size={14} />
        </button>
      </div>
      <VoiceList state={m.voices} selected={m.voice} onSelect={a.setVoice} onPreview={a.preview} />
      <p className="pp-note">
        <Icon name="info-circle" size={14} />
        <span>Quality is Kokoro's own rating, from A (best) to C. Previewing a voice pauses the reading.</span>
      </p>
    </>
  );
}
