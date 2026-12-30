import type { ReactNode } from "react";
import type { Mark } from "../../../shared/meetings/contract";

/** Text with the matching stretches marked. */
export function Marks({ text, marks }: { text: string; marks: readonly Mark[] }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of marks) {
    if (m.from > at) out.push(text.slice(at, m.from));
    out.push(<mark key={m.from}>{text.slice(m.from, m.to)}</mark>);
    at = m.to;
  }
  return (
    <>
      {out}
      {text.slice(at)}
    </>
  );
}
