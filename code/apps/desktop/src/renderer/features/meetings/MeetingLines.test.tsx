import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {} };
});

import { MeetingLines, type MeetingLinesProps } from "./MeetingLines";
import { nameToSave, shortName } from "./others-name";
import { createFollow } from "./useFollow";

const lines = (p: Partial<MeetingLinesProps> = {}) =>
  renderToStaticMarkup(
    <MeetingLines
      ref={createRef<HTMLDivElement>()}
      id="meeting-1"
      segments={[
        { start: 4, end: 9, text: "Shall we start?", speaker: "others" },
        { start: 3753, end: 3760, text: "Yes.", speaker: "you" },
      ]}
      others="Print shop"
      long={false}
      line={-1}
      playing={false}
      onPlay={() => {}}
      onPause={() => {}}
      onSaved={() => {}}
      {...p}
    />,
  );

describe("the lines of a meeting", () => {
  it("uses the saved name and offers to play from each line", () => {
    const html = lines();
    for (const text of ["Print shop", "Play from 0:04", "Play from 1:02:33", "Edit line"]) expect(html).toContain(text);
    expect(html).not.toContain("Others");
    expect(html).not.toContain("aria-current");
  });
  it("marks the line only while it is played", () => {
    expect(lines({ line: 1, playing: true }).match(/aria-current="true"/g)).toHaveLength(1);
    expect(lines({ line: 1 })).not.toContain("aria-current");
  });
  it("shows plain times when there is nothing to play", () => {
    const html = lines({ onPlay: undefined });
    expect(html).not.toContain("Play from");
    expect(html).toContain("1:02:33");
  });
});

describe("naming the others", () => {
  it("saves only a change, and nothing in place of the word Others", () => {
    expect(nameToSave("  Print   shop ", undefined, "Others")).toBe("Print shop");
    expect(nameToSave("Print shop", "Print shop", "Others")).toBeNull();
    expect(nameToSave("", "Print shop", "Others")).toBe("");
    expect(nameToSave("Others", "Print shop", "Others")).toBe("");
    expect(nameToSave(" ", undefined, "Others")).toBeNull();
  });
  it("shortens a long name for the button", () => {
    expect(shortName("Print shop")).toBe("Print shop");
    expect(shortName("Interior design studio")).toBe("Interior desi…");
  });
});

describe("following the line that is played", () => {
  const setup = () => {
    const at = { top: 100, bottom: 134, typing: false };
    const scrolls: [number, boolean][] = [];
    const follow = createFollow({ view: () => ({ top: 48, bottom: 648 }), line: () => at, typing: () => at.typing, scroll: (by, smooth) => scrolls.push([by, smooth]) });
    const move = (top: number) => {
      Object.assign(at, { top, bottom: top + 34 });
      follow.keep();
    };
    return { at, scrolls, follow, move };
  };
  it("leaves a line in view alone and brings back one that left it", () => {
    const { scrolls, follow, move } = setup();
    follow.start();
    move(300);
    expect(scrolls).toEqual([]);
    move(640);
    // To a third of the view, smoothly because it is near.
    expect(scrolls).toEqual([[392, true]]);
    move(20);
    move(90_000);
    expect(scrolls.slice(1)).toEqual([
      [-228, true],
      [89_752, false],
    ]);
  });
  it("stops when the person scrolls, until the next Play", () => {
    const { scrolls, follow, move } = setup();
    move(900);
    follow.start();
    follow.stop();
    move(900);
    expect(scrolls).toEqual([]);
    follow.start();
    move(900);
    expect(scrolls).toHaveLength(1);
  });
  it("does not move the page while somebody types", () => {
    const { at, scrolls, follow, move } = setup();
    follow.start();
    at.typing = true;
    move(900);
    expect(scrolls).toEqual([]);
    at.typing = false;
    move(900);
    expect(scrolls).toHaveLength(1);
  });
});
