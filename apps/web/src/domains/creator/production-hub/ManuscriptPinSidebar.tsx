/**
 * 원고 뷰어 핀 피드백 — 핀 목록 사이드바.
 *
 * 필터(전체/미해결/내 핀) + 상태순 정렬 + 클릭 시 뷰어 이동.
 * CSS는 manuscript-pin-feedback.css를 공유한다.
 */

import { useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  hasManuscriptPinDrawing,
  isManuscriptPinUnread,
  type ManuscriptPin,
  type ManuscriptPinFeedbackPin,
  type ManuscriptPinFilter,
} from "./manuscript-pin-feedback-model";
import {
  formatManuscriptPinTime,
  manuscriptPinStatusLabel,
} from "./manuscript-pin-feedback-text";

/** 한 번에 그리는 핀 수. 검수가 길어지면 핀이 수백 개까지 쌓인다. */
const PAGE_SIZE = 50;

/** 빈 목록 일러스트 — 기존 AI 생성 에셋(`/images/empty-*.webp`) 재활용. 장식용. */
const PIN_EMPTY_LIST_ART_SRC = "/brand/ink-tide/states/blank.webp";

interface ManuscriptPinSidebarProps {
  readonly pins: readonly ManuscriptPinFeedbackPin[];
  readonly openCount: number;
  readonly selectedId: string | null;
  readonly filter: ManuscriptPinFilter;
  readonly onFilterChange: (filter: ManuscriptPinFilter) => void;
  readonly onSelectPin: (pin: ManuscriptPin) => void;
  /** 미읽음 판정·배지의 기준 사용자. 없으면 미읽음 표시를 하지 않는다. */
  readonly currentActorId?: string | null;
  /** 전체 핀 기준 미읽음 수. 0보다 클 때만 머리말 배지로 보여 준다. */
  readonly unreadCount?: number;
  /** 이전/다음 핀 순회 ([ / ] 단축키와 동일한 동작). */
  readonly onStepPin?: (direction: 1 | -1) => void;
  /** 어시스턴트 전달용 마크다운 체크리스트 복사. */
  readonly onCopySummary?: () => void;
  readonly copiedSummary?: boolean;
}

const FILTER_OPTIONS = [
  { value: "all", ko: "전체", en: "All" },
  { value: "open", ko: "미해결", en: "Open" },
  { value: "unread", ko: "미읽음만", en: "Unread only" },
  { value: "urgent", ko: "필수 수정", en: "Required" },
  { value: "resolved", ko: "해결됨", en: "Resolved" },
  { value: "mine", ko: "내 핀", en: "Mine" },
  { value: "assigned", ko: "내 담당", en: "Assigned to me" },
] as const satisfies readonly { readonly value: ManuscriptPinFilter; readonly ko: string; readonly en: string }[];

