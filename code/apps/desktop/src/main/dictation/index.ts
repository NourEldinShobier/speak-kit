// The dictation feature's public face: code outside this folder imports only from here (scripts/check-deps.mjs enforces it).
export * from "./os";
export { DictationService, type DictationServiceOptions } from "./service";
export { coreSettings, isRecording, sttWorkerUrl, writerWorkerUrl } from "./service-support";
export { registerDictationIpc } from "./ipc";
export { setHudReduceMotion } from "./hud-window";
export { dictationTestHook } from "./test-hook";
export { friendlyAppName } from "./app-name";
export { ModelManager, settle } from "./models";
export type { Stt, SttStatus } from "./stt";
export type { LocalWriterPort } from "./local-rewriter";
export { createRewriteProviders, PROVIDERS, type RewriteProviders } from "./rewrite-providers";
export type { RewriteFailureReason } from "./openai-rewriter";
export { loadMacNative, type AccessState } from "./macos/native";
export { flushBeforeQuit } from "./quit-flush";
