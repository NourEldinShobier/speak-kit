import { useState, type ReactNode } from "react";
import { Button, Icon, SettingRow, Toggle } from "@speakkit/ui";

/** Small compositions of kit components shared by the options sections. */
export const ToggleRow = ({ title, desc, on, onChange }: { title: string; desc?: string; on: boolean; onChange: (v: boolean) => void }) => (
  <SettingRow label={title} description={desc} control={<Toggle checked={on} aria-label={title} onChange={onChange} />} />
);

/** Two toggle columns separated by hairlines, as in the "Where it appears" and "What to skip" cards. */
export function ToggleGrid({ items }: { items: { title: string; desc?: string; on: boolean; onChange: (v: boolean) => void }[] }) {
  return (
    <div className="op-grid2">
      {items.map((it) => (
        <ToggleRow key={it.title} {...it} />
      ))}
    </div>
  );
}

export function PageHead({
  title,
  desc,
  saved,
  onReset,
  resetLabel = "Reset section",
  children,
}: {
  title: string;
  desc: string;
  saved?: boolean;
  onReset?: () => void;
  resetLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className="op-head">
      <div>
        <h1>{title}</h1>
        <p>{desc}</p>
      </div>
      <div className="op-head-r">
        {children}
        {saved && (
          <span className="op-saved" role="status">
            <Icon name="circle-check" size={14} />
            Saved
          </span>
        )}
        {onReset && (
          <Button iconRight="refresh" onClick={onReset}>
            {resetLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

/** A titled r12 card. Rows go inside as SettingRow / ToggleRow. */
export const Card = ({ title, children, desc, id }: { title?: string; desc?: string; children: ReactNode; id?: string }) => (
  <section className="op-sec" aria-labelledby={id}>
    {title && <h2 id={id}>{title}</h2>}
    <div className="lm-card op-card">
      {desc && <p className="op-card-d">{desc}</p>}
      {children}
    </div>
  </section>
);

/** A fold that starts collapsed. Its content is built only once it has been opened, so a lazily loaded body is not fetched for a page that never opens it. */
export function Advanced({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="op-fold" onToggle={(e) => setOpen(e.currentTarget.hasAttribute("open"))}>
      <summary>
        <Icon name="chevron-right" size={14} />
        Advanced
      </summary>
      {open && <div className="op-fold-body">{children}</div>}
    </details>
  );
}
