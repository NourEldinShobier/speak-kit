import { Icon } from "@speakkit/ui";

const PUZZLE =
  "M4 7h3a1 1 0 0 0 1-1V5a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0-1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-1a2 2 0 0 0-4 0v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h1a2 2 0 0 0 0-4H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1";

export const Puzzle = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <path d={PUZZLE} />
  </svg>
);

/** Small drawings of what the person will see in the browser. The words in them are the browser's own, so they are not translated. */
export function Picture({ step, address }: { step: 1 | 2 | 3; address: string }) {
  return (
    <div className="sk-pic" aria-hidden="true" dir="ltr">
      <div className="sk-pic__win">
        {step === 1 && (
          <span className="sk-pic__bar">
            <Puzzle />
            {address}
          </span>
        )}
        {step === 2 && (
          <span className="sk-pic__switch">
            Developer mode
            <i />
          </span>
        )}
        {step === 3 && <span className="sk-pic__btn">Load unpacked</span>}
        <span className="sk-pic__line" />
        {step === 1 && <span className="sk-pic__line sk-pic__line--long" />}
      </div>
    </div>
  );
}

/** The toolbar's puzzle button with the list it opens, where Speak Kit is pinned. */
export function PinPicture() {
  return (
    <div className="sk-pin" aria-hidden="true" dir="ltr">
      <div className="sk-pin__bar">
        <span />
        <b>
          <Puzzle />
        </b>
      </div>
      <div className="sk-pin__menu">
        <Icon name="volume" size={16} />
        Speak Kit
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
          <path d="M15 4.5 19.5 9l-2 .5-3 3 -.5 4-1 1L7 11.5l1-1 4-.5 3-3ZM10 14l-5.5 5.5" />
        </svg>
      </div>
    </div>
  );
}
