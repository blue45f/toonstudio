import { useMemo, useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { getPromoCloudVoiceOriginal, type PromoCloudVoiceOriginal } from "./promo-cloud-voice-cache";
import { promoCloudVoiceOriginalDownload } from "./promo-cloud-voice-download";
import { buildPromoCloudVoiceRequest, type PromoCloudVoiceGenerationRequest } from "./promo-cloud-voice-request";
import { downloadPromoBlob } from "./promo-media";
import type { PromoProject } from "./promo-model";

export interface PromoCloudVoiceRecoveryControls {
  readonly originals: readonly PromoCloudVoiceOriginal[];
  readonly onApply: (request: PromoCloudVoiceGenerationRequest) => void;
  readonly onClear: () => void;
}

export function PromoCloudVoiceRecovery({
  project, geminiVoice, disabled, originals, onApply, onClear,
}: PromoCloudVoiceRecoveryControls & {
  readonly project: PromoProject;
  readonly geminiVoice: string;
  readonly disabled: boolean;
}) {
  const bt = useBilingual("PromoCloudVoiceRecovery");
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState("");
  const cache = useMemo(() => new Map(originals.map((original) => [original.inputIdentity, original])), [originals]);
  if (originals.length === 0) return null;

  const download = (original: PromoCloudVoiceOriginal, index: number) => {
    try {
      const file = promoCloudVoiceOriginalDownload(original);
      downloadPromoBlob(file.blob, `toonstudio-${original.provider}-original-${index + 1}.${file.extension}`);
      setNotice(file.audio
        ? bt("받은 음성 원본을 그대로 내려받았어요.", "Downloaded the original audio bytes unchanged.")
        : bt("오디오 형식을 해석할 수 없어 원본 응답을 JSON으로 내려받았어요. 재생 가능한 음성 파일은 아니에요.", "The audio encoding could not be read, so the original response was downloaded as JSON. This is not a playable audio file."));
    } catch {
      setNotice(bt("원본을 내려받지 못했어요. 브라우저 다운로드 권한을 확인하고 다시 시도해 주세요.", "Could not download the original. Check your browser's download permissions and try again."));
    }
  };

  return (
    <section data-testid="promo-cloud-voice-recovery" aria-labelledby="promo-cloud-voice-recovery-title" className="min-w-0 space-y-3 [word-break:keep-all]">
      <h4 id="promo-cloud-voice-recovery-title">{bt("보관한 클라우드 음성 원본", "Retained cloud voice originals")}</h4>
      <p className="promo-muted">
        {bt("원본은 현재 탭 메모리에만 보관돼요. 새로고침하거나 탭을 닫기 전에 원본을 저장해 주세요. 프로젝트 JSON에는 적용한 혼합 음성만 포함돼요.", "Originals are retained only in this tab's memory. Download them before refreshing or closing the tab. Project JSON includes only the applied mixed audio.")}
      </p>
      <p className="promo-muted">
        {bt("대사 시간을 조정한 뒤 보관한 음성을 적용하면 추가 AI 요청이 발생하지 않아요. 대사·발음·연출·음색이 달라진 원본은 적용하지 않아요.", "Adjust the dialogue timing, then apply the retained audio without additional AI requests. Originals with different text, pronunciation, style, or voice are not applied.")}
      </p>
      {(["gemini", "deepgram"] as const).map((provider) => {
        const request = buildPromoCloudVoiceRequest(project, provider, geminiVoice);
        const matches = request.clips.map((clip) => ({ clip, original: getPromoCloudVoiceOriginal(cache, provider, clip) }));
        const matchedCount = matches.filter(({ original }) => original !== undefined).length;
        if (matchedCount === 0 && !originals.some((original) => original.provider === provider)) return null;
        const canApply = !disabled && matches.length > 0 && matchedCount === matches.length;
        const label = provider === "gemini" ? "Gemini" : "Deepgram";
        return (
          <div key={provider} className="min-w-0 space-y-2">
            <p>{formatI18nTemplate(bt("{provider} · 현재 대사 {total}개 중 원본 {matched}개 일치", "{provider} · {matched} of {total} current lines match retained originals"), { provider: label, total: matches.length, matched: matchedCount })}</p>
            <ul className="space-y-2">
              {matches.map(({ clip, original }, index) => {
                if (!original) return null;
                const available = Math.max(0, Math.min(clip.durationSec, request.durationSec - clip.startSec));
                const overrun = original.durationSec === undefined ? 0 : original.durationSec - available;
                return (
                  <li key={clip.id} className="min-w-0">
                    <p className="[overflow-wrap:anywhere]">{formatI18nTemplate(bt("대사 {index}: {text}", "Line {index}: {text}"), { index: index + 1, text: clip.text.slice(0, 80) })}</p>
                    <p className="promo-muted">{original.durationSec === undefined
                      ? bt("실제 음성 길이는 적용할 때 다시 확인해요.", "The actual audio duration will be checked again when applying.")
                      : formatI18nTemplate(bt("실제 {actual}초 · 배정 {available}초", "Actual {actual}s · allocated {available}s"), { actual: original.durationSec.toFixed(2), available: available.toFixed(2) })}</p>
                    {overrun > 1 / 24_000 ? <p className="promo-error">{formatI18nTemplate(bt("배정 구간보다 {seconds}초 길어요. 대사 시간을 직접 조정해 주세요. 원본은 자르지 않아요.", "The audio exceeds its slot by {seconds}s. Adjust the dialogue timing. The original will not be trimmed."), { seconds: overrun.toFixed(2) })}</p> : null}
                  </li>
                );
              })}
            </ul>
            {matchedCount < matches.length ? <p className="promo-muted">{bt("현재 입력과 일치하지 않는 대사가 있어요. 기존 원본은 아래에서 내려받을 수 있어요.", "Some current lines do not match retained originals. You can still download the originals below.")}</p> : null}
            <button type="button" className="min-h-11 min-w-11 max-w-full whitespace-normal" disabled={!canApply} onClick={() => { if (canApply) onApply(request); }}>
              {formatI18nTemplate(bt("{provider} 보관한 음성 적용", "Apply retained {provider} audio"), { provider: label })}
            </button>
          </div>
        );
      })}
      <ol className="space-y-2">
        {originals.map((original, index) => (
          <li key={original.inputIdentity} className="min-w-0">
            <span className="promo-muted [overflow-wrap:anywhere]">{[original.provider === "gemini" ? "Gemini" : "Deepgram", original.model, original.voice].filter(Boolean).join(" · ")}</span>{" "}
            <button type="button" className="min-h-11 min-w-11 max-w-full whitespace-normal" onClick={() => download(original, index)}>
              {formatI18nTemplate(bt("원본 {index} 다운로드", "Download original {index}"), { index: index + 1 })}
            </button>
          </li>
        ))}
      </ol>
      {notice ? <p role="status" className="promo-muted">{notice}</p> : null}
      {confirmClear ? (
        <div className="space-y-2">
          <p className="promo-muted">{bt("목록을 비우면 원본을 되돌릴 수 없어요. 필요한 원본을 모두 내려받았나요? 적용된 내레이션은 유지돼요.", "Clearing the list cannot be undone. Have you downloaded every original you need? The applied narration will remain.")}</p>
          <div className="promo-button-row">
            <button type="button" className="min-h-11 min-w-11" disabled={disabled} onClick={() => { if (!disabled) { onClear(); setConfirmClear(false); setNotice(""); } }}>
              {bt("원본을 저장했어요. 목록 비우기", "I saved the originals. Clear the list")}
            </button>
            <button type="button" className="min-h-11 min-w-11" onClick={() => setConfirmClear(false)}>{bt("취소", "Cancel")}</button>
          </div>
        </div>
      ) : <button type="button" className="min-h-11 min-w-11" disabled={disabled} onClick={() => setConfirmClear(true)}>{bt("보관 목록 비우기", "Clear retained originals")}</button>}
    </section>
  );
}
