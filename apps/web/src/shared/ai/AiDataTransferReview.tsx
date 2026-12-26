import * as Dialog from "@radix-ui/react-dialog";
import { AI_TRANSMISSION_POLICY_VERSION, type OpenRouterPrivacySettings } from "@toonstudio/contracts/studio-ai-transmission-policy";
import { useRef, useState } from "react";

import { useT } from "@/shared/lib/i18n";

import { type AiDataTransferConsent } from "./ai-data-transfer-policy";
import "./ai-data-transfer-i18n";

export interface AiDataTransferReviewRequest {
  readonly model: string;
  readonly baseUrl: string;
  readonly privacy: OpenRouterPrivacySettings;
  readonly system: string;
  readonly user: string;
}

const BUTTON = "min-h-11 rounded-lg border border-line px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";

/** 본문 전체와 실제 경로를 보고 사용자가 선택한 분류만 이번 한 번 반환한다. */
export function AiDataTransferReview({ request, onComplete }: {
  readonly request: AiDataTransferReviewRequest;
  readonly onComplete: (consent: AiDataTransferConsent | null) => void;
}) {
  const t = useT();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [dataClass, setDataClass] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const canSend = confirmed && (dataClass === "public" || dataClass === "private");
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onComplete(null); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[220] bg-scrim/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[221] flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl border border-line bg-panel p-4 text-fg shadow-2xl [word-break:keep-all] sm:p-6"
          onOpenAutoFocus={(event) => { event.preventDefault(); cancelRef.current?.focus(); }}
          onPointerDownOutside={(event) => event.preventDefault()}>
          <Dialog.Title className="text-lg font-semibold">{t("shared.aiTransfer.review.title", "이번 AI 전송 내용 확인")}</Dialog.Title>
          <Dialog.Description className="text-sm leading-6 text-fg-2">{t("shared.aiTransfer.review.intro", "아래 내용 전체가 OpenRouter와 허용한 제공자 중 하나에 전달돼요. 이번 요청에만 적용하며, 취소하면 다른 AI로 자동 전송하지 않아요.")}</Dialog.Description>
          <dl className="grid min-w-0 gap-x-4 gap-y-2 rounded-lg border border-line p-3 text-sm sm:grid-cols-[auto_1fr]">
            <dt>{t("shared.aiTransfer.settings.version", "적용 정책")}</dt><dd>{AI_TRANSMISSION_POLICY_VERSION}</dd>
            <dt>{t("shared.aiTransfer.review.model", "모델")}</dt><dd className="[overflow-wrap:anywhere] font-mono">{request.model}</dd>
            <dt>{t("shared.aiTransfer.review.providers", "허용 제공자")}</dt><dd className="[overflow-wrap:anywhere]">{request.privacy.allowedProviders.join(", ")}</dd>
            <dt>{t("shared.aiTransfer.review.region", "처리 경로")}</dt><dd className="[overflow-wrap:anywhere]">{t(`shared.aiTransfer.region.${request.privacy.region}`, request.privacy.region)} · {request.baseUrl}</dd>
          </dl>
          <div className="min-w-0 space-y-3">
            <label className="block space-y-1 text-sm"><span>{t("shared.aiTransfer.review.user", "보낼 텍스트 전체")}</span><textarea readOnly rows={8} value={request.user} className="w-full resize-y rounded-lg border border-line bg-card p-3 font-mono text-xs leading-5 [overflow-wrap:anywhere] [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-accent" /></label>
            <details className="rounded-lg border border-line bg-card/50">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
                <span>{t("shared.aiTransfer.review.systemDisclosure", "시스템 지침 보기")}</span>
                <span className="text-xs font-normal tabular-nums text-fg-3">{request.system.length.toLocaleString()} {t("shared.aiTransfer.review.characterCount", "자")}</span>
              </summary>
              <label className="block space-y-1 px-3 pb-3 text-sm"><span>{t("shared.aiTransfer.review.system", "작업 지시 전체")}</span><textarea readOnly rows={5} value={request.system} className="w-full resize-y rounded-lg border border-line bg-panel p-3 font-mono text-xs leading-5 [overflow-wrap:anywhere] [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-accent" /></label>
            </details>
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">{t("shared.aiTransfer.review.class", "이번 내용의 종류")}</span>
              <span className="rounded-full border border-warn/35 bg-warn/10 px-2.5 py-0.5 text-xs font-semibold text-warn">
                {t("shared.aiTransfer.review.sensitiveBlocked", "개인정보·민감정보는 전송할 수 없어요")}
              </span>
            </div>
            <div role="group" aria-label={t("shared.aiTransfer.review.quickClass", "전송 내용 종류 빠른 선택")} className="grid gap-2 sm:grid-cols-2">
              {([
                ["public", t("shared.aiTransfer.review.quickPublic", "공개 텍스트")],
                ["private", t("shared.aiTransfer.review.quickPrivate", "비공개 창작 텍스트")],
              ] as const).map(([value, label]) => {
                const active = dataClass === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => { setDataClass(value); setConfirmed(false); }}
                    className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-[transform,border-color,background-color,color] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <label className="block space-y-1 text-xs text-fg-3">
              <span className="sr-only">{t("shared.aiTransfer.review.class", "이번 내용의 종류")}</span>
              <select className="min-h-11 w-full rounded-lg border border-line bg-card p-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent" value={dataClass} onChange={(event) => { setDataClass(event.target.value); setConfirmed(false); }}>
                <option value="">{t("shared.aiTransfer.review.choose", "내용을 확인하고 선택해 주세요")}</option>
                <option value="public">{t("shared.aiTransfer.review.public", "개인정보가 없는 공개 텍스트")}</option>
                <option value="private">{t("shared.aiTransfer.review.private", "개인정보가 없는 미공개 창작 텍스트")}</option>
                <option value="personal">{t("shared.aiTransfer.review.personal", "개인정보·민감정보가 있거나 잘 모르겠어요 (전송 불가)")}</option>
              </select>
            </label>
          </div>
          <label className="flex min-h-11 items-start gap-2 text-sm leading-6"><input type="checkbox" checked={confirmed} disabled={dataClass !== "public" && dataClass !== "private"} className="mt-1.5 size-4 shrink-0" onChange={(event) => setConfirmed(event.target.checked)} /><span>{t("shared.aiTransfer.review.confirm", "전체 내용을 확인했으며 개인정보·민감정보·비밀번호·API 키·결제정보가 없어요. 표시한 경로로 이번 요청을 보내는 데 동의해요.")}</span></label>
          <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 bg-panel py-2">
            <button type="button" className={BUTTON} ref={cancelRef} onClick={() => onComplete(null)}>{t("shared.aiTransfer.review.cancel", "전송 취소")}</button>
            <button type="button" className={`${BUTTON} bg-accent text-on-accent`} disabled={!canSend} onClick={() => { if (canSend && (dataClass === "public" || dataClass === "private")) onComplete({ dataClass, openRouterPolicyVersion: AI_TRANSMISSION_POLICY_VERSION }); }}>{t("shared.aiTransfer.review.send", "확인한 내용 보내기")}</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
