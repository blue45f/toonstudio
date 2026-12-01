/**
 * AI 생성 큐의 "옮긴 작업" 안내(REA 8·9회차). 큐가 자리표시 초안만 만들던 작업은 실제 결과를 내는 그림 레이어 도구로
 * 옮겼다: 영역 채우기·캔버스 확장 → AI 지우기·채우기·넓히기(REA 8), 조명 보정 → 자동 명암 AI 입체(REA 9). 줄마다 그
 * 도구를 여는 버튼을 두고, 열기 결과를 큐의 알림 영역(announce)에 알린다.
 */
import { requestStudioShadingAssistOpen, studioShadingAssistRouteNoticeKey } from "../shading/studio-shading-assist-open-request";

import { requestStudioFreeLayerEdit, studioFreeLayerEditRouteNoticeKey } from "./studio-free-image-layer-edit-request";

import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";

import "./studio-free-image-layer-edit-i18n";
import "../shading/studio-shading-depth-i18n";

const LINE = "flex flex-wrap items-center gap-2 text-[0.68rem] text-fg-3";
const BUTTON = "inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function StudioAiQueueMovedSkillsNotice({ announce }: { readonly announce: (message: string) => void }): ReactElement {
  const t = useT();
  return (
    <div className="flex flex-col gap-1.5" data-studio-ai-queue-moved-skills="true">
      <p className={LINE} data-studio-ai-queue-layer-edit="true">
        {t("studio.freeImageLayerEdit.queue.moved", "영역 채우기·캔버스 확장은 그림 레이어에서 실제 결과로 해요.")}
        <button type="button" className={BUTTON} onClick={() => {
          const routed = requestStudioFreeLayerEdit("fill");
          const [noticeKey, noticeKo] = studioFreeLayerEditRouteNoticeKey(routed.outcome);
          announce(t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
        }}>
          {t("studio.freeImageLayerEdit.queue.open", "AI 지우기·채우기·넓히기 열기")}
        </button>
      </p>
      <p className={LINE} data-studio-ai-queue-shading="true">
        {t("studio.shadingDepth.queue.moved", "조명 보정은 그림 레이어의 '자동 명암'(AI 입체)에서 실제 결과로 해요.")}
        <button type="button" className={BUTTON} onClick={() => {
          const routed = requestStudioShadingAssistOpen("depth");
          const [noticeKey, noticeKo] = studioShadingAssistRouteNoticeKey(routed.outcome);
          announce(t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
        }}>
          {t("studio.shadingDepth.queue.open", "자동 명암 열기")}
        </button>
      </p>
    </div>
  );
}
