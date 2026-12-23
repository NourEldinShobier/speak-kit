import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { appState } from "../../app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { VoiceChatCard, VoiceChatKeyRows } from "./VoiceChatCard";
import { cardReducer, initCard, type CardAction, type CardState } from "./voice-chat-model";

const run = (actions: CardAction[], from: CardState = initCard()) => actions.reduce(cardReducer, from);
const rows = (st: CardState) => renderToStaticMarkup(<VoiceChatKeyRows st={st} dispatch={() => {}} />);
const NO_KEY = { hasKey: false, canEncrypt: true };
const SAVED = { hasKey: true, canEncrypt: true };
const KEY = "sk-proj-Card_Key-0123456789abcdef";

describe("card state", () => {
  it("starts without a notice", () => {
    expect(run([{ type: "loaded", status: NO_KEY }])).toMatchObject({ company: "openai", status: NO_KEY, notice: null, badKey: false });
  });

  it("a Google key that was tested and saved can be used at once", () => {
    const st = run(
      [
        { type: "draft", text: "x" },
        { type: "busy", what: "save" },
        { type: "saved", result: { ok: true } },
      ],
      initCard("google"),
    );
    expect(st).toMatchObject({ draft: "", status: SAVED, notice: { tone: "ok", text: "The key works and is saved. You can start talking in your browser." } });
  });

  it("a wrong Google key stays typed, marks the field and names Google", () => {
    const st = run(
      [
        { type: "loaded", status: NO_KEY },
        { type: "draft", text: "typed" },
        { type: "busy", what: "save" },
        { type: "saved", result: { ok: false, code: "key-rejected" } },
      ],
      initCard("google"),
    );
    expect(st).toMatchObject({ draft: "typed", status: NO_KEY, badKey: true });
    expect(st.notice?.text).toBe("Google did not accept this key. Check that you copied all of it. A new key can take a minute to start working.");
    expect(run([{ type: "draft", text: "typed2" }], st)).toMatchObject({ badKey: false, notice: null });
  });

  it("saving clears the typed key and shows it as saved", () => {
    const st = run([{ type: "loaded", status: NO_KEY }, { type: "draft", text: KEY }, { type: "reveal" }, { type: "busy", what: "save" }, { type: "saved", result: { ok: true } }]);
    expect(st).toMatchObject({ status: SAVED, draft: "", reveal: false, busy: null, notice: { tone: "ok", text: "Key saved" } });
    expect(JSON.stringify(st)).not.toContain(KEY);
  });

  it("walks through testing, then accepted", () => {
    const testing = run([
      { type: "loaded", status: SAVED },
      { type: "busy", what: "test" },
    ]);
    expect(testing).toMatchObject({ busy: "test", notice: { tone: "info" } });
    expect(run([{ type: "tested", result: { ok: true } }], testing)).toMatchObject({ busy: null, notice: { tone: "ok", text: "The key works and is saved. You can start talking in your browser." } });
  });

  it.each([
    ["key-rejected", "OpenAI did not accept this key. Check that you copied all of it."],
    ["no-credit", "Your OpenAI account has no credit"],
    ["rate-limited", "OpenAI is limiting requests right now. Try again in a minute."],
    ["offline", "Speak Kit could not reach OpenAI. Check your internet connection."],
  ] as const)("a test that fails with %s says %s", (code, text) => {
    expect(
      run([
        { type: "busy", what: "test" },
        { type: "tested", result: { ok: false, code } },
      ]).notice,
    ).toEqual({ tone: "error", text });
  });

  it("a computer that cannot encrypt is remembered, and the key stays unsaved", () => {
    const st = run([
      { type: "loaded", status: NO_KEY },
      { type: "draft", text: KEY },
      { type: "busy", what: "save" },
      { type: "saved", result: { ok: false, code: "encryption-unavailable" } },
    ]);
    expect(st.status).toEqual({ hasKey: false, canEncrypt: false });
    expect(st.notice?.text).toBe("This computer cannot encrypt secrets, so Speak Kit cannot store a key here.");
  });

  it("removing the key returns to no key and drops anything typed", () => {
    expect(
      run([
        { type: "draft", text: "sk-x" },
        { type: "busy", what: "remove" },
        { type: "removed", status: NO_KEY },
      ]),
    ).toMatchObject({ status: NO_KEY, draft: "", notice: { text: "Key removed" } });
  });

  it("the show button goes away with the typed text", () => {
    expect(run([{ type: "draft", text: "sk-x" }, { type: "reveal" }, { type: "draft", text: "" }]).reveal).toBe(false);
  });
});

