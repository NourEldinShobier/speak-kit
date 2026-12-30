import { describe, expect, it } from "vite-plus/test";
import { engineListSchema, errorBodySchema, parseHealth, parseVoiceList } from "./schemas";
import {
  DEFAULT_VOICE_CHAT_PROVIDER,
  VOICE_CHAT_PROVIDERS,
  parseVoiceChatConnect,
  parseVoiceChatConnectError,
  parseVoiceChatConnected,
  parseVoiceChatError,
  parseVoiceChatSession,
  parseVoiceChatStatus,
} from "./voice-chat-app";
import * as v from "valibot";

const engine = { id: "kokoro", state: "downloading", progress: 0.4 };

describe("server response schemas", () => {
  it("accepts a health answer while the model downloads", () => {
    expect(parseHealth({ app: "speakkit", version: "1.0.0", apiVersion: 1, engine })?.engine).toEqual(engine);
  });

  it("parses a health answer of another API version so the client can report the mismatch", () => {
    expect(parseHealth({ app: "speakkit", version: "9.0.0", apiVersion: 2, engine })?.apiVersion).toBe(2);
  });

  it("rejects an unknown engine state and another app", () => {
    expect(parseHealth({ app: "speakkit", version: "1", apiVersion: 1, engine: { id: "kokoro", state: "asleep" } })).toBeUndefined();
    expect(parseHealth({ app: "other", version: "1", apiVersion: 1, engine })).toBeUndefined();
  });

  it("accepts the engine list", () => {
    const list = { active: "kokoro", engines: [{ id: "kokoro", name: "Kokoro", state: "downloading", progress: 0.4 }] };
    expect(v.parse(engineListSchema, list)).toEqual(list);
  });

  it("rejects an engine id that does not exist", () => {
    const list = { active: "kokoro", engines: [{ id: "gremlin", name: "Gremlin", state: "ready" }] };
    expect(v.safeParse(engineListSchema, list).success).toBe(false);
  });

  it("parses a voice list and an error body", () => {
    const voice = { id: "af_heart", name: "Heart", lang: "en-US", gender: "female", quality: "A" };
    expect(parseVoiceList({ voices: [voice], default: voice.id })?.voices[0]).toEqual(voice);
    const body = { error: { code: "invalid-request", message: "sentences: required" } };
    expect(v.parse(errorBodySchema, body)).toEqual(body);
  });
});

describe("voice chat schemas", () => {
  it("parses the status and the session of the app", () => {
    expect(parseVoiceChatStatus({ hasKey: true })).toEqual({ hasKey: true });
    expect(parseVoiceChatStatus({ hasKey: "yes" })).toBeUndefined();
    const ok = { clientSecret: "ek_1", expiresAt: 1_900_000_000, model: "gpt-realtime-2.1", voice: "marin" };
    expect(parseVoiceChatSession(ok)).toEqual(ok);
    expect(parseVoiceChatSession({ ...ok, model: "gpt-realtime" })).toBeUndefined();
    expect(parseVoiceChatSession({ ...ok, clientSecret: "" })).toBeUndefined();
    expect(parseVoiceChatSession({ ...ok, voice: "nope" })).toBeUndefined();
    expect(parseVoiceChatSession({ ...ok, model: "gpt-realtime-2.1-mini" })?.model).toBe("gpt-realtime-2.1-mini");
  });

  it("reads the chosen provider from the status, and refuses one it does not know", () => {
    expect(DEFAULT_VOICE_CHAT_PROVIDER).toBe(VOICE_CHAT_PROVIDERS[0]);
    for (const provider of VOICE_CHAT_PROVIDERS) expect(parseVoiceChatStatus({ hasKey: true, provider })).toEqual({ hasKey: true, provider });
    expect(parseVoiceChatStatus({ hasKey: true, provider: "someone-new" })).toBeUndefined();
  });

  it("parses a connect body strictly, with its size limits", () => {
    const ok = { provider: "gemini-live", sdp: "v=0", instructions: "Talk about the page.", search: false };
    expect(parseVoiceChatConnect(ok)).toEqual(ok);
    for (const bad of [{ provider: "openai-realtime" }, { sdp: "" }, { sdp: "x".repeat(65_537) }, { instructions: "" }, { instructions: "x".repeat(204_801) }, { search: "no" }, { model: "x" }])
      expect(parseVoiceChatConnect({ ...ok, ...bad })).toBeUndefined();
    expect(parseVoiceChatConnected({ provider: "openai-live", sdp: "v=0" })).toEqual({ provider: "openai-live", sdp: "v=0" });
    expect(parseVoiceChatConnected({ provider: "openai-live" })).toBeUndefined();
  });

  it("only the connect errors know provider-changed", () => {
    expect(parseVoiceChatConnectError({ code: "provider-changed" })).toBe("provider-changed");
    expect(parseVoiceChatConnectError({ code: "no-key" })).toBe("no-key");
    expect(parseVoiceChatError({ code: "provider-changed" })).toBeUndefined();
  });

  it("reads the code of an error body and rejects an unknown code", () => {
    expect(parseVoiceChatError({ code: "no-credit" })).toBe("no-credit");
    expect(parseVoiceChatError({ code: "no-key", error: { code: "no-key", message: "m" } })).toBe("no-key");
    expect(parseVoiceChatError({ code: "boom" })).toBeUndefined();
    expect(parseVoiceChatError({ error: { code: "no-key", message: "" } })).toBeUndefined();
  });
});
