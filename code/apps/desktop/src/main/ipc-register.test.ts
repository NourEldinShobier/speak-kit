import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { AppError, toDesktopError } from "../shared/errors";
import { guardIpc, registerValidatedIpc } from "./ipc-register";

type Handle = (e: { sender: string }, ...args: unknown[]) => unknown;
const add = (a: unknown, b: unknown) => (a as number) + (b as number);
function setup(trusted: (sender: string) => boolean, handler: (a: unknown, b: unknown) => unknown = add, onError?: (m: "add", e: AppError) => void) {
  const handlers = new Map<string, Handle>();
  const ipcMain = { handle: (ch: string, fn: Handle) => handlers.set(ch, fn) } as never;
  registerValidatedIpc<"add">(ipcMain, {
    methods: ["add"],
    channel: (m) => `t:${m}`,
    args: { add: v.tuple([v.number(), v.number()]) },
    handler: () => handler,
    trusted: (e) => trusted((e as unknown as { sender: string }).sender),
    ...(onError ? { onError } : {}),
  });
  return (sender: string, ...args: unknown[]) => Promise.resolve(handlers.get("t:add")!({ sender }, ...args)).catch((e: unknown) => e);
}

describe("registerValidatedIpc", () => {
  it("resolves the handler result for a trusted sender, sync or async", async () => {
    expect(await setup((s) => s === "main")("main", 2, 3)).toBe(5);
    expect(
      await setup(
        () => true,
        async (a, b) => (a as number) * (b as number),
      )("main", 2, 3),
    ).toBe(6);
  });

  it("refuses an untrusted sender with a code, before looking at the arguments", async () => {
    const err = await setup((s) => s === "main")("page", "x");
    expect(err).toBeInstanceOf(AppError);
    expect(toDesktopError(err)).toEqual({ code: "ipc-untrusted" });
  });

  it("refuses wrong arguments with the valibot issue but never the values", async () => {
    const d = toDesktopError(await setup(() => true)("main", "secret", 3));
    expect(d.code).toBe("ipc-invalid-args");
    expect(JSON.stringify(d)).not.toContain("secret");
    expect((d as { args: { issue: string | null } }).args.issue).toEqual(expect.any(String));
  });

  it("keeps the code of a thrown AppError, sync or async", async () => {
    const sync = () => {
      throw new AppError({ code: "file-exists" });
    };
    const rej = async () => {
      throw new AppError({ code: "nothing-to-export" });
    };
    expect(toDesktopError(await setup(() => true, sync)("main", 1, 2))).toEqual({ code: "file-exists" });
    expect(toDesktopError(await setup(() => true, rej)("main", 1, 2))).toEqual({ code: "nothing-to-export" });
  });

  it("maps a plain throw to unexpected; onError sees the cause, the wire message does not", async () => {
    const seen: AppError[] = [];
    const cause = new Error("disk gone");
    const err = (await setup(
      () => true,
      () => {
        throw cause;
      },
      (_m, e) => seen.push(e),
    )("main", 1, 2)) as AppError;
    expect(toDesktopError(err)).toEqual({ code: "unexpected", args: { detail: "internal error" } });
    expect(JSON.stringify(toDesktopError(err))).not.toContain("disk gone");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.cause).toBe(cause);
    expect(err.message).not.toContain("stack");
  });

  it("reports untrusted and invalid failures to onError too", async () => {
    const seen: string[] = [];
    const onError = (_m: "add", e: AppError) => seen.push(e.code);
    await setup(() => false, add, onError)("x", 1, 2);
    await setup(() => true, add, onError)("main", 1, "private-value");
    expect(seen).toEqual(["ipc-untrusted", "ipc-invalid-args"]);
  });

  it("maps a thrown non-Error and survives a throwing onError", async () => {
    const err = await setup(
      () => true,
      () => {
        throw "boom";
      },
      () => {
        throw new Error("hook");
      },
    )("main", 1, 2);
    expect(toDesktopError(err)).toEqual({ code: "unexpected", args: { detail: "internal error" } });
  });
});

describe("guardIpc", () => {
  it("wraps a raw void handler the same way", async () => {
    const seen: string[] = [];
    const bad = await guardIpc(
      "raw",
      (_n, e) => seen.push(e.code),
      () => {
        throw new AppError({ code: "ipc-untrusted" });
      },
    ).catch((e: unknown) => e);
    expect(toDesktopError(bad)).toEqual({ code: "ipc-untrusted" });
    expect(seen).toEqual(["ipc-untrusted"]);
    expect(await guardIpc("raw", undefined, () => undefined)).toBeUndefined();
  });
});
