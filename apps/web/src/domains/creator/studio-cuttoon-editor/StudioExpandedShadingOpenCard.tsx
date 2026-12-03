/**
 * 확장 도구 서랍 "3층 언더페인팅" 자리의 정직한 카드(REA 10회차).
 *
 * 고정 크기·가짜 마킹으로 기록만 바꾸고 "영속 반영했어요"라고 알리던 예전 3층 언더페인팅 패널 대신, 문서에 그리지 않는다고
 * 밝히고 [선택한 그림에서 자동 명암 열기]로 실제 자동 명암(선화 참조) 열기 요청만 보낸다. 지연 레지스트리는 이 작은 모듈만
 * 불러온다(예전 패널·엔진을 내려받지 않는다). 열리면 서랍을 닫고, 결과 안내는 활동 기록과 자동 명암 패널 상태 줄에 남는다.
 * 예전 기록은 "문서에는 반영되지 않았어요"로만 보여 준다.
 */
import { requestStudioShadingAssistOpen, studioShadingAssistRouteNoticeKey } from "../shading/studio-shading-assist-open-request";

import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "../shading/studio-shading-depth-i18n";
import "../shading/studio-shading-lineart-i18n";

export interface StudioExpandedShadingOpenCardProps {
  /** 예전 3층 언더페인팅 기록(문서에는 반영되지 않았다). */
  readonly history: readonly { readonly id: string; readonly labelKo: string }[];
  readonly onActivity: (message: string) => void;
  readonly onCloseDrawer?: () => void;
}

const CHIP_BTN = "min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised";

export function StudioExpandedShadingOpenCard({ history, onActivity, onCloseDrawer }: StudioExpandedShadingOpenCardProps): ReactElement {
  const t = useT();
  const open = () => {
    const routed = requestStudioShadingAssistOpen(null);
    const [noticeKey, noticeKo] = routed.outcome === "opened"
      ? (["studio.expandedUnderpainting.opened", "자동 명암을 열었어요. 선화 레이어를 '참조'로 두면 선으로 부위를 나눠 읽어요."] as const)
      : studioShadingAssistRouteNoticeKey(routed.outcome);
    onActivity(t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
    if (routed.outcome === "opened") onCloseDrawer?.();
  };
  return (
    <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-xs" data-studio-expanded-underpainting="true">
      <p className="leading-relaxed text-fg-2">{t("studio.expandedUnderpainting.body", "3층 자동 채색은 아직 문서에 그리지 않아요. 선화를 '참조'로 두고 밑색 레이어에서 '자동 명암'을 쓰면 그림자·빛 레이어를 실제로 만들어요.")}</p>
      <button type="button" className={cn(CHIP_BTN, "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent")} onClick={open}>
        {t("studio.expandedUnderpainting.open", "선택한 그림에서 자동 명암 열기")}
      </button>
      {history.length > 0 ? (
        <div data-testid="underpainting-history" className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2 text-[11px] text-fg-3">
          <span>{t("studio.expandedUnderpainting.history", "이전 기록(문서에는 반영되지 않았어요)")}</span>
          {history.map((layer) => <span key={layer.id} className="rounded border border-line bg-panel px-2 py-0.5">{layer.labelKo}</span>)}
        </div>
      ) : null}
    </div>
  );
}
