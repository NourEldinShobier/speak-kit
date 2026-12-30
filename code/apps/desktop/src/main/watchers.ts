import type { ActivityEntry } from "./context";
import { powerMonitor } from "electron";
import type { AppState } from "../shared/ipc";
import { applyMemory } from "../shared/memory";
import { watchPairing } from "./pairing";
import type { ServerRuntime } from "./server-lifecycle";

/** On battery the model unloads sooner: the server is told whenever the power source changes. */
export function watchPower(d: { state: AppState; runtime: ServerRuntime; publish(): void }): void {
  d.state.onBattery = powerMonitor.isOnBatteryPower();
  const onPower = (battery: boolean) => {
    d.state.onBattery = battery;
    applyMemory(d.runtime.server, battery);
    d.publish();
  };
  powerMonitor.on("on-battery", () => onPower(true));
  powerMonitor.on("on-ac", () => onPower(false));
}

/** Notes the first call of a browser extension in the bell. */
export function watchPairingActivity(d: { state: AppState; addActivity(entry: ActivityEntry): void; publish(): void }): void {
  watchPairing(d.state.pairing, {
    token: () => d.state.token,
    port: () => d.state.port,
    onChange: () => {
      if (d.state.pairing.firstSeenMs === d.state.pairing.lastSeenMs) d.addActivity({ kind: "pair", title: "Browser paired", body: "An extension made its first call." });
      d.publish();
    },
  });
}
