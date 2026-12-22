import type { StorageInfo } from "../../../shared/ipc";

/** How many shortcuts the page lists and how many have a key. */
export const countKeys = (values: readonly string[]) => ({ total: values.length, set: values.filter(Boolean).length });

export const storageTotal = (st: StorageInfo): number => st.modelsBytes + st.cacheBytes + st.logsBytes + st.otherBytes;

export const storageSizes = (st: StorageInfo, format: (bytes: number) => string) => ({
  voice: format(st.modelsBytes),
  ocr: format(st.cacheBytes),
  logs: format(st.logsBytes),
  other: format(st.otherBytes),
});
