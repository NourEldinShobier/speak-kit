import { access, chmod, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/** The part of Electron's safeStorage the store uses. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
  /** Linux only: "basic_text" means the key is not protected by the desktop's keyring. */
  getSelectedStorageBackend?(): string;
}

/**
 * One API key, encrypted by the operating system (DPAPI, Keychain, libsecret) and kept as one blob in the data folder.
 * Plain text never touches the disk: when the OS cannot encrypt, saving is refused. The key is decrypted per use and not kept.
 */
export class KeyStore {
  #file: string;
  #safe: SafeStorageLike;
  constructor(file: string, safe: SafeStorageLike) {
    this.#file = file;
    this.#safe = safe;
  }

  canEncrypt(): boolean {
    return this.#safe.isEncryptionAvailable() && this.#safe.getSelectedStorageBackend?.() !== "basic_text";
  }

  async has(): Promise<boolean> {
    return stat(this.#file).then(
      (s) => s.isFile(),
      () => false,
    );
  }

  /** Encrypts and writes the key (owner-only file where the OS supports modes). Returns false, writing nothing, when encryption is unavailable. */
  async save(key: string): Promise<boolean> {
    if (!this.canEncrypt()) return false;
    const tmp = `${this.#file}.tmp`;
    try {
      await writeFile(tmp, this.#safe.encryptString(key), { mode: 0o600 });
      await chmod(tmp, 0o600);
      await rename(tmp, this.#file);
    } catch (e) {
      await rm(tmp, { force: true }); // an encrypted key must not stay behind half-saved
      throw e;
    }
    return true;
  }

  /** The decrypted key, or null when none is saved or it cannot be decrypted (another user or computer). Do not store the result. */
  async read(): Promise<string | null> {
    if (!this.canEncrypt()) return null;
    try {
      return this.#safe.decryptString(await readFile(this.#file));
    } catch {
      return null;
    }
  }

  async remove(): Promise<void> {
    await rm(this.#file, { force: true });
    await rm(`${this.#file}.tmp`, { force: true });
  }
}

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

/**
 * The OpenAI key's file. It was saved as voice-chat-key.bin before there was a second service: the file is renamed (the encrypted bytes are not
 * read), and voice chat and transcript notes use it under its new name. If the rename fails the old file stays in use.
 */
export async function openAiKeyFile(dataDir: string): Promise<string> {
  const old = path.join(dataDir, "voice-chat-key.bin");
  const openai = path.join(dataDir, "openai-key.bin");
  if (!(await exists(old)) || (await exists(openai))) return openai;
  return rename(old, openai).then(
    () => openai,
    () => old,
  );
}

/** The key files, one for each online service; `openai` comes from openAiKeyFile. */
export function keyStores(dataDir: string, safe: SafeStorageLike, openai = path.join(dataDir, "openai-key.bin")): { openai: KeyStore; groq: KeyStore; google: KeyStore } {
  const store = (file: string) => new KeyStore(path.join(dataDir, file), safe);
  return { openai: new KeyStore(openai, safe), groq: store("groq-key.bin"), google: store("google-key.bin") };
}
