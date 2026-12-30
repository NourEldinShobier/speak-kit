import { describe, expect, it } from "vite-plus/test";
import { devTitle, pageUrl, parseDevUrl } from "./dev-url";

describe("parseDevUrl", () => {
  it("accepts plain http on this machine with a port and returns the origin", () => {
    expect(parseDevUrl("http://localhost:5273")).toBe("http://localhost:5273");
    expect(parseDevUrl("http://127.0.0.1:5273/x")).toBe("http://127.0.0.1:5273");
  });

  it("rejects other hosts, schemes, a missing port, junk and nothing", () => {
    expect(parseDevUrl("http://example.com:5273")).toBeUndefined();
    expect(parseDevUrl("https://localhost:5273")).toBeUndefined();
    expect(parseDevUrl("http://localhost")).toBeUndefined();
    expect(parseDevUrl("not a url")).toBeUndefined();
    expect(parseDevUrl(undefined)).toBeUndefined();
  });
});

describe("pageUrl", () => {
  it("points at the dev server when one is set", () => {
    expect(pageUrl("hud.html", "http://localhost:5273", "/x/renderer")).toBe("http://localhost:5273/hud.html");
  });

  it("points at the built file otherwise", () => {
    expect(pageUrl("hud.html", undefined, "/x/renderer")).toMatch(/^file:\/\/\/.*x\/renderer\/hud\.html$/);
  });
});

describe("devTitle", () => {
  it("adds (Dev) once", () => {
    expect(devTitle("Speak Kit")).toBe("Speak Kit (Dev)");
    expect(devTitle("Speak Kit (Dev)")).toBe("Speak Kit (Dev)");
  });
});
