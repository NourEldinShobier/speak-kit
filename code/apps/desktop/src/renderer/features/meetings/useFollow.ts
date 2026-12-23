import { useEffect, useState, type RefObject } from "react";

interface Span {
  top: number;
  bottom: number;
}

export interface FollowPorts {
  /** The part of the panel where lines can be read, below the Transcript line. */
  view(): Span | null;
  /** Where the line being played is now. */
  line(): Span | null;
  /** Somebody types on this page: the text must not move away from them. */
  typing(): boolean;
  scroll(by: number, smooth: boolean): void;
}

export interface Follow {
  /** Play was pressed: follow from here on. */
  start(): void;
  /** The person moved the page: leave it where they put it. */
  stop(): void;
  /** Another line is being played. */
  keep(): void;
}

/** This much of a long line has to be in view. */
const LINE_PX = 34;

/** Keeps the line being played in view until the person scrolls. It moves the page only when the line has left the view, and then puts it at a third of the height. */
export function createFollow({ view, line, typing, scroll }: FollowPorts): Follow {
  let on = false;
  return {
    start: () => void (on = true),
    stop: () => void (on = false),
    keep() {
      if (!on || typing()) return;
      const v = view();
      const l = line();
      if (!v || !l) return;
      if (l.top >= v.top && Math.min(l.bottom, l.top + LINE_PX) <= v.bottom) return;
      const height = v.bottom - v.top;
      const by = l.top - (v.top + height / 3);
      scroll(by, Math.abs(by) < height);
    },
  };
}

const MOVES = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "Tab"]);
const isField = (el: Element | null) => !!el?.matches("textarea, input");
/** The Transcript line that sticks to the top of the panel. */
const BAR_PX = 48;

export const lineElement = (list: Element | null, line: number) => list?.querySelector<HTMLElement>(`[data-line="${line}"]`) ?? null;

const panelOf = (list: Element | null) => list?.closest<HTMLElement>(".sk-main") ?? null;

/** Follows line number `line` of `list` inside the scrolling panel while `playing`. */
export function useFollow(list: RefObject<HTMLDivElement | null>, line: number, playing: boolean): () => void {
  const [at] = useState(() => ({ line }));
  const [follow] = useState(() =>
    createFollow({
      view: () => {
        const box = panelOf(list.current)?.getBoundingClientRect();
        return box ? { top: box.top + BAR_PX, bottom: box.bottom } : null;
      },
      line: () => lineElement(list.current, at.line)?.getBoundingClientRect() ?? null,
      typing: () => isField(document.activeElement),
      scroll: (by, smooth) => panelOf(list.current)?.scrollBy({ top: by, behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" }),
    }),
  );
  useEffect(() => {
    at.line = line;
    if (playing) follow.keep();
  }, [at, follow, line, playing]);
  useEffect(() => {
    const el = panelOf(list.current);
    if (!playing || !el) return;
    // What a person does to scroll. The scroll event itself also comes from us, and from lines that get their real height.
    const wheel = (e: WheelEvent) => !e.ctrlKey && follow.stop();
    const press = (e: KeyboardEvent) => MOVES.has(e.key) && !isField(e.target as Element) && follow.stop();
    // The scroll bar, or the middle button.
    const down = (e: PointerEvent) => (e.target === el || e.button === 1) && follow.stop();
    const touch = () => follow.stop();
    el.addEventListener("wheel", wheel, { passive: true });
    el.addEventListener("touchmove", touch, { passive: true });
    el.addEventListener("pointerdown", down);
    el.addEventListener("keydown", press);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchmove", touch);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("keydown", press);
    };
  }, [follow, list, playing]);
  return follow.start;
}
