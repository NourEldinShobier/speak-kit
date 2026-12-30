/** The version of the extension folder the app keeps on disk; /v1/health reports it so a running older extension can reload itself. */
let onDisk: string | undefined;
export const getOnDiskVersion = (): string | undefined => onDisk;
export const setOnDiskVersion = (v: string | null): void => void (onDisk = v ?? undefined);
