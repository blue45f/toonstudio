/**
 * AI 작업 바로가기 목록. 예전 AI 생성 큐가 자리표시 초안만 만들던 작업을 실제 결과를 내는 도구로 잇는다(줄마다 무엇을
 * 하는지와 기기 밖 전송 여부를 적는다).
 * - 선화 정리·밑색 채색 → 그림 레이어 "채우기·선화" 탭의 선화 정리·자동 채색 힌트(기기 안, 열기 요청으로 연다)
 * - 캐릭터 일관성·콘티 구성·대사 다듬기 → 같은 AI 도구 팝오버의 실제 도구(onOpenAssistTool). 콜백이 없으면 단추를 숨긴다
 * - 영역 채우기·캔버스 확장 → AI 지우기·채우기·넓히기(REA 8), 조명 보정 → 자동 명암 AI 입체(REA 9)
 * 열기 결과는 큐의 알림 영역(announce)에 알린다. 이름은 REA 8·9의 "옮긴 작업 안내"에서 이어 온 것이다.
 */
import { requestStudioShadingAssistOpen, studioShadingAssistRouteNoticeKey } from "../shading/studio-shading-assist-open-request";

import { requestStudioFreeLayerEdit, studioFreeLayerEditRouteNoticeKey } from "./studio-free-image-layer-edit-request";
import { requestStudioImageFillToolOpen, studioImageFillToolRouteNoticeKey, type StudioImageFillTool } from "./studio-image-fill-tools-open-request";

import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";

import "./studio-free-image-layer-edit-i18n";
import "./studio-ai-queue-route-i18n";
import "../shading/studio-shading-depth-i18n";

export type StudioAiQueueAssistTool = "character" | "composition" | "dialogue";

type Copy = readonly [key: string, ko: string];
type Opener = { readonly kind: "fill"; readonly tool: StudioImageFillTool }
  | { readonly kind: "assist"; readonly tool: StudioAiQueueAssistTool }
  | { readonly kind: "layer-edit" }
  | { readonly kind: "shading" };

const ROWS: ReadonlyArray<{ readonly id: string; readonly label: Copy; readonly hint: Copy; readonly open: Copy; readonly opener: Opener }> = [
  {
    id: "line-cleanup",
    label: ["studio.aiQueue.route.lineCleanup.label", "선화 정리"],
    hint: ["studio.aiQueue.route.lineCleanup.hint", "기기 안에서 선을 또렷하게 정리해요."],
    open: ["studio.aiQueue.route.lineCleanup.open", "선화 정리 열기"],
    opener: { kind: "fill", tool: "line-cleanup" },
  },
  {
    id: "flat-color",
    label: ["studio.aiQueue.route.flatColor.label", "밑색 채색"],
    hint: ["studio.aiQueue.route.flatColor.hint", "선화 영역에 낙서로 색을 찍어 채워요(기기 안)."],
    open: ["studio.aiQueue.route.flatColor.open", "자동 채색 힌트 열기"],
    opener: { kind: "fill", tool: "auto-color" },
  },
  {
    id: "character-consistency",
    label: ["studio.aiQueue.route.character.label", "캐릭터 일관성"],
    hint: ["studio.aiQueue.route.character.hint", "기준 그림을 참조해 새 그림을 그려요(무료 AI, 하루 장수 제한)."],
    open: ["studio.aiQueue.route.character.open", "캐릭터 일관성 열기"],
    opener: { kind: "assist", tool: "character" },
  },
  {
    id: "storyboard",
    label: ["studio.aiQueue.route.storyboard.label", "콘티 구성"],
    hint: ["studio.aiQueue.route.storyboard.hint", "장면 글로 컷 구성을 짜요(무료 AI)."],
    open: ["studio.aiQueue.route.storyboard.open", "컷 구성 열기"],
    opener: { kind: "assist", tool: "composition" },
  },
  {
    id: "dialogue-rewrite",
    label: ["studio.aiQueue.route.dialogue.label", "대사 다듬기"],
    hint: ["studio.aiQueue.route.dialogue.hint", "상황에 맞는 대사 후보를 받아요(무료 AI)."],
    open: ["studio.aiQueue.route.dialogue.open", "대사 제안 열기"],
    opener: { kind: "assist", tool: "dialogue" },
  },
  {
    id: "layer-edit",
    label: ["studio.aiQueue.route.layerEdit.label", "영역 채우기·캔버스 확장"],
    hint: ["studio.freeImageLayerEdit.queue.moved", "영역 채우기·캔버스 확장은 그림 레이어에서 실제 결과로 해요."],
    open: ["studio.freeImageLayerEdit.queue.open", "AI 지우기·채우기·넓히기 열기"],
    opener: { kind: "layer-edit" },
  },
  {
    id: "shading",
    label: ["studio.aiQueue.route.relight.label", "조명 보정"],
    hint: ["studio.shadingDepth.queue.moved", "조명 보정은 그림 레이어의 '자동 명암'(AI 입체)에서 실제 결과로 해요."],
    open: ["studio.shadingDepth.queue.open", "자동 명암 열기"],
    opener: { kind: "shading" },
  },
];

