import { library } from "./api";

export async function withText(id: string, run: (text: string) => void | Promise<void>): Promise<void> {
  const doc = await library.get(id);
  if (doc) await run(doc.blocks.map((b) => b.text).join("\n\n"));
}

/** A .txt download; the system asks where to save it. */
export function saveTextFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "reading"}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
