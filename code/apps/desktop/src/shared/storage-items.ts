/** One thing on the "Free up space" list. The page only ever sends an `id` back; main decides what it stands for. */
export interface StorageItem {
  id: string;
  kind: "speech" | "writer" | "voice" | "exports" | "ocr";
  /** The model's name; absent for the other kinds, which the page names itself. */
  name?: string;
  bytes: number;
  /** "in-use" and "default" items are refused by main. */
  state: "free" | "in-use" | "default";
}
