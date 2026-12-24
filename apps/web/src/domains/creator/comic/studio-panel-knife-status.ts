/** 컷 나이프가 지금 나눌 수 있는지, 왜 못 나누는지를 화면 언어로 알려 준다. */
import type { PanelKnifePreview, PanelKnifeRejectReason } from "./studio-panel-knife-pointer";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

type Bilingual = (ko: string, en: string) => string;

const REJECTIONS: Readonly<Record<PanelKnifeRejectReason, readonly [ko: string, en: string]>> = {
  "frame-locked": ["잠긴 컷은 분할할 수 없어요. 컷 잠금을 해제한 뒤 다시 시도하세요.", "A locked cut can't be split. Unlock the cut and try again."],
  "drag-too-short": ["컷 경계를 가로지르도록 조금 더 길게 드래그하세요.", "Drag a little farther so the line crosses the edges of the cut."],
  "no-intersection": ["칼선이 컷 영역을 가로지르지 않아요.", "The line doesn't cross the cut."],
  "side-too-small": ["분할된 각 컷의 최소 폭과 높이는 24px 이상이어야 해요.", "Each new cut must be at least 24px wide and tall."],
  "area-too-small": ["분할된 각 컷의 최소 면적은 900px² 이상이어야 해요.", "Each new cut must cover at least 900px²."],
};

export function panelKnifeRejection(reason: PanelKnifeRejectReason, bt: Bilingual = (ko) => ko): string {
  const [ko, en] = REJECTIONS[reason];
  return bt(ko, en);
}

export function panelKnifeStatus(
  preview: Pick<PanelKnifePreview, "rejectReason" | "reassignments" | "assignedCountA" | "assignedCountB" | "gutterPx" | "angleDeg">,
  bt: Bilingual = (ko) => ko,
): string {
  if (preview.rejectReason !== null) return panelKnifeRejection(preview.rejectReason, bt);
  return preview.reassignments.length > 0
    ? formatI18nTemplate(bt("분할 가능 · 앞 컷 {first}개 · 뒤 컷 {second}개 요소 배치", "Ready to split · items: first cut {first}, second cut {second}"), {
        first: preview.assignedCountA, second: preview.assignedCountB,
      })
    : formatI18nTemplate(bt("분할 가능 · 여백 {gutter}px · 기울기 {angle}°", "Ready to split · gutter {gutter}px · angle {angle}°"), {
        gutter: preview.gutterPx, angle: Math.round(preview.angleDeg),
      });
}
