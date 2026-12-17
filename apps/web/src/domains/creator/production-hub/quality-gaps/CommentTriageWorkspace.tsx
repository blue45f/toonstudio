/**
 * 댓글 트리아지 작업 공간 — 품질 도구 패널 안에서 실제로 쓰는 검수 흐름.
 * 등록·수락·보류·반려·해결 표시·다른 역할의 검증을 한 화면에서 처리한다.
 * 상태는 이 기기의 현재 범위(로그인 계정 또는 게스트)에만 저장되며 팀원에게
 * 보이지 않고, 로그인해도 게스트 기록은 계정으로 자동 이전되지 않는다.
 * 역할은 로그인 계정이 아니라 여기서 직접 고르는 값이라 댓글마다 작성·해결·
 * 검증 역할을 보여 주고, 해결한 역할과 같은 역할로는 검증을 막아 이유를 적는다.
 * 다른 탭 교체·충돌 신호가 오면 삭제 확인만 닫고 입력·역할은 그대로 둔다.
 * 제목 입력마다 행 전체가 다시 그려지지 않게 행을 memo로 분리하고, 행 콜백은
 * 최신 상태를 ref로 읽어 참조를 고정한다. 제목 입력에서 Enter를 눌러도
 * 등록되며, 한글 조합 중 Enter는 글자 확정이라 등록하지 않는다.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { formatI18nTemplate, getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  COMMENT_SEVERITIES,
  COMMENT_SEVERITY_LABELS,
  COMMENT_TRIAGE_STATUS_LABELS,
  createCommentTriageItem,
  isCommentBlocking,
  isCommentClosed,
  markCommentResolved,
  rejectCommentVerification,
  setCommentSeverity,
  sortCommentTriageItems,
  summarizeCommentTriage,
  triageComment,
  verifyCommentResolution,
  type CommentSeverity,
  type CommentTriageItem,
  type CommentTriageResult,
  type CommentTriageStatus,
} from "./comment-triage-model";
import {
  addCommentTriageItem,
  removeCommentTriageItem,
  replaceCommentTriageItem,
  type QualityToolsState,
} from "./quality-tools-state-model";

const ACTORS = [
  { id: "creator", ko: "제작자", en: "Creator" },
  { id: "reviewer", ko: "검수자", en: "Reviewer" },
] as const;

type Bilingual = (ko: string, en: string) => string;

/** 한 번에 그리는 댓글 수. 나머지는 더보기로 펼친다. */
const PAGE_SIZE = 50;

const buttonClass =
  "min-h-11 rounded-lg border border-line px-3 text-xs font-medium text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";
const selectClass =
  "min-h-11 rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * 댓글 id. 같은 밀리초에 여러 건을 등록해도 겹치지 않게 randomUUID를 쓰고,
 * 쓸 수 없는 환경(비보안 컨텍스트 등)에서는 시각+난수로 폴백한다.
 */
