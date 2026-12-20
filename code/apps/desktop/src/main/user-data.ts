import path from "node:path";

/** Where this run keeps its data: SPEAKKIT_USER_DATA when set (tests, portable), else a folder per build, so an unpackaged (dev) run never touches the installed app's data. */
export function userDataDir(o: { env: NodeJS.ProcessEnv; packaged: boolean; appData: string }): string {
  return o.env.SPEAKKIT_USER_DATA ?? path.join(o.appData, "@speakkit", o.packaged ? "desktop" : "desktop-dev");
}
