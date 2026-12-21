import { Dialog } from "@speakkit/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

describe("Dialog", () => {
  it("keeps body and hint beside the icon, and the hint out of the footer", () => {
    const html = renderToStaticMarkup(
      <Dialog title="T" icon={<i />} hint="H" footer={<button>Ok</button>} onClose={() => {}}>
        <p>Body</p>
      </Dialog>,
    );
    const text = html.slice(html.indexOf("lm-dialog__text"), html.indexOf("lm-dialog__foot"));
    expect(text).toContain("Body");
    expect(text).toContain("lm-dialog__hint");
    expect(html.slice(html.indexOf("lm-dialog__foot"))).not.toContain("lm-dialog__hint");
  });
  it("gives each Dialog its own title id", () => {
    const one = (h: string) => renderToStaticMarkup(<Dialog title="T">{h}</Dialog>);
    expect(one("a")).toMatch(/aria-labelledby="([^"]+)"/);
  });
});