/** 핀 목록 사이드바: 필터 + 상태순 정렬 + 클릭 시 뷰어 이동 */
export function ManuscriptPinSidebar({
  pins,
  openCount,
  selectedId,
  filter,
  onFilterChange,
  onSelectPin,
  currentActorId = null,
  unreadCount = 0,
  onStepPin,
  onCopySummary,
  copiedSummary = false,
}: ManuscriptPinSidebarProps) {
  const bt = useBilingual("ManuscriptPinFeedback");
  // 필터가 바뀌면 상한을 처음으로 되돌린다. 선택된 핀은 상한 밖이어도
  // 보이도록 그 위치까지 자동으로 넓힌다(캔버스·단축키 순회로 선택될 수 있다).
  const [limitState, setLimitState] = useState<{ readonly filter: ManuscriptPinFilter; readonly limit: number }>(
    { filter, limit: PAGE_SIZE },
  );
  const limit = limitState.filter === filter ? limitState.limit : PAGE_SIZE;
  const selectedIndex = selectedId ? pins.findIndex((pin) => pin.id === selectedId) : -1;
  const shown = pins.slice(0, Math.max(limit, selectedIndex + 1));
  return (
    <aside className="manuscript-pin-sidebar" aria-label={bt("핀 목록", "Pin list")}>
      <div className="manuscript-pin-sidebar-head">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="manuscript-pin-sidebar-title">
            {bt("핀 피드백", "Pin feedback")}
            <span className="manuscript-pin-count">
              {formatI18nTemplate(bt("미해결 {v0}개", "{v0} open"), { v0: openCount })}
            </span>
            {unreadCount > 0 ? (
              <span className="manuscript-pin-count" data-tone="unread">
                {formatI18nTemplate(bt("미읽음 {v0}개", "{v0} unread"), { v0: unreadCount })}
              </span>
            ) : null}
          </h3>
          {(onStepPin || onCopySummary) ? (
            <div className="flex items-center gap-1" role="group" aria-label={bt("핀 빠른 탐색 및 복사", "Quick pin navigation and copy")}>
              {onStepPin ? (
                <>
                  <button
                    type="button"
                    className="manuscript-pin-filter manuscript-pin-step"
                    disabled={pins.length === 0}
                    onClick={() => onStepPin(-1)}
                    aria-label={bt("이전 핀으로 이동", "Previous pin")}
                    title={bt("이전 핀 ([ 또는 K)", "Previous pin ([ or K)")}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    className="manuscript-pin-filter manuscript-pin-step"
                    disabled={pins.length === 0}
                    onClick={() => onStepPin(1)}
                    aria-label={bt("다음 핀으로 이동", "Next pin")}
                    title={bt("다음 핀 (] 또는 J)", "Next pin (] or J)")}
                  >
                    ›
                  </button>
                </>
              ) : null}
              {onCopySummary ? (
                <button
                  type="button"
                  className="manuscript-pin-filter manuscript-pin-copy"
                  data-testid="manuscript-pin-copy-summary"
                  disabled={pins.length === 0}
                  onClick={onCopySummary}
                  aria-label={bt("핀 피드백 체크리스트 복사", "Copy pin feedback checklist")}
                >
                  {copiedSummary ? bt("복사됨 ✓", "Copied ✓") : bt("요약 복사", "Copy list")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="manuscript-pin-filters" role="group" aria-label={bt("필터", "Filter")}>
          {FILTER_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className="manuscript-pin-filter"
              data-active={filter === option.value || undefined}
              aria-pressed={filter === option.value}
              onClick={() => onFilterChange(option.value)}
            >
              {bt(option.ko, option.en)}
            </button>
          ))}
        </div>
      </div>
      {pins.length > 0 ? (
        <ul className="manuscript-pin-list">
          {shown.map((pin) => (
            <li key={pin.id}>
              <button
                type="button"
                className="manuscript-pin-item"
                data-selected={pin.id === selectedId || undefined}
                onClick={() => onSelectPin(pin)}
              >
                <span className="manuscript-pin-item-num" data-status={pin.status} aria-hidden="true">
                  {pin.number}
                </span>
                <span className="manuscript-pin-item-text">
                  <span className="manuscript-pin-item-preview">
                    {isManuscriptPinUnread(pin, currentActorId) ? (
                      <span className="manuscript-pin-item-unread-dot" role="img" aria-label={bt("미읽음", "Unread")} />
                    ) : null}
                    {pin.body}
                  </span>
                  <span className="manuscript-pin-item-sub">
                    {pin.authorName} · {formatManuscriptPinTime(bt, pin.createdAt)}
                    {pin.replyCount > 0 && formatI18nTemplate(bt(" · 답글 {v0}", " · replies: {v0}"), { v0: pin.replyCount })}
                    {(pin.references?.length ?? 0) > 0 &&
                      formatI18nTemplate(bt(" · 레퍼런스 {v0}", " · {v0} ref"), { v0: pin.references?.length ?? 0 })}
                  </span>
                  {(pin.references?.length ?? 0) === 0 ? (
                    <span className="manuscript-pin-item-noref">
                      {bt("레퍼런스 없음", "No reference")}
                    </span>
                  ) : null}
                  {pin.assigneeName ? (
                    <span className="manuscript-pin-item-assignee">{formatI18nTemplate(bt("담당 {v0}", "Assignee {v0}"), { v0: pin.assigneeName })}</span>
                  ) : null}
                  {hasManuscriptPinDrawing(pin) ? (
                    <span className="manuscript-pin-item-drawing">{bt("✎ 그림 표시", "✎ Drawing")}</span>
                  ) : null}
                </span>
                <span className="manuscript-pin-item-status" data-status={pin.status}>
                  {manuscriptPinStatusLabel(bt, pin.status)}
                </span>
              </button>
            </li>
          ))}
          {pins.length > shown.length ? (
            <li>
              <button
                type="button"
                className="manuscript-pin-filter w-full"
                onClick={() => setLimitState({ filter, limit: shown.length + PAGE_SIZE })}
              >
                {formatI18nTemplate(bt("핀 더 보기 ({v0}/{v1})", "Show more pins ({v0}/{v1})"), { v0: shown.length, v1: pins.length })}
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <div className="manuscript-pin-empty-list">
          <img
            src={PIN_EMPTY_LIST_ART_SRC}
            width={560}
            height={560}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="manuscript-pin-empty-list-art"
          />
          <p>
            {filter === "all"
              ? bt("아직 핀이 없어요. 핀 꽂기로 첫 피드백을 남겨보세요.", "No pins yet. Drop your first pin to leave feedback.")
              : filter === "unread"
                ? bt("미읽은 핀이 없어요. 다 확인했어요.", "No unread pins. You're all caught up.")
                : bt("해당하는 핀이 없어요.", "No matching pins.")}
          </p>
        </div>
      )}
    </aside>
  );
}
