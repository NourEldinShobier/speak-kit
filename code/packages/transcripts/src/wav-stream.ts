import { RATE, type PcmSource } from "./chunker";
import type { Fs } from "./fs";
import { WavError, wavInfo } from "./wav";

/**
 * A kept audio file read a piece at a time: a 16 kHz mono 16-bit WAVE file, or for a name ending in ".pcm" the same samples with no header (a meeting track).
 * Throws `WavError` when it is missing or is anything else.
 */
export async function openPcm(fs: Fs, file: string): Promise<PcmSource> {
  const size = await fs.size(file);
  const head = size === undefined ? undefined : await fs.readAt(file, 0, Math.min(size, 4096));
  if (size === undefined || !head) throw new WavError("no audio file");
  const i = file.endsWith(".pcm") ? { format: 1, channels: 1, bits: 16, rate: RATE, dataStart: 0, dataEnd: size } : wavInfo(head, size);
  if (i.format !== 1 || i.channels !== 1 || i.bits !== 16 || i.rate !== RATE) throw new WavError("not 16 kHz mono 16-bit");
  const length = Math.floor((i.dataEnd - i.dataStart) / 2);
  return {
    length,
    async read(from, to) {
      const n = Math.max(0, Math.min(to, length) - from);
      const bytes = await fs.readAt(file, i.dataStart + from * 2, n * 2);
      if (!bytes || bytes.length < n * 2) throw new WavError("the audio file ended early");
      return new Int16Array(bytes.slice().buffer, 0, n);
    },
  };
}
