import { Button, Icon } from "@speakkit/ui";
import { useEffect, useState } from "react";
import { useT } from "../../i18n";

const COPIED_MS = 3000;

/** In the start dialog every time: tell the others, with a message for the call's chat. */
export function TellOthers() {
  const { t } = useT();
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () =>
    void navigator.clipboard.writeText(t("meet.sample")).then(
      () => setCopied((n) => n + 1),
      () => {},
    );
  return (
    <section className="meet-tell">
      <Icon name="message" size={16} />
      <div>
        <strong>{t("meet.rec.tell")}</strong>
        <p>{t("meet.rec.tellSub")}</p>
      </div>
      <Button className="meet-wide" iconLeft={copied ? "check" : "copy"} onClick={copy}>
        {t(copied ? "meet.rec.copied" : "meet.copyMessage")}
      </Button>
      <span className="meet-sr" role="status">
        {copied ? t("meet.rec.copied") : ""}
      </span>
    </section>
  );
}
