/** What the running extension knows about itself. */
export const runningVersion = () => chrome.runtime.getManifest().version;

export const localValue = (key: string) => chrome.storage.local.get(key);
