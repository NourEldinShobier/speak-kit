import type { BrowserWindow } from "electron";
import type { Rewriter } from "@speakkit/dictation";
import type { FilePickers } from "./history-api";
import type { RewriteProviderId } from "../../shared/dictation/settings";
import type { RewriteFailureReason } from "./openai-rewriter";
import type { DictationOs } from "./os";
import type { RewriteProviders } from "./rewrite-providers";
import type { Stt } from "./stt";

export interface DictationServiceOptions {
  dataDir: string;
  modelsDir: string;
  /** Directory of the bundled main-process files; the renderer pages sit in ../renderer. */
  distDir: string;
  /** The speech worker file (dist/worker/stt-worker.js when built, the source file in development). */
  sttWorker: URL;
  /** The writer worker file (dist/worker/writer-worker.js when built, the source file in development). */
  writerWorker: URL;
  parent(): BrowserWindow | null;
  /** The test hook is on: a scripted speech engine replaces the real one and the microphone can be refused. */
  /** True while a meeting records: muting other sound would silence the call. */
  duckingBlocked?(): boolean;
  test: boolean;
  /** The online writers of the rewrite pass and their keys. */
  providers?: RewriteProviders;
  /** An online writer did not tidy a dictation. */
  /** Online speech to text failed and this computer did the work. */
  onSpeechFailure?(provider: RewriteProviderId, reason: RewriteFailureReason): void;
  onRewriteFailure?(provider: RewriteProviderId, reason: RewriteFailureReason, again: () => Promise<string | undefined>): void;
  /** The feature that holds the microphone now (voice chat), or undefined. Dictation waits for it. */
  micOwner?: () => string | undefined;
  /** Host name of the page the browser extension reported lately; modes by website use it when a browser is in front. */
  pageSite?: () => string | undefined;
  /** Tests only. */
  os?: DictationOs;
  stt?: Stt;
  rewriter?: Rewriter;
  trash?(file: string): Promise<boolean>;
  /** Tests only: the file pickers, in place of the system dialogs. */
  files?: FilePickers;
}
