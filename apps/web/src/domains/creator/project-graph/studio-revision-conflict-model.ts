// 실시간 협업 충돌 표시용 순수 모델 — 서버 응답과 보류 중인 내 변경을
// 사람이 읽을 수 있는 양쪽 요약으로 바꾼다. 의존성 없음, I/O 없음.
import type { RevisionKind } from "@toonstudio/studio-project-model";

import type { StudioRevisionConflictDetail } from "./studio-project-graph-contract";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type RevisionConflictResolution = "keep-mine" | "keep-theirs" | "save-copy-only";

export type RevisionConflictLocale = "ko" | "en";

export interface RevisionConflictSide {
  /** 리비전 id. */
  readonly revisionId: string;
  /** KIND_LABELS 의 키 — 다이얼로그가 언어별 라벨로 바꾼다. */
  readonly kind: RevisionKind;
  readonly authorName: string;
  readonly createdAt: string;
  readonly message: string | null;
  /** 읽을 수 있는 한국어(기본) 요약 줄들. */
  readonly changeSummary: readonly string[];
}

export interface RevisionConflictView {
  readonly mine: RevisionConflictSide;
  readonly theirs: RevisionConflictSide;
  /** 기준 이후 상대 변경 1건당 1줄. 비어 있으면 기준 이후 변경이 없다. */
  readonly changesSinceBase: readonly string[];
  readonly baseRevisionId: string;
  readonly currentRevisionId: string;
}

/** 호출자가 가진 보류 중인 변경 — 명령 종류 + 범위 + 작성자 + 시각. */
export interface PendingRevisionChangeSummary {
  readonly revisionId: string;
  readonly kind: RevisionKind;
  readonly commandType: string;
  readonly scopeLabel: string | null;
  readonly authorName: string;
  readonly createdAt: string;
  readonly message: string | null;
}

const FALLBACK_AUTHOR: Readonly<Record<RevisionConflictLocale, string>> = {
  ko: "창작자",
  en: "Creator",
};

const KIND_NOUN: Readonly<Record<RevisionKind, Readonly<Record<RevisionConflictLocale, string>>>> = {
  autosave: { ko: "자동 저장", en: "autosave" },
  checkpoint: { ko: "체크포인트", en: "checkpoint" },
  submission: { ko: "검수 제출본", en: "submission" },
  "review-snapshot": { ko: "검수 스냅샷", en: "review snapshot" },
  approved: { ko: "승인본", en: "approved version" },
  release: { ko: "게시본", en: "release" },
};

const COMMAND_LABELS: Readonly<Record<string, Readonly<Record<RevisionConflictLocale, string>>>> = {
  restore: { ko: "버전 복원", en: "Version restore" },
  checkpoint: { ko: "체크포인트 저장", en: "Checkpoint save" },
  autosave: { ko: "자동 저장", en: "Autosave" },
  submission: { ko: "검수 제출", en: "Review submission" },
  "review-snapshot": { ko: "검수 스냅샷", en: "Review snapshot" },
  approved: { ko: "승인", en: "Approval" },
  release: { ko: "게시", en: "Release" },
  "layer.rename": { ko: "레이어 이름 변경", en: "Layer rename" },
};

const COMMAND_FAMILY_LABELS: Readonly<Record<string, Readonly<Record<RevisionConflictLocale, string>>>> = {
  "canvas-2d": { ko: "캔버스 편집", en: "Canvas edit" },
  storyboard: { ko: "스토리보드 편집", en: "Storyboard edit" },
  "scene-3d": { ko: "3D 장면 편집", en: "3D scene edit" },
  layer: { ko: "레이어 편집", en: "Layer edit" },
  page: { ko: "페이지 편집", en: "Page edit" },
  panel: { ko: "패널 편집", en: "Panel edit" },
  text: { ko: "텍스트 편집", en: "Text edit" },
  image: { ko: "이미지 편집", en: "Image edit" },
  audio: { ko: "오디오 편집", en: "Audio edit" },
};

/**
 * 명령 종류를 짧은 라벨로 바꾼다. 알 수 없는 종류는 원문을 그대로 돌려줘
 * 서버가 새 명령을 추가해도 요약이 사라지지 않는다.
 */
export function describeConflictChange(
  commandType: string,
  locale: RevisionConflictLocale = "ko",
): string {
  const normalized = commandType.trim();
  if (!normalized) return normalized;
  const exact = COMMAND_LABELS[normalized];
  if (exact) return exact[locale];
  const family = normalized.split(".")[0];
  const familyLabel = family ? COMMAND_FAMILY_LABELS[family] : undefined;
  if (familyLabel) return familyLabel[locale];
  return normalized;
}

function authorOrFallback(
  name: string | null | undefined,
  locale: RevisionConflictLocale,
): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : FALLBACK_AUTHOR[locale];
}

function formatConflictTime(value: string, locale: RevisionConflictLocale): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  // 충돌 시각은 사용자의 기준 시간대(서울)로 고정한다 — 로컬 시간대에
  // 맡기면 같은 리비전이 머신마다 다르게 보이고 테스트도 흔들린다.
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-US", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    ...(locale === "ko" ? { hourCycle: "h23" } : {}),
  }).format(date);
}

export function buildRevisionConflictView(input: {
  readonly mineSummary: PendingRevisionChangeSummary;
  readonly conflictDetail: StudioRevisionConflictDetail;
  readonly locale?: RevisionConflictLocale;
}): RevisionConflictView {
  const { mineSummary, conflictDetail } = input;
  const locale = input.locale ?? "ko";
  const mineAuthor = authorOrFallback(mineSummary.authorName, locale);
  const theirAuthor = authorOrFallback(conflictDetail.current.createdByName, locale);
  const theirKindNoun = KIND_NOUN[conflictDetail.current.kind][locale];
  const theirTime = formatConflictTime(conflictDetail.current.createdAt, locale);
  const changeCount = conflictDetail.changesSinceBase.length;

  const mineAction = mineSummary.scopeLabel
    ? `${describeConflictChange(mineSummary.commandType, locale)} · ${mineSummary.scopeLabel}`
    : describeConflictChange(mineSummary.commandType, locale);

  const theirSummary: string[] = [
    locale === "ko"
      ? resolveJosa(`상대(${theirAuthor})가 ${theirTime}에 ${theirKindNoun}을(를) 저장했어요`)
      : `The other editor (${theirAuthor}) saved a new ${theirKindNoun} at ${theirTime}`,
  ];
  if (changeCount > 0) {
    theirSummary.push(
      locale === "ko" ? `변경 ${changeCount}건` : `${changeCount} changes since base`,
    );
  }

  return {
    mine: {
      revisionId: mineSummary.revisionId,
      kind: mineSummary.kind,
      authorName: mineAuthor,
      createdAt: mineSummary.createdAt,
      message: mineSummary.message,
      changeSummary: Object.freeze([mineAction]),
    },
    theirs: {
      revisionId: conflictDetail.current.revisionId,
      kind: conflictDetail.current.kind,
      authorName: theirAuthor,
      createdAt: conflictDetail.current.createdAt,
      message: conflictDetail.current.message,
      changeSummary: Object.freeze(theirSummary),
    },
    changesSinceBase: Object.freeze(
      conflictDetail.changesSinceBase.map((change) => {
        const actor = authorOrFallback(change.actorName, locale);
        const time = formatConflictTime(change.issuedAt, locale);
        return `${time} · ${actor} · ${describeConflictChange(change.commandType, locale)}`;
      }),
    ),
    baseRevisionId: conflictDetail.base.revisionId,
    currentRevisionId: conflictDetail.current.revisionId,
  };
}