function createCommentId(): string {
  try {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
      return `comment-${cryptoApi.randomUUID()}`;
    }
  } catch {
    // 폴백으로 내려간다.
  }
  return `comment-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** 로케일별 날짜 포맷터. 행마다 새로 만들지 않게 한 번만 만들어 재사용한다. */
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function formatCreatedAt(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  let formatter = dateTimeFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
    dateTimeFormatters.set(locale, formatter);
  }
  return formatter.format(date);
}

/** 역할 id를 표시 이름으로 바꾼다. 모르는 id는 저장된 값을 그대로 보여 준다. */
function actorLabel(bt: Bilingual, actorId: string): string {
  const actor = ACTORS.find((entry) => entry.id === actorId);
  return actor ? bt(actor.ko, actor.en) : actorId;
}

/** 렌더 뒤에 옮길 포커스. 삭제·더보기·상태 전이로 지금 포커스한 요소가 사라지거나 비활성화될 때 쓴다. */
type PendingFocus =
  | { readonly kind: "item-delete"; readonly itemId: string }
  | { readonly kind: "after-delete"; readonly deletedId: string; readonly targetId: string | null }
  | { readonly kind: "control"; readonly itemId: string; readonly control: string }
  | { readonly kind: "role-select" };

interface CommentRowProps {
  readonly item: CommentTriageItem;
  readonly index: number;
  /** 버튼 이름표에 쓸 댓글 식별 문구. 제목이 겹치면 순번까지 포함한다. */
  readonly identity: string;
  readonly actorId: string;
  readonly locale: string;
  readonly confirmDelete: boolean;
  readonly bt: Bilingual;
  readonly onStatus: (item: CommentTriageItem, status: CommentTriageStatus) => void;
  readonly onSeverity: (item: CommentTriageItem, severity: CommentSeverity) => void;
  readonly onResolve: (item: CommentTriageItem) => void;
  readonly onVerify: (item: CommentTriageItem) => void;
  readonly onSendBack: (item: CommentTriageItem) => void;
  readonly onRequestDelete: (item: CommentTriageItem) => void;
  readonly onCancelDelete: (item: CommentTriageItem) => void;
  readonly onConfirmDelete: (item: CommentTriageItem, index: number) => void;
  readonly registerDeleteButton: (itemId: string, node: HTMLButtonElement | null) => void;
  readonly registerActionButton: (itemId: string, control: string, node: HTMLButtonElement | null) => void;
  readonly registerConfirmDeleteButton: (node: HTMLButtonElement | null) => void;
  readonly registerConfirmDeleteBox: (node: HTMLDivElement | null) => void;
}

/**
 * 댓글 한 행. 제목 입력처럼 행과 무관한 상태가 바뀌어도 다시 그리지 않게 memo로 감싼다.
 * 부모는 콜백 참조를 고정하고 행이 실제로 달라지는 값만 prop으로 넘긴다.
 */
const CommentRow = memo(function CommentRow(props: CommentRowProps) {
  const { item, index, identity, actorId, locale, confirmDelete, bt } = props;
  const { onStatus, onSeverity, onResolve, onVerify, onSendBack } = props;
  const { onRequestDelete, onCancelDelete, onConfirmDelete } = props;
  const { registerDeleteButton, registerActionButton } = props;
  const { registerConfirmDeleteButton, registerConfirmDeleteBox } = props;
  const verifyReasonId = `${useId()}-verify-reason`;
  const itemTitle = item.title?.trim();
  const createdAt = formatCreatedAt(item.createdAt, locale);
  const verified = item.verification !== undefined;
  const awaitingVerification = item.resolution !== undefined && !verified;
  // 해결을 표시한 역할과 지금 고른 역할이 같으면 검증할 수 없다.
  const sameRoleVerifyBlocked = awaitingVerification && item.resolution?.resolvedBy === actorId;
  const sendBackLabel = verified
    ? bt("검증 되돌리기", "Send verification back")
    : bt("해결 되돌리기", "Send resolution back");
  const notYet = bt("아직 없음", "Not yet");

  const statusButton = (status: CommentTriageStatus) => {
    const isCurrent = item.status === status;
    return (
      <button
        key={status}
        ref={(node) => registerActionButton(item.id, `status-${status}`, node)}
        type="button"
        aria-label={formatI18nTemplate(bt("{identity} {status}", "{status} {identity}"), {
          identity,
          status: bt(
            COMMENT_TRIAGE_STATUS_LABELS[status].ko,
            COMMENT_TRIAGE_STATUS_LABELS[status].en,
          ),
        })}
        aria-pressed={isCurrent}
        disabled={isCurrent || verified}
        className={`${buttonClass}${isCurrent ? " border-accent bg-raised font-semibold" : ""}`}
        onClick={() => onStatus(item, status)}
      >
        {bt(COMMENT_TRIAGE_STATUS_LABELS[status].ko, COMMENT_TRIAGE_STATUS_LABELS[status].en)}
      </button>
    );
  };

  return (
    <li className="rounded-lg border border-line bg-card p-3">
      <p className="text-sm font-semibold text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
        {itemTitle
          ? itemTitle
          : formatI18nTemplate(bt("{severity} · {date}", "{severity} · {date}"), {
              severity: bt(
                COMMENT_SEVERITY_LABELS[item.severity].ko,
                COMMENT_SEVERITY_LABELS[item.severity].en,
              ),
              date: createdAt,
            })}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-fg-2">
        {itemTitle ? (
          <span className="font-semibold text-fg">
            {bt(COMMENT_SEVERITY_LABELS[item.severity].ko, COMMENT_SEVERITY_LABELS[item.severity].en)}
          </span>
        ) : null}
        <span>
          {bt(COMMENT_TRIAGE_STATUS_LABELS[item.status].ko, COMMENT_TRIAGE_STATUS_LABELS[item.status].en)}
        </span>
        {itemTitle ? <time dateTime={item.createdAt}>{createdAt}</time> : null}
        {isCommentBlocking(item) ? <span>{bt("출고 차단", "Blocking")}</span> : null}
        {isCommentClosed(item) && verified ? <span>{bt("검증 완료", "Verified")}</span> : null}
        {awaitingVerification ? <span>{bt("검증 대기", "Awaiting verification")}</span> : null}
      </div>
      <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
        {formatI18nTemplate(
          bt(
            "작성 역할 {author} · 해결 역할 {resolver} · 검증 역할 {verifier}",
            "Author role {author} · Resolution role {resolver} · Verification role {verifier}",
          ),
          {
            author: actorLabel(bt, item.authorId),
            resolver: item.resolution ? actorLabel(bt, item.resolution.resolvedBy) : notYet,
            verifier: item.verification ? actorLabel(bt, item.verification.verifiedBy) : notYet,
          },
        )}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {statusButton("accepted")}
        {statusButton("on-hold")}
        {statusButton("rejected")}
        <label className="flex items-center gap-2 text-xs text-fg-2">
          {bt("심각도 변경", "Change severity")}
          <select
            aria-label={formatI18nTemplate(bt("{identity} 심각도 변경", "Change severity of {identity}"), { identity })}
            className={selectClass}
            value={item.severity}
            disabled={verified}
            onChange={(event) => onSeverity(item, event.target.value as CommentSeverity)}
          >
            {COMMENT_SEVERITIES.map((value) => (
              <option key={value} value={value}>
                {bt(COMMENT_SEVERITY_LABELS[value].ko, COMMENT_SEVERITY_LABELS[value].en)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          ref={(node) => registerActionButton(item.id, "resolve", node)}
          type="button"
          aria-label={formatI18nTemplate(bt("{identity} 해결 표시", "Mark {identity} resolved"), {
            identity,
          })}
          disabled={item.status !== "accepted" || item.resolution !== undefined}
          className={buttonClass}
          onClick={() => onResolve(item)}
        >
          {bt("해결 표시", "Mark resolved")}
        </button>
        <button
          ref={(node) => registerActionButton(item.id, "verify", node)}
          type="button"
          aria-label={formatI18nTemplate(bt("{identity} 검증", "Verify {identity}"), { identity })}
          aria-describedby={sameRoleVerifyBlocked ? verifyReasonId : undefined}
          disabled={!awaitingVerification || sameRoleVerifyBlocked}
          className={buttonClass}
          onClick={() => onVerify(item)}
        >
          {bt("검증", "Verify")}
        </button>
        {item.resolution !== undefined ? (
          <button
            ref={(node) => registerActionButton(item.id, "send-back", node)}
            type="button"
            aria-label={formatI18nTemplate(bt("{identity} {action}", "{action} for {identity}"), {
              identity,
              action: sendBackLabel,
            })}
            className={buttonClass}
            onClick={() => onSendBack(item)}
          >
            {sendBackLabel}
          </button>
        ) : null}
        <button
          ref={(node) => registerDeleteButton(item.id, node)}
          type="button"
          aria-label={formatI18nTemplate(bt("{identity} 삭제", "Delete {identity}"), { identity })}
          aria-expanded={confirmDelete}
          className={buttonClass}
          onClick={() => onRequestDelete(item)}
        >
          {bt("삭제", "Delete")}
        </button>
      </div>
      {sameRoleVerifyBlocked && item.resolution ? (
        <p id={verifyReasonId} className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {formatI18nTemplate(
            bt(
              "{role} 역할로 해결 표시했어요. 같은 역할로는 검증할 수 없어요. 위에서 다른 역할로 바꿔 주세요.",
              "Marked resolved as {role}. The same role cannot verify it. Switch to another role above.",
            ),
            { role: actorLabel(bt, item.resolution.resolvedBy) },
          )}
        </p>
      ) : null}
      {confirmDelete ? (
        <div
          ref={registerConfirmDeleteBox}
          className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line p-2"
        >
          <p className="min-w-0 flex-1 basis-48 text-xs text-fg [word-break:keep-all]">
            {bt("이 댓글을 삭제할까요? 되돌릴 수 없어요.", "Delete this comment? This cannot be undone.")}
          </p>
          <button
            ref={registerConfirmDeleteButton}
            type="button"
            aria-label={formatI18nTemplate(bt("{identity} 삭제 확인", "Confirm deleting {identity}"), { identity })}
            className={`${buttonClass} font-semibold`}
            onClick={() => onConfirmDelete(item, index)}
          >
            {bt("삭제 확인", "Confirm delete")}
          </button>
          <button
            type="button"
            aria-label={formatI18nTemplate(bt("{identity} 삭제 취소", "Cancel deleting {identity}"), { identity })}
            className={buttonClass}
            onClick={() => onCancelDelete(item)}
          >
            {bt("취소", "Cancel")}
          </button>
        </div>
      ) : null}
    </li>
  );
});

export interface CommentTriageWorkspaceProps {
  readonly state: QualityToolsState;
  /** 화면 반영 뒤 저장까지 됐으면 true, 저장하지 못했으면 false를 돌려준다. */
  readonly onStateChange: (next: QualityToolsState) => boolean;
  /** 다른 탭 교체·충돌 신호. 열어 둔 삭제 확인만 닫고 입력·역할·포커스는 건드리지 않는다. */
  readonly externalReplacementSignal?: number;
}

export function CommentTriageWorkspace({
  state,
  onStateChange,
  externalReplacementSignal = 0,
}: CommentTriageWorkspaceProps) {
  const bt = useBilingual("CommentTriageWorkspace");
  const roleGuidanceId = useId();
  const [actorId, setActorId] = useState<string>("creator");
  const [severity, setSeverity] = useState<CommentSeverity>("fix-required");
  const [title, setTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 같은 성공 문구를 잇달아 안내해도 라이브 리전이 다시 읽게 순번을 함께 둔다.
  const [success, setSuccess] = useState<{ readonly message: string; readonly sequence: number } | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [pendingFocus, setPendingFocus] = useState<PendingFocus | null>(null);

  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const roleSelectRef = useRef<HTMLSelectElement | null>(null);
  const confirmDeleteRef = useRef<HTMLButtonElement | null>(null);
  const confirmDeleteBoxRef = useRef<HTMLDivElement | null>(null);
  const seenExternalReplacementSignalRef = useRef(externalReplacementSignal);
  const successSequenceRef = useRef(0);
  const deleteButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const actionButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  const items = useMemo(() => sortCommentTriageItems(state.commentTriageItems), [state.commentTriageItems]);
  const summary = useMemo(() => summarizeCommentTriage(state.commentTriageItems), [state.commentTriageItems]);
  const visibleItems = items.slice(0, visibleCount);
  const remainingCount = items.length - visibleItems.length;
  // 날짜는 화면 언어(getCurrentUiLocale) 기준으로 적는다.
  const locale = getCurrentUiLocale();
  // 같은 제목이 여럿이면 접근성 이름에 순번을 붙여 서로 구분한다.
  // 아직 펼치지 않은 댓글까지 세어, 더보기를 눌러도 이름이 바뀌지 않게 한다.
  const titleCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const itemTitle = item.title?.trim();
      if (itemTitle) counts.set(itemTitle, (counts.get(itemTitle) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  // 행 콜백 참조를 고정하려고 최신 상태·역할·표시 목록은 ref로 읽는다.
  const latestRef = useRef({ state, actorId, onStateChange, visibleItems });
  useEffect(() => {
    latestRef.current = { state, actorId, onStateChange, visibleItems };
  });

  const registerDeleteButton = useCallback((itemId: string, node: HTMLButtonElement | null) => {
    if (node) deleteButtonRefs.current.set(itemId, node);
    else deleteButtonRefs.current.delete(itemId);
  }, []);
  const registerActionButton = useCallback(
    (itemId: string, control: string, node: HTMLButtonElement | null) => {
      const key = `${itemId}:${control}`;
      if (node) actionButtonRefs.current.set(key, node);
      else actionButtonRefs.current.delete(key);
    },
    [],
  );
  const registerConfirmDeleteButton = useCallback((node: HTMLButtonElement | null) => {
    confirmDeleteRef.current = node;
  }, []);
  const registerConfirmDeleteBox = useCallback((node: HTMLDivElement | null) => {
    confirmDeleteBoxRef.current = node;
  }, []);

  // 삭제 확인이 열리면 확인 버튼으로 포커스를 옮긴다.
  useEffect(() => {
    if (confirmDeleteId !== null) confirmDeleteRef.current?.focus();
  }, [confirmDeleteId]);

  // 다른 탭 교체·충돌 신호가 오면 삭제 확인만 닫는다. 제목 입력과 역할은
  // 그대로 두고, 포커스가 확인 박스 안에 있었을 때만 삭제 버튼으로 돌린다.
  // 교체로 댓글 자체가 사라졌으면 등록 버튼으로 돌려 포커스를 잃지 않는다.
  useEffect(() => {
    if (seenExternalReplacementSignalRef.current === externalReplacementSignal) return;
    seenExternalReplacementSignalRef.current = externalReplacementSignal;
    if (confirmDeleteId === null) return;
    const focusInsideConfirm =
      confirmDeleteBoxRef.current?.contains(document.activeElement) ?? false;
    const focusLost = document.activeElement === document.body;
    const targetId = confirmDeleteId;
    setConfirmDeleteId(null);
    if (focusInsideConfirm || focusLost) {
      const target = deleteButtonRefs.current.get(targetId) ?? addButtonRef.current;
      target?.focus();
    }
  }, [externalReplacementSignal, confirmDeleteId]);

  // 삭제·더보기·전이 뒤 포커스 복귀. 삭제는 목록에서 실제로 빠진 뒤에 옮긴다.
  useEffect(() => {
    if (!pendingFocus) return;
    if (pendingFocus.kind === "role-select") {
      // 해결 표시 직후에는 같은 역할이라 검증 버튼이 비활성이다.
      // 다음 행동인 역할 바꾸기로 바로 갈 수 있게 역할 선택으로 옮긴다.
      if (!roleSelectRef.current) return;
      roleSelectRef.current.focus();
      setPendingFocus(null);
      return;
    }
    if (pendingFocus.kind === "after-delete" && items.some((item) => item.id === pendingFocus.deletedId)) return;
    if (pendingFocus.kind === "control") {
      // 전이 뒤 다음 행동 버튼으로 옮긴다. 정렬로 화면 밖으로 밀렸거나
      // 대상이 비활성이면 같은 댓글의 삭제 버튼, 그것도 없으면 등록 버튼으로 간다.
      const visible = visibleItems.some((item) => item.id === pendingFocus.itemId);
      const control = visible
        ? actionButtonRefs.current.get(`${pendingFocus.itemId}:${pendingFocus.control}`)
        : undefined;
      const target =
        control && !control.disabled
          ? control
          : visible
            ? deleteButtonRefs.current.get(pendingFocus.itemId)
            : addButtonRef.current;
      if (!target) return;
      target.focus();
      setPendingFocus(null);
      return;
    }
    const targetId = pendingFocus.kind === "item-delete" ? pendingFocus.itemId : pendingFocus.targetId;
    const target = targetId === null ? addButtonRef.current : deleteButtonRefs.current.get(targetId);
    if (!target) return;
    target.focus();
    setPendingFocus(null);
  }, [pendingFocus, items, visibleCount, visibleItems]);

  /** 저장까지 됐을 때와 화면에만 반영됐을 때의 성공 문구를 나눈다. */
  const showSuccess = useCallback(
    (
      saved: boolean,
      successKo: string,
      successEn: string,
      values?: Readonly<Record<string, string | number>>,
    ) => {
      const message = formatI18nTemplate(bt(successKo, successEn), values ?? {});
      successSequenceRef.current += 1;
      setSuccess({
        message: saved
          ? message
          : `${message} ${bt(
              "화면에는 반영했지만 저장하지 못했어요.",
              "It is shown on screen, but it could not be saved.",
            )}`,
        sequence: successSequenceRef.current,
      });
    },
    [bt],
  );

  /**
   * 전이 결과를 반영한다. 성공 문구는 자리표시 템플릿으로 받아 값과 분리하고,
   * 클릭한 버튼이 비활성화·제거되는 전이는 다음 행동으로 포커스를 넘긴다.
   */
  const apply = useCallback(
    (
      result: CommentTriageResult,
      successKo: string,
      successEn: string,
      options?: {
        readonly values?: Readonly<Record<string, string | number>>;
        readonly focusControl?: string;
        readonly focusRoleSelect?: boolean;
      },
    ) => {
      if (!result.ok) {
        setSuccess(null);
        setNotice(bt(result.message.ko, result.message.en));
        return;
      }
      const latest = latestRef.current;
      const saved = latest.onStateChange(replaceCommentTriageItem(latest.state, result.item));
      setNotice(null);
      showSuccess(saved, successKo, successEn, options?.values);
      if (options?.focusRoleSelect) {
        setPendingFocus({ kind: "role-select" });
      } else if (options?.focusControl) {
        setPendingFocus({ kind: "control", itemId: result.item.id, control: options.focusControl });
      }
    },
    [bt, showSuccess],
  );
  const handleStatus = useCallback(
    (item: CommentTriageItem, status: CommentTriageStatus) => {
      const clearsResolution = status !== "accepted" && item.resolution !== undefined;
      apply(
        triageComment(item, status, { actorId: latestRef.current.actorId, at: nowIso() }),
        clearsResolution
          ? "{status} 상태로 바꿨어요. 해결 표시가 지워졌어요. 다시 수락하면 해결 표시부터 다시 해 주세요."
          : "{status} 상태로 바꿨어요.",
        clearsResolution
          ? "Moved to {status}. The resolution mark was cleared. Accept again and mark it resolved from the start."
          : "Moved to {status}.",
        {
          values: {
            status: bt(COMMENT_TRIAGE_STATUS_LABELS[status].ko, COMMENT_TRIAGE_STATUS_LABELS[status].en),
          },
          // 지금 버튼은 현재 상태가 되어 비활성화되므로 다음 행동으로 넘긴다.
          focusControl: status === "accepted" ? "resolve" : "status-accepted",
        },
      );
    },
    [apply, bt],
  );
  const handleSeverity = useCallback(
    (item: CommentTriageItem, next: CommentSeverity) =>
      apply(setCommentSeverity(item, next), "심각도를 바꿨어요.", "Severity changed."),
    [apply],
  );
  const handleResolve = useCallback(
    (item: CommentTriageItem) =>
      apply(
        markCommentResolved(item, { actorId: latestRef.current.actorId, at: nowIso() }),
        "해결 표시했어요. 다른 역할의 검증을 기다려요.",
        "Marked resolved. Waiting for verification from another role.",
        { focusRoleSelect: true },
      ),
    [apply],
  );
  const handleVerify = useCallback(
    (item: CommentTriageItem) =>
      apply(
        verifyCommentResolution(item, { actorId: latestRef.current.actorId, at: nowIso() }),
        "검증을 마쳤어요.",
        "Verification complete.",
        { focusControl: "send-back" },
      ),
    [apply],
  );
  const handleSendBack = useCallback(
    (item: CommentTriageItem) => {
      const verified = item.verification !== undefined;
      apply(
        rejectCommentVerification(item),
        verified ? "검증을 되돌렸어요. 다시 해결 표시부터 해 주세요." : "해결 표시를 되돌렸어요.",
        verified ? "Verification sent back. Mark it resolved again to restart." : "Resolution sent back.",
        // 이 버튼은 사라지므로 다시 열린 해결 표시로 넘긴다.
        { focusControl: "resolve" },
      );
    },
    [apply],
  );
  const handleRequestDelete = useCallback((item: CommentTriageItem) => setConfirmDeleteId(item.id), []);
  const handleCancelDelete = useCallback((item: CommentTriageItem) => {
    setConfirmDeleteId(null);
    deleteButtonRefs.current.get(item.id)?.focus();
  }, []);
  const handleConfirmDelete = useCallback(
    (item: CommentTriageItem, index: number) => {
      // 삭제 뒤에는 다음 댓글(없으면 이전 댓글, 그것도 없으면 등록 버튼)으로 복귀한다.
      const visible = latestRef.current.visibleItems;
      const target = visible[index + 1] ?? visible[index - 1] ?? null;
      const latest = latestRef.current;
      const saved = latest.onStateChange(removeCommentTriageItem(latest.state, item.id));
      setConfirmDeleteId(null);
      setNotice(null);
      showSuccess(saved, "댓글을 삭제했어요.", "Comment deleted.");
      setPendingFocus({
        kind: "after-delete",
        deletedId: item.id,
        targetId: target?.id ?? null,
      });
    },
    [showSuccess],
  );

  const addComment = () => {
    const item = createCommentTriageItem({
      id: createCommentId(),
      title,
      authorId: actorId,
      severity,
      createdAt: nowIso(),
    });
    const saved = onStateChange(addCommentTriageItem(state, item));
    setTitle("");
    setNotice(null);
    showSuccess(saved, "댓글을 등록했어요.", "Comment added.");
  };

  const showMore = () => {
    const firstNew = items[visibleCount];
    setVisibleCount((count) => count + PAGE_SIZE);
    if (firstNew) setPendingFocus({ kind: "item-delete", itemId: firstNew.id });
  };

  // 버튼 이름표에 쓸 댓글 식별 문구. 제목이 겹치거나 없으면 순번으로 구분한다.
  // 제목 입력 때마다 다시 만들지 않게 목록이 바뀔 때만 계산한다.
  const identities = useMemo(
    () =>
      items.map((item, index) => {
        const itemTitle = item.title?.trim();
        // 제목은 사용자 입력이라 번역 문구에 섞지 않고 자리표시로 채운다.
        if (itemTitle && (titleCounts.get(itemTitle) ?? 0) > 1) {
          return formatI18nTemplate(bt('"{title}" {index}번째 댓글', 'comment {index} "{title}"'), {
            title: itemTitle,
            index: index + 1,
          });
        }
        if (itemTitle) {
          return formatI18nTemplate(bt('"{title}" 댓글', 'comment "{title}"'), { title: itemTitle });
        }
        return formatI18nTemplate(bt("{index}번째 {severity} 댓글", "comment {index} ({severity})"), {
          index: index + 1,
          severity: bt(COMMENT_SEVERITY_LABELS[item.severity].ko, COMMENT_SEVERITY_LABELS[item.severity].en),
        });
      }),
    [items, titleCounts, bt],
  );

  return (
    <div className="mt-4 rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-fg">{bt("댓글 트리아지", "Comment triage")}</h3>
        <span className="text-xs text-fg-2">
          {formatI18nTemplate(
            bt(
              "전체 {total} · 차단 중 {blocking} · 검증 대기 {awaiting} · 검증 완료 {verified}",
              "{total} total · {blocking} blocking · {awaiting} awaiting verification · {verified} verified",
            ),
            {
              total: summary.total,
              blocking: summary.blockingCount,
              awaiting: summary.awaitingVerificationCount,
              verified: summary.verifiedCount,
            },
          )}
        </span>
      </div>
      <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        {bt(
          "이 기기의 현재 범위(로그인 계정 또는 게스트)에만 저장돼요. 팀원에게는 보이지 않아요. 로그인해도 게스트로 남긴 기록은 계정으로 자동 이전되지 않아요.",
          "Saved only in the current scope on this device (your signed-in account or guest). Your team cannot see these comments. Signing in does not move guest records into your account automatically.",
        )}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs text-fg-2">
          {bt("역할", "Role")}
          <select
            ref={roleSelectRef}
            className={`ml-2 ${selectClass}`}
            value={actorId}
            aria-describedby={roleGuidanceId}
            onChange={(event) => setActorId(event.target.value)}
          >
            {ACTORS.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {bt(actor.ko, actor.en)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-fg-2">
          {bt("심각도", "Severity")}
          <select
            className={`ml-2 ${selectClass}`}
            value={severity}
            onChange={(event) => setSeverity(event.target.value as CommentSeverity)}
          >
            {COMMENT_SEVERITIES.map((value) => (
              <option key={value} value={value}>
                {bt(COMMENT_SEVERITY_LABELS[value].ko, COMMENT_SEVERITY_LABELS[value].en)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-xs text-fg-2">
          {bt("제목 (선택)", "Title (optional)")}
          <input
            type="text"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            value={title}
            placeholder={bt("예: 말풍선 위치", "e.g. Balloon position")}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              // 한글 조합 중 Enter는 글자 확정이라 등록하지 않는다.
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              addComment();
            }}
          />
        </label>
        <button
          ref={addButtonRef}
          type="button"
          className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          onClick={addComment}
        >
          {bt("댓글 등록", "Add comment")}
        </button>
      </div>
      <p id={roleGuidanceId} className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        {bt(
          "역할은 로그인 계정이 아니라 여기서 직접 고르는 값이에요. 댓글마다 작성·해결·검증 역할이 기록되고, 해결한 역할과 같은 역할로는 검증할 수 없어요.",
          "The role is not your signed-in account; you pick it here. Each comment records its author, resolution and verification roles, and the role that marked it resolved cannot verify it.",
        )}
      </p>

      {/* 성공 피드백 라이브 리전. 비어 있어도 자리는 늘 두고, 같은 문구도 순번 키로 바꿔 다시 안내한다. */}
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={success ? "mt-2 text-xs text-fg-2 [word-break:keep-all]" : "sr-only"}
      >
        {success ? <span key={success.sequence}>{success.message}</span> : null}
      </p>
      {notice ? (
        <p role="alert" className="mt-2 text-xs text-fg-2 [word-break:keep-all]">
          {notice}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="mt-3 text-xs leading-6 text-fg-2 [word-break:keep-all]">
          {bt("등록된 댓글이 없어요. 심각도를 골라 등록해 보세요.", "No comments yet. Pick a severity and add one.")}
        </p>
      ) : (
        <>
          <ul className="mt-3 grid gap-2">
            {visibleItems.map((item, index) => (
              <CommentRow
                key={item.id}
                item={item}
                index={index}
                identity={identities[index] ?? ""}
                actorId={actorId}
                locale={locale}
                confirmDelete={confirmDeleteId === item.id}
                bt={bt}
                onStatus={handleStatus}
                onSeverity={handleSeverity}
                onResolve={handleResolve}
                onVerify={handleVerify}
                onSendBack={handleSendBack}
                onRequestDelete={handleRequestDelete}
                onCancelDelete={handleCancelDelete}
                onConfirmDelete={handleConfirmDelete}
                registerDeleteButton={registerDeleteButton}
                registerActionButton={registerActionButton}
                registerConfirmDeleteButton={registerConfirmDeleteButton}
                registerConfirmDeleteBox={registerConfirmDeleteBox}
              />
            ))}
          </ul>
          {remainingCount > 0 ? (
            <button type="button" className={`${buttonClass} mt-2 w-full`} onClick={showMore}>
              {formatI18nTemplate(bt("더보기 ({count}건 남음)", "Show more ({count} left)"), {
                count: remainingCount,
              })}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
