import type { StorageInfo } from "../../../shared/ipc";
import type { StorageItem } from "../../../shared/storage-items";

/** How many shortcuts the page lists and how many have a key. */
export const countKeys = (values: readonly string[]) => ({ total: values.length, set: values.filter(Boolean).length });

export const storageTotal = (st: StorageInfo): number => st.modelsBytes + st.cacheBytes + st.logsBytes + st.otherBytes;

/** "Speech, voices, other": the model sizes come from the list of items, the rest is what remains of the total. */
export function storageParts(st: StorageInfo, items: readonly StorageItem[], format: (bytes: number) => string) {
  const sum = (kinds: StorageItem["kind"][]) => items.filter((i) => kinds.includes(i.kind)).reduce((n, i) => n + i.bytes, 0);
  const speech = sum(["speech", "writer"]);
  const voices = sum(["voice"]);
  return { speech: format(speech), voices: format(voices), other: format(Math.max(0, storageTotal(st) - speech - voices)) };
}
