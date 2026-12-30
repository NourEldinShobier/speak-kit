import { useEffect, useState } from "react";
import "../../../shared/i18n/packs/dictpages";
import { onDictationTab, takeDictationTab } from "../../dictation-tab";
import { useT } from "../../i18n";
import { Page } from "../../ui";
import { MainRows } from "./MainRows";
import { MoreOptions } from "./MoreOptions";
import { Problems } from "./Problems";
import { StatusCard } from "./StatusCard";
import { useDictation } from "./useDictation";
import "../../dictation.css";
import "./dictation-page.css";

/** Dictation: status with a try-it field, the few settings people change, and the rest under More options. */
export function DictationPage({ openHistory }: { openHistory: () => void }) {
  const s = useDictation();
  const { t } = useT();
  const [more, setMore] = useState(() => takeDictationTab() === "models");
  const [dev, setDev] = useState(more); // a jump to the speech models lands inside Developer
  useEffect(
    () =>
      onDictationTab((tab) => {
        if (tab !== "models") return;
        setMore(true);
        setDev(true);
      }),
    [],
  );
  return (
    <Page title={t("dp.title")} lead={t("dp.leadPage")}>
      {s && (
        <>
          <StatusCard s={s} />
          <Problems s={s} />
          <MainRows s={s} />
          <MoreOptions s={s} open={more} setOpen={setMore} dev={dev} setDev={setDev} openHistory={openHistory} />
        </>
      )}
    </Page>
  );
}
