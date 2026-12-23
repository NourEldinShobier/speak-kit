import { useId } from "react";
import { useDictation } from "../dictation-bridge";
import { Radio } from "@speakkit/ui";
import { VOICE_CHAT_COMPANIES, VOICE_CHAT_PROVIDERS, VOICE_CHAT_PROVIDER_INFO, type VoiceChatCompany, type VoiceChatProvider } from "@speakkit/protocol";
import "../../../shared/i18n/packs/voices";
import { useT } from "../../i18n";

/** US cents for a 10 minute talk about a 2,000 word article with the provider's caching working: estimates from the companies' list prices of December 2026. */
const CENTS: Record<VoiceChatProvider, number> = { "openai-realtime": 68, "openai-realtime-mini": 21, "openai-live": 50, "gemini-live": 13 };
/** The companies say so; for the two Realtime models no statement or test was found. */
const ARABIC: Record<VoiceChatProvider, boolean> = { "openai-realtime": false, "openai-realtime-mini": false, "openai-live": true, "gemini-live": true };

interface Props {
  value: VoiceChatProvider;
  /** Whether a key is saved; undefined until main answered. */
  hasKey: Record<VoiceChatCompany, boolean | undefined>;
  onPick(provider: VoiceChatProvider): void;
}

/** Which model answers, grouped by the company that gets the voice and the page text. One radio group: the arrow keys cross both companies. */
export function ModelCard({ value, hasKey, onPick }: Props) {
  const { t, locale } = useT();
  const name = useId();
  const spoken = useDictation()?.settings.language;
  // Arabic support matters only to someone who uses Arabic.
  const arabic = locale === "ar" || !!spoken?.startsWith("ar");
  return (
    <div className="sk-vc__tray">
      <section className="sk-vc__card sk-vc__models" role="radiogroup" aria-label={t("vc.models")}>
        {VOICE_CHAT_COMPANIES.map((company) => {
          const models = VOICE_CHAT_PROVIDERS.filter((p) => VOICE_CHAT_PROVIDER_INFO[p].company === company);
          const saved = hasKey[company];
          return (
            <div key={company} role="group" className="sk-vc__company" aria-labelledby={`${name}-${company}`}>
              <div className="sk-vc__caption">
                <span id={`${name}-${company}`}>{VOICE_CHAT_PROVIDER_INFO[models[0]!].companyName}</span>
                {saved === undefined ? null : <small data-saved={saved}>{t(saved ? "vc.keySaved" : "vc.noKeyYet")}</small>}
              </div>
              {models.map((p) => (
                <Radio
                  key={p}
                  className="sk-vc__option"
                  name={name}
                  value={p}
                  checked={p === value}
                  onChange={() => onPick(p)}
                  label={
                    <>
                      <span className="sk-vc__about">
                        <b>{VOICE_CHAT_PROVIDER_INFO[p].name}</b>
                        <small>{t(`vc.m.${p}`)}</small>
                      </span>
                      <span className="sk-vc__price">
                        <span>{t("vc.price", { cents: CENTS[p] })}</span>
                        {arabic && <small>{t(ARABIC[p] ? "vc.arabicYes" : "vc.arabicUnknown")}</small>}
                      </span>
                    </>
                  }
                />
              ))}
            </div>
          );
        })}
      </section>
      <p className="sk-vc__foot">
        <span className="sk-vc__foot-long">{t("vc.estimates")}</span>
        <span className="sk-vc__foot-short">{t("vc.estimatesShort")}</span>
      </p>
    </div>
  );
}