/** 팝오버 도구를 연 뒤 알리는 문구(키, 한국어 기본 문구). */
const ASSIST_OPENED: Readonly<Record<StudioAiQueueAssistTool, Copy>> = {
  character: ["studio.aiQueue.assist.opened.character", "같은 화면 위쪽에 캐릭터 일관성 도구를 열었어요."],
  composition: ["studio.aiQueue.assist.opened.composition", "같은 화면 위쪽에 컷 구성 도구를 열었어요."],
  dialogue: ["studio.aiQueue.assist.opened.dialogue", "같은 화면 위쪽에 대사 제안 도구를 열었어요."],
};

const BUTTON = "inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function StudioAiQueueMovedSkillsNotice({
  announce,
  onOpenAssistTool,
}: {
  readonly announce: (message: string) => void;
  readonly onOpenAssistTool?: ((tool: StudioAiQueueAssistTool) => void) | undefined;
}): ReactElement {
  const t = useT();
  const open = (opener: Opener) => {
    if (opener.kind === "assist") {
      if (!onOpenAssistTool) return;
      onOpenAssistTool(opener.tool);
      announce(t(...ASSIST_OPENED[opener.tool]));
      return;
    }
    const routed = opener.kind === "fill" ? requestStudioImageFillToolOpen(opener.tool)
      : opener.kind === "layer-edit" ? requestStudioFreeLayerEdit("fill") : requestStudioShadingAssistOpen("depth");
    const [noticeKey, noticeKo] = opener.kind === "fill" ? studioImageFillToolRouteNoticeKey(opener.tool, routed.outcome)
      : opener.kind === "layer-edit" ? studioFreeLayerEditRouteNoticeKey(routed.outcome) : studioShadingAssistRouteNoticeKey(routed.outcome);
    announce(t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
  };
  return (
    <ul className="flex flex-col divide-y divide-line/60" data-studio-ai-queue-moved-skills="true">
      {ROWS.map((row) => {
        // 팝오버 도구를 열 콜백이 없으면 거짓 단추를 두지 않는다(설명은 남긴다).
        const canOpen = row.opener.kind !== "assist" || onOpenAssistTool !== undefined;
        return (
          <li key={row.id} data-studio-ai-queue-route={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
            <span className="min-w-0 flex-1 text-[0.68rem] leading-relaxed text-fg-3">
              <strong className="block text-xs font-bold text-fg">{t(...row.label)}</strong>
              {t(...row.hint)}
            </span>
            {canOpen ? (
              <button type="button" className={BUTTON} onClick={() => open(row.opener)}>
                {t(...row.open)}
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
