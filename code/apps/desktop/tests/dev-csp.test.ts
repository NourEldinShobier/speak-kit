import { describe, expect, it } from "vite-plus/test";
import { allowInlineScripts } from "../dev-csp";

const meta = (policy: string) => `<head><meta\n  http-equiv="Content-Security-Policy"\n  content="${policy}"\n/></head>`;

describe("allowInlineScripts", () => {
  it("adds unsafe-inline to script-src and keeps the rest of the policy", () => {
    expect(allowInlineScripts(meta("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'"))).toBe(
      meta("default-src 'self'; script-src 'unsafe-inline' 'self' 'wasm-unsafe-eval'; style-src 'self'"),
    );
  });

  it("leaves a page without a policy alone", () => {
    expect(allowInlineScripts("<head><script src=\"./a.js\"></script></head>")).toBe("<head><script src=\"./a.js\"></script></head>");
  });
});
