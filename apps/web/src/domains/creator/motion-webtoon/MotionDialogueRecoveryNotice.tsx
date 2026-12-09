import { useEffect, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { MotionDialogueWaveResult } from "./motion-dialogue-device-store";

/** 이전 입력의 음성을 현재 mux에 섞지 않고 별도 복구 동작으로 제공한다. */
export function MotionDialogueRecoveryNotice({ result, saving, onRetry, onDismiss }: {
  readonly result: MotionDialogueWaveResult; readonly saving: boolean;
  readonly onRetry: () => Promise<void>; readonly onDismiss: () => void;
}) {
  const t = useBilingual("motion-webtoon.dialogue-recovery");
  const [url, setUrl] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(result.blob); setUrl(next); setDownloaded(false);
    return () => URL.revokeObjectURL(next);
  }, [result.blob]);
  return <section data-testid="mw-dialogue-recovery" className="space-y-2 rounded-lg border border-line p-3" aria-label={t("이전 대사 음성 복구", "Previous dialogue recovery")}>
    <p role="alert" className="text-sm font-semibold">{t("이전 입력에서 완성한 WAV 1건의 기기 저장이 확인되지 않았어요. 새 음성을 만들기 전에 보관해 주세요.", "Device storage has not been confirmed for one completed WAV from earlier input. Preserve it before generating another voice.")}</p>
    <p className="text-xs text-fg-2">{t("이 복구본은 현재 탭에만 남아 있어요. 탭을 닫거나 새로고침하면 잃을 수 있어요. 현재 대사 내보내기에 자동으로 넣지 않아요.", "This recovery copy exists only in the current tab and can be lost on close or reload. It is not automatically mixed into the current dialogue export.")}</p>
    <div className="flex flex-wrap gap-2">
      {url ? <a className="mw-btn inline-flex min-h-11! items-center" href={url} download="toonstudio-dialogue-recovery.wav" onClick={() => setDownloaded(true)}>{t("이전 음성 WAV 다운로드", "Download previous voice WAV")}</a> : null}
      <button type="button" className="mw-btn min-h-11!" disabled={saving} onClick={() => { void onRetry(); }}>{saving ? t("기기 저장 중…", "Saving to device…") : t("이전 음성 저장 재시도", "Retry saving previous voice")}</button>
      <button type="button" className="mw-btn min-h-11!" disabled={!downloaded || saving} onClick={onDismiss}>{t("파일 보관 확인 · 복구본 해제", "Confirm file saved · release recovery")}</button>
    </div>
  </section>;
}
