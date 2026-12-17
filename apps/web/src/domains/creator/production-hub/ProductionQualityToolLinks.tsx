/**
 * 프로젝트 화면에서 제작 품질 도구(연재 관리 하단 패널)로 가는 진입 링크.
 *
 * 품질 도구는 프로젝트 데이터와 연결되지 않은 이 기기용 도구라, 프로젝트
 * 안에 그대로 심으면 작품별 상태처럼 보인다. 그래서 화면을 복제하지 않고
 * 패널 앵커로 보내며, 그 경계를 링크 옆에 그대로 적는다. 앵커 해시로
 * 들어오면 연재 관리 화면이 접힌 패널을 열고 그 자리로 이동한다.
 * 현재 ToonStudio는 베타 시범 서비스 중이며 정식 서비스와 상업화 이전이다.
 */
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type ProductionQualityToolId = "comment-triage" | "cut-alt-text" | "settings";

const TOOLS: Readonly<
  Record<
    ProductionQualityToolId,
    { readonly anchorId: string; readonly labelKo: string; readonly labelEn: string; readonly detailKo: string; readonly detailEn: string }
  >
> = {
  "comment-triage": {
    anchorId: "quality-comment-triage",
    labelKo: "댓글 트리아지",
    labelEn: "Comment triage",
    detailKo: "심각도별로 나누고 해결·검증을 분리해요. 프로젝트 검수 결정과는 별개예요.",
    detailEn: "Sort by severity and keep resolution separate from verification. Separate from project review decisions.",
  },
  "cut-alt-text": {
    anchorId: "quality-cut-alt-text",
    labelKo: "컷 대체텍스트",
    labelEn: "Cut alt text",
    detailKo: "게시 전에 누락 컷을 확인하고 대사 스크립트를 내려받아요. 입력은 저장하지 않아요.",
    detailEn: "Check missing cuts before publishing and download the dialogue script. Input is not saved.",
  },
  settings: {
    anchorId: "quality-tools-settings",
    labelKo: "알림·편집 표시 설정",
    labelEn: "Notification and presence settings",
    detailKo: "조용한 시간과 소프트 락 설정이에요. 프로젝트 알림 정책과 별개로 이 기기에만 저장돼요.",
    detailEn: "Quiet hours and soft lock settings, saved only on this device, separate from the project notification policy.",
  },
};

export function ProductionQualityToolLinks({
  tools,
}: {
  readonly tools: readonly ProductionQualityToolId[];
}) {
  const bt = useBilingual("ProductionQualityToolLinks");
  return (
    <section
      aria-label={bt("제작 품질 도구", "Production quality tools")}
      className="rounded-2xl border border-line bg-panel p-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
          {bt("제작 품질 도구", "Production quality tools")}
        </h3>
        <span className="text-xs text-fg-3">{bt("베타 시범 서비스", "Beta pilot")}</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        {bt(
          "연재 관리 화면 아래에 있어요. 프로젝트 데이터와 연결되지 않은 이 기기용 도구라, 여기서 한 처리가 작품 상태에 반영되지는 않아요.",
          "These live at the bottom of the series management page. They work on this device only and are not connected to project data, so handling something there does not change this project's state.",
        )}
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {tools.map((toolId) => {
          const tool = TOOLS[toolId];
          return (
            <li key={toolId}>
              <Link
                to={`/production#${tool.anchorId}`}
                className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-card px-3 py-2 outline-none transition-colors hover:border-accent/50 focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-fg [word-break:keep-all]">
                    {bt(tool.labelKo, tool.labelEn)}
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-fg-2 [word-break:keep-all]">
                    {bt(tool.detailKo, tool.detailEn)}
                  </span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-accent" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
