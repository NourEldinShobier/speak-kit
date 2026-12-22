import { describe, expect, it } from "vite-plus/test";
import { GUARD, TEMPLATE_IDS, type TemplateId } from "@speakkit/dictation";
import { instructions } from "./openai-rewriter";

describe("writer instructions", () => {
  it("tells the model the capital and full-stop choices, and asks for capitals only when they are on", () => {
    expect(instructions()).toContain("capital letters");
    expect(instructions({ capitals: "sentence", stripFinalStop: false })).toContain("capital letters");
    expect(instructions({ capitals: "keep", stripFinalStop: true })).toContain("Do not change any capital");
    expect(instructions({ capitals: "keep", stripFinalStop: true })).toContain("Do not end the text with a full stop");
  });

  const KEY: Record<TemplateId, string> = {
    tidy: "You tidy dictated text.",
    exact: "Change nothing else: keep every word, filler and repetition exactly as said.",
    message: "as a relaxed chat message",
    email: "as the body of an email",
    formal: "in a formal, neutral register",
    notes: "into brief notes",
    concise: "Shorten this dictated text.",
    technical: "for a code editor or terminal",
    professional: "as a calm, professional one",
    firm: "so it stays firm but polite",
    diplomatic: "as a warm, diplomatic one",
  };

  it("builds the prompt of every template from its task and the guard, in at most 123 words", () => {
    for (const id of TEMPLATE_IDS) {
      const text = instructions({ capitals: "sentence", stripFinalStop: false, template: id });
      expect(text, id).toContain(KEY[id]);
      expect(text.endsWith(GUARD), id).toBe(true);
      expect(text.split(/\s+/).length, id).toBeLessThanOrEqual(123);
    }
  });

  it("uses Tidy when no template is named, and puts the capital and full-stop notes before the guard", () => {
    expect(instructions()).toBe(instructions({ capitals: "sentence", stripFinalStop: false, template: "tidy" }));
    const text = instructions({ capitals: "keep", stripFinalStop: true, template: "email" });
    expect(text).toContain("as the body of an email");
    expect(text.endsWith(`Do not change any capital or small letter. Do not end the text with a full stop. ${GUARD}`)).toBe(true);
  });

  const mine = { id: "u-abc123", name: "Support", line: "", prompt: "Write like a friendly support agent.", keepsLists: false };

  it("uses the prompt of a style the person wrote in place of a template's, then the capital notes and the guard", () => {
    const text = instructions({ capitals: "keep", stripFinalStop: false, template: mine.id, styles: [mine] });
    expect(text).toBe(`Write like a friendly support agent. Do not change any capital or small letter. ${GUARD}`);
  });

  it("uses Tidy for a style that was deleted, or one that is not in the list", () => {
    const tidy = instructions({ capitals: "sentence", stripFinalStop: false, template: "tidy" });
    expect(instructions({ capitals: "sentence", stripFinalStop: false, template: mine.id, styles: [] })).toBe(tidy);
    expect(instructions({ capitals: "sentence", stripFinalStop: false, template: "u-other", styles: [mine] })).toBe(tidy);
  });

  it("lists the spots that may be misheard words after the template, before the guard", () => {
    const hints = [{ heard: "clod code", correct: "Claude Code", start: 0, end: 9 }];
    const text = instructions({ capitals: "sentence", stripFinalStop: false, template: "exact" }, hints);
    expect(text).toContain('These words may have been misheard; fix them only where they clearly fit: heard "clod code" may be "Claude Code".');
    expect(text.endsWith(`may be "Claude Code". ${GUARD}`)).toBe(true);
    expect(instructions(undefined, [])).toBe(instructions());
  });
});
