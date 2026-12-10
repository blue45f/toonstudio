/**
 * 순서 도식·진행 부품(ProcessStrip·PanelProgress·StoryboardFlow)의 공용 타입.
 */
import type { Bi, PlateId, StatusMarkKind } from "../core/print-types";

/** 만들기 쪽 물건 — 원고지·대본·콘티·세트·펜·붓·말풍선·교정·재단·저장. */
export type MakeGlyphId =
  | "plan" | "script" | "storyboard" | "character-sheet" | "stage-3d" | "sketch" | "ink"
  | "color" | "lettering" | "sfx" | "sound" | "review-pin" | "preflight" | "save";

/** 나누기 쪽 물건 — 폰 세로 원고·예약·봉투·작업판·가격표·권리 서류·두 펜촉. */
export type ShareGlyphId =
  | "phone-scroll" | "publish-schedule" | "export-stack" | "handoff" | "task-board" | "market-tag"
  | "license" | "co-draw" | "comment-thread" | "translate" | "proof-sheet" | "archive-box" | "showcase";

/** 배우기 쪽 물건 — 견본 원고·연습 격자·점검표·참고 클립·용어 색인·메모장·잠금 도장. */
export type LearnGlyphId =
  | "goal-sample" | "practice-grid" | "self-check" | "reference-clip" | "term-index" | "quiz"
  | "notes" | "gate" | "panel-rhythm" | "path-steps" | "lesson-ruler" | "certificate" | "viewfinder";

/** 단계 글리프 이름(약 40). 각 표는 자기 몫의 이름만 가진다. */
export type StageGlyphId = MakeGlyphId | ShareGlyphId | LearnGlyphId;

/** 글리프 한 장을 그리는 함수가 받는 값. defsId 는 같은 SVG 안 PrintDefs 의 접두다. */
export interface StageGlyphProps {
  readonly plate: PlateId;
  readonly defsId: string;
}

export interface ProcessStep {
  readonly id: string;
  readonly label: Bi;
  readonly glyph: StageGlyphId;
  readonly href?: string;
  readonly outputs?: readonly Bi[];
  /** 앞 칸과의 경계가 잠금 관문이다(칸 경계에 먹 도장 표시). */
  readonly gate?: boolean;
  /** branch 배치에서 이 칸이 갈라져 나온 칸. */
  readonly parent?: string;
  /** 칸 아래 작은 한 줄(점검 수 같은 실제 값). */
  readonly note?: Bi;
}

export type ProcessLayout = "row" | "two-rows" | "steps" | "branch" | "column";

/** 칸을 탭으로 고르는 자리(예: 매뉴얼 나침반). 있으면 목록이 tablist 가 된다. */
export interface ProcessSelection {
  readonly value: string;
  readonly onChange: (id: string) => void;
  readonly tabId: (id: string) => string;
  readonly panelId: (id: string) => string;
}

export type PanelCellState = "done" | "current" | "todo" | "blank";

export interface PanelCell {
  readonly id: string;
  readonly label: Bi;
  readonly state: PanelCellState;
}

export interface FlowNode {
  readonly id: string;
  readonly label: Bi;
  /** 마감 꼬리표(날짜). 시작일이 아니다. */
  readonly tag?: Bi;
  readonly status: { readonly label: Bi; readonly mark: StatusMarkKind };
  readonly deps: readonly string[];
  readonly lane?: number;
}
