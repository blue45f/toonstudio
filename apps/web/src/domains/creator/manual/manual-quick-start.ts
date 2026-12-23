import { MessageSquareText, PenLine, Rocket, Save, type LucideIcon } from "lucide-react";

export interface ManualQuickStartStep {
  /** 사용 설명서 글의 id. */
  readonly id: string;
  readonly icon: LucideIcon;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}

/** 처음 쓰는 사람이 따라 할 네 걸음. 사용 설명서 첫 화면과 작업실 «사용법과 연습 순서»가 함께 쓴다. */
export const MANUAL_QUICK_START: readonly ManualQuickStartStep[] = [
  { id: "getting-started", icon: Rocket, ko: "작업 준비", en: "Set up", detailKo: "캔버스를 열고 연습 문서 만들기", detailEn: "Open a canvas and a practice file" },
  { id: "brushes", icon: PenLine, ko: "그리기", en: "Draw", detailKo: "브러시 고르고 시험 획 긋기", detailEn: "Pick a brush and test strokes" },
  { id: "lettering", icon: MessageSquareText, ko: "대사 넣기", en: "Add dialogue", detailKo: "말풍선과 읽기 순서 확인", detailEn: "Balloons and reading order" },
  { id: "save-recovery", icon: Save, ko: "안전하게 보관", en: "Keep it safe", detailKo: "저장 상태와 백업 확인", detailEn: "Check saves and backups" },
];
