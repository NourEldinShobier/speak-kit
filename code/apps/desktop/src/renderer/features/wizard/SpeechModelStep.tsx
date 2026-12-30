import { Button } from "@speakkit/ui";
import "../../../shared/i18n/packs/dictpages";
import { useT } from "../../i18n";
import { Foot, Back, Frame } from "./Frame";
import { FolderProblem, ModelBanners, ModelCard, TryIt } from "./SpeechModelParts";
import { useSpeechModelStep } from "./speech-model-state";

/** Step 2: the speech model for the chosen language downloads here, and the shortcut is tried while it does. */
export function SpeechModelStep({ onBack, onNext }: { onBack(): void; onNext(): void }) {
  const { t } = useT();
  const m = useSpeechModelStep();
  return (
    <Frame
      at={1}
      title={t("setup.modelTitle")}
      sub={m.sub}
      foot={
        <Foot note={m.note} back={<Back onClick={onBack} />}>
          <Button variant="primary" size="lg" onClick={onNext}>
            {t("setup.continue")}
          </Button>
        </Foot>
      }
    >
      <ModelBanners phase={m.phase} card={m.card} sp={m.sp} run={m.run} err={m.err} savedNote={m.savedNote} />
      {m.phase === "folder" && <FolderProblem chooseFolder={m.chooseFolder} />}
      {m.phase !== "folder" && <ModelCard phase={m.phase} card={m.card} pct={m.pct} size={m.size} detail={m.detail} run={m.run} />}
      {m.phase !== "folder" && <TryIt d={m.d} card={m.card} stage={m.stage} sp={m.sp} setText={m.setText} />}
    </Frame>
  );
}
