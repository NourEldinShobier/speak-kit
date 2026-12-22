import * as v from "valibot";
import type { MeetingsMethod } from "./channels";

const id = v.pipe(v.string(), v.regex(/^[\w-]{1,64}$/));

export const MEETINGS_ARGS = {
  state: v.tuple([]),
  start: v.tuple([v.strictObject({ title: v.pipe(v.string(), v.minLength(1), v.maxLength(200)) })]),
  stop: v.tuple([]),
  listUnfinished: v.tuple([]),
  recover: v.tuple([id]),
  discard: v.tuple([id]),
  keepAudio: v.tuple([id, v.boolean()]),
} satisfies Record<MeetingsMethod, v.GenericSchema>;
