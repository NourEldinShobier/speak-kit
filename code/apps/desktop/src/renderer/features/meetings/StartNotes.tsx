import { Banner, Button, Icon } from "@speakkit/ui";
import type { MeetingPreview } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import { meetings } from "./api";

function MicNote({ mic }: { mic: MeetingPreview["mic"] }) {
  const { t } = useT();
  return (
    <Banner
      tone="warning"
      action={
        <Button iconLeft="external-link" size="sm" onClick={() => void meetings().openSettings("microphone")}>
          {t("meet.openMic")}
        </Button>
      }
    >
      {t(mic === "denied" ? "meet.micBlocked" : "meet.micMissing")}
    </Banner>
  );
}

/** The one problem or note under the meters, worst first. */
export function StartNotes({ preview, modelMissing, onDownloadModel }: { preview: MeetingPreview | null; modelMissing: boolean; onDownloadModel(): void }) {
  const { t } = useT();
  if (preview?.lowSpace)
    return (
      <Banner
        tone="error"
        action={
          <Button iconLeft="external-link" size="sm" onClick={() => void meetings().openSettings("storage")}>
            {t("meet.openStorage")}
          </Button>
        }
      >
        {t("meet.noSpace")}
      </Banner>
    );
  if (preview && preview.mic !== "ok") return <MicNote mic={preview.mic} />;
  if (preview && !preview.system) return <Banner tone="warning">{t("meet.onlyYou")}</Banner>;
  if (modelMissing)
    return (
      <Banner
        tone="info"
        icon="download"
        action={
          <Button size="sm" onClick={onDownloadModel}>
            {t("meet.getModel")}
          </Button>
        }
      >
        {t("meet.needModel")}
      </Banner>
    );
  if (preview && preview.levels.others === 0)
    return (
      <p className="meet-note">
        <Icon name="info-circle" size={16} />
        {t("meet.quiet")}
      </p>
    );
  return null;
}
