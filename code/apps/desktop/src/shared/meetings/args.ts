import * as v from "valibot";
import type { MeetingsMethod } from "./channels";
import { MAX_TYPED_NOTES } from "./contract";

const id = v.pipe(v.string(), v.regex(/^[\w-]{1,64}$/));

export const MEETINGS_ARGS = {
  state: v.tuple([]),
  start: v.tuple([v.strictObject({ title: v.pipe(v.string(), v.minLength(1), v.maxLength(200)), only: v.exactOptional(v.picklist(["you", "others"])) })]),
  stop: v.tuple([]),
  listUnfinished: v.tuple([]),
  recover: v.tuple([id]),
  discard: v.tuple([id]),
  keepAudio: v.tuple([id, v.boolean()]),
  preview: v.tuple([v.boolean()]),
  openSettings: v.tuple([v.picklist(["microphone", "storage"])]),
  saveTranscript: v.tuple([id, v.picklist(["txt", "md"]), v.strictObject({ you: v.pipe(v.string(), v.minLength(1), v.maxLength(40)), others: v.pipe(v.string(), v.minLength(1), v.maxLength(40)) })]),
  saveAudio: v.tuple([id]),
  showSaved: v.tuple([]),
  flushed: v.tuple([]),
  stopAndDelete: v.tuple([]),
  editLine: v.tuple([id, v.pipe(v.number(), v.integer(), v.minValue(0)), v.pipe(v.string(), v.maxLength(5000))]),
  audioChunk: v.tuple([id, v.pipe(v.number(), v.minValue(0))]),
  list: v.tuple([]),
  search: v.tuple([v.pipe(v.string(), v.maxLength(200))]),
  typedNotes: v.tuple([id]),
  saveTypedNotes: v.tuple([id, v.pipe(v.string(), v.maxLength(MAX_TYPED_NOTES))]),
  rename: v.tuple([id, v.pipe(v.string(), v.maxLength(200))]),
  setOthersName: v.tuple([id, v.pipe(v.string(), v.maxLength(200))]),
} satisfies Record<MeetingsMethod, v.GenericSchema>;
