import { useLayoutEffect, useRef, useState } from "react";

import { generativeAiOffMessage, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";

import { translateDubbingCues, type DubbingTarget, type TranslatedLine } from "./motion-dubbing-translation";
import type { MultilingualDubbingPack } from "./motion-interactive-director";

export interface MotionDubbingTranslationProps {
  readonly isKo: boolean;
  readonly btnClass: string;
  readonly dubbingPack: MultilingualDubbingPack;
  readonly locale: DubbingTarget;
  readonly onTranslate: (locale: DubbingTarget, lines: readonly TranslatedLine[] | null) => void;
}

export function MotionDubbingTranslation({ isKo, btnClass, dubbingPack, locale, onTranslate }: MotionDubbingTranslationProps) {
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<{
    readonly source: MultilingualDubbingPack;
    readonly state: "busy" | "error" | "turnedOff";
  } | null>(null);
  const state = status?.source === dubbingPack ? status.state : null;
  const sheet = dubbingPack.sheets[locale];
  const translated = sheet.translationMode === "browser";
  const button = btnClass + " min-h-11 border border-line bg-panel text-fg [word-break:keep-all] disabled:opacity-50";
  useLayoutEffect(() => () => {
    const pending = active.current;
    active.current = null;
    pending?.abort();
  }, [dubbingPack, locale]);

  const translate = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setStatus({ source: dubbingPack, state: "busy" });
    try {
      const lines = await translateDubbingCues(dubbingPack.sheets.ko.cues, locale, controller.signal);
      if (controller.signal.aborted || active.current !== controller) return;
      setStatus(null);
      onTranslate(locale, lines);
    } catch (error) {
      if (!controller.signal.aborted && active.current === controller) {
        setStatus({ source: dubbingPack, state: isGenerativeAiOffError(error) ? "turnedOff" : "error" });
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  };
  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-line bg-card p-3 text-sm leading-6 text-fg">
      <p role="status">
        {state === "busy" ? pick("한국어 대사를 번역하고 있어요. 완료 전까지 기존 대본을 사용합니다.", "Translating Korean dialogue. The current script remains in use until all cues are ready.")
          : translated ? pick("기기 번역을 적용했어요. 회차를 수정하거나 화면을 닫기 전에 대사를 확인하고 필요한 파일을 내려받으세요.", "Device translation applied. Review and download it before editing the episode or leaving this screen.")
          : pick("기본 대본에는 한국어 원문과 예시 번역이 포함될 수 있어요.", "The default script may include Korean text and sample translations.")}
      </p>
      {state === "turnedOff" && <p role="alert">{generativeAiOffMessage()}</p>}
      {state === "error" && <p role="alert">{pick("번역을 적용하지 못해 기존 대본을 유지했어요. 브라우저의 기기 번역 지원과 언어팩을 확인하세요.", "Could not apply translation. Your script is unchanged. Check browser translation support and language packs.")}</p>}
      {!translated && <p className="text-xs text-fg-2">{pick(
        "버튼을 누르면 브라우저가 언어팩을 내려받을 수 있어요. 대사는 기기에서 번역하며 화자와 자막 시간을 유지합니다.",
        "Your browser may download a language pack when you start. Translation runs on your device and keeps speakers and cue timings.",
      )}</p>}
      <div className="flex flex-wrap gap-2">
        {translated ? <button type="button" className={button} onClick={() => onTranslate(locale, null)}>
          {pick("기본 대본으로 되돌리기", "Restore default script")}</button>
          : <button type="button" className={button} disabled={!sheet.cues.length || state === "busy"} onClick={() => void translate()}>
            {pick("기기에서 대사 번역", "Translate dialogue on device")}</button>}
        {state === "busy" && <button type="button" className={button} onClick={() => {
          active.current?.abort();
          active.current = null;
          setStatus(null);
        }}>{pick("번역 중지", "Stop translation")}</button>}
      </div>
    </div>
  );
}