describe("one operation at a time", () => {
  it("a result that does not belong to the operation in flight is ignored", () => {
    const testing = run([
      { type: "loaded", status: SAVED },
      { type: "busy", what: "test" },
    ]);
    expect(run([{ type: "saved", result: { ok: true } }], testing)).toBe(testing);
    expect(run([{ type: "removed", status: NO_KEY }], testing)).toBe(testing);
    const idle = run([{ type: "tested", result: { ok: true } }], testing);
    expect(run([{ type: "tested", result: { ok: false, code: "key-rejected" } }], idle)).toBe(idle); // a late second answer
  });

  it("while busy the field and every button are disabled", () => {
    const html = rows(
      run([
        { type: "loaded", status: SAVED },
        { type: "draft", text: KEY },
        { type: "busy", what: "save" },
      ]),
    );
    expect(html).toMatch(/<input[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Save key/);
  });
});

describe("card markup", () => {
  it("Google: its own link, help and the free plan line, and Checking while the key is tested", () => {
    const html = rows(
      run(
        [
          { type: "loaded", status: NO_KEY },
          { type: "draft", text: "typed" },
          { type: "busy", what: "save" },
        ],
        initCard("google"),
      ),
    );
    for (const text of ["Google key", "Get a Google key", "sent only to Google.", "On Google&#x27;s free plan", "Checking..."]) expect(html).toContain(text);
    expect(html).not.toContain("OpenAI");
  });

  it("no key: a password field, a disabled Save key and the helper text; Test key and Remove key are not there", () => {
    const html = rows(run([{ type: "loaded", status: NO_KEY }]));
    expect(html).toContain('type="password"');
    expect(html).toContain("One key for all three OpenAI models. Kept encrypted on this computer and sent only to OpenAI.");
    expect(html).toContain('<label for="voice-chat-key">OpenAI key</label>');
    expect(html).toContain('placeholder="Paste your OpenAI key"');
    expect(html).not.toContain("Show key");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Save key/);
    expect(html).not.toContain("Test key");
    expect(html).not.toContain("Remove key");
  });

  it("saved: the field is empty with the placeholder Key saved and the actions are on", () => {
    const html = rows(run([{ type: "loaded", status: SAVED }]));
    expect(html).toContain('placeholder="Key saved"');
    expect(html).toContain('value=""');
    expect(html).toContain("Test key");
    expect(html).toContain("Remove key");
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Test key/);
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Remove key/);
  });

  it("typing: the show button appears and flips the field to text", () => {
    const typing = run([
      { type: "loaded", status: NO_KEY },
      { type: "draft", text: KEY },
    ]);
    expect(rows(typing)).toContain('aria-label="Show key"');
    const shown = rows(run([{ type: "reveal" }], typing));
    expect(shown).toContain('aria-label="Hide key"');
    expect(shown).toContain('type="text"');
  });

  it("testing: the Test key button is busy and the status line says what happens", () => {
    const html = rows(
      run([
        { type: "loaded", status: SAVED },
        { type: "busy", what: "test" },
      ]),
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Checking the key with OpenAI");
    expect(html).toContain('role="status"');
  });

  it("rejected and no credit are shown as the status line", () => {
    expect(
      rows(
        run([
          { type: "loaded", status: SAVED },
          { type: "busy", what: "test" },
          { type: "tested", result: { ok: false, code: "key-rejected" } },
        ]),
      ),
    ).toContain("OpenAI did not accept this key");
    expect(
      rows(
        run([
          { type: "loaded", status: SAVED },
          { type: "busy", what: "test" },
          { type: "tested", result: { ok: false, code: "no-credit" } },
        ]),
      ),
    ).toContain("Your OpenAI account has no credit");
  });

  it("encryption unavailable: the field and Save are off and the reason is shown", () => {
    const html = rows(run([{ type: "loaded", status: { hasKey: false, canEncrypt: false } }]));
    expect(html).toContain("This computer cannot encrypt secrets");
    expect(html).not.toContain("Kept encrypted on this computer");
    expect(html).toMatch(/<input[^>]*disabled/);
  });

  it("the whole tab offers the four models in one group, with today's model chosen, the OpenAI key and the voice", () => {
    const html = renderToStaticMarkup(<VoiceChatCard s={appState()} />);
    expect(html).not.toMatch(/>Voice chat</);
    for (const name of ["GPT Realtime 2.1", "GPT Realtime 2.1 mini", "GPT-Live 1.2", "Gemini Live 1"]) expect(html).toContain(`<b>${name}</b>`);
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(4);
    expect(new Set(radios.map((r) => /name="([^"]*)"/.exec(r)?.[1])).size).toBe(1);
    expect(radios.filter((r) => r.includes("checked"))).toEqual([expect.stringContaining('value="openai-realtime"')]);
    expect(html).toContain(">OpenAI key<");
    expect(html).toContain("Marin");
  });

  it("with Gemini chosen: the Google key card and no voice to choose", () => {
    const s = appState();
    const html = renderToStaticMarkup(<VoiceChatCard s={{ ...s, config: { ...s.config, voiceChatProvider: "gemini-live" } }} />);
    expect(html).toContain(">Google key<");
    expect(html).not.toContain(">OpenAI key<");
    expect(html).toContain("Google picks the voice. There is nothing to choose.");
    expect(html).not.toContain("Marin");
  });
});
