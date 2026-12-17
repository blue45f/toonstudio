/**
 * 품질 도구 설정 — 알림 조용한 시간과 소프트 락·프레즌스 켜고 끄기.
 *
 * 기본값은 모두 꺼짐이다. 켜는 것은 작가의 명시적 선택이며, 설정은 이 기기에
 * 저장된다(베타 시범 서비스). 지금은 저장만 되고 실제 알림 발송이나 편집 중
 * 표시에는 쓰이지 않으므로, 그 사실을 화면 문구에 그대로 적는다. 상태
 * 내보내기·가져오기·초기화는 댓글 트리아지도 함께 다룬다. 초기화는 손상
 * 원본 백업까지 지운다. 다른 탭 값으로 교체되거나 충돌하면 열어 둔
 * 가져오기·초기화 확인을 닫는다. 보지 못한 새 값을 덮지 않기 위해서다.
 * 마지막으로 고른 조용한 시간 구간은 상태에 함께 저장해, 꺼 둔 채
 * 새로고침해도 다시 켤 때 같은 구간을 쓴다. 가져오기 확인에는 버려지는
 * 댓글·해결·검증 표시 수와 기본값으로 되돌리는 설정 블록을 함께 보여
 * 주고, 내보낸 파일이 가져오기 한도인 2MB를 넘으면 다시 가져올 수
 * 없다고 경고한다. 내보내기가 시작되면 그 사실을 안내하고, 조용한 시간
 * 시작·종료가 같다는 오류는 두 시간 입력의 설명으로 연결한다. 가져오기
 * 파일 읽기는 가장 최근 선택만 반영한다. 먼저 고른 파일을 늦게 읽어
 * 나중에 고른 파일이나 초기화 확인을 덮으면, 보던 확인과 다른 동작을
 * 확정할 수 있기 때문이다. 저장 실패가 회복되면 지난 실패 안내는 닫는다.
 */
import { useEffect, useRef, useState } from "react";

import {
  formatI18nTemplate,
  getCurrentUiLocale,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";

import {
  parseQualityToolsStateWithReport,
  serializeQualityToolsState,
  setNotificationPolicy,
  setRememberedQuietHours,
  setSoftLockPresenceSettings,
  type QualityToolsSettingsBlock,
  type QualityToolsState,
} from "./quality-tools-state-model";

export interface QualityToolsSettingsProps {
  readonly state: QualityToolsState;
  /** 저장까지 성공했는지 돌려준다. 성공 안내를 띄울지 정할 때 쓴다. */
  readonly onStateChange: (next: QualityToolsState) => boolean;
  /** 기본값으로 되돌리고 손상 원본 백업까지 지운다. 저장 성공 여부를 돌려준다. */
  readonly onResetState: () => boolean;
  /** 다른 탭 값으로 실제로 교체될 때마다 늘어나는 신호. 지난 안내를 닫는다. */
  readonly externalReplacementSignal: number;
  /**
   * 교체와 충돌 모두에서 늘어나는 확인 무효화 신호. 열어 둔 확인을 닫는다.
   * 주지 않으면 교체 신호를 그대로 쓴다.
   */
  readonly confirmationInvalidationSignal?: number;
  /** 패널 저장이 실패한 상태인지. 실패에서 회복되면 지난 실패 안내를 닫는다. */
  readonly saveFailed: boolean;
}

/** 가져오기 한도. 내보낸 파일이 이 크기를 넘으면 다시 가져올 수 없어 경고한다. */
const MAX_STATE_FILE_BYTES = 2 * 1024 * 1024;
const DEFAULT_QUIET_HOURS = { startMinuteOfDay: 22 * 60, endMinuteOfDay: 8 * 60 } as const;
const BUTTON_CLASS =
  "min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const TIME_INPUT_CLASS =
  "min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

type PendingAction =
  | {
      readonly kind: "import";
      readonly fileName: string;
      readonly next: QualityToolsState;
      readonly discardedCommentItemCount: number;
      readonly discardedResolutionCount: number;
      readonly discardedVerificationCount: number;
      readonly defaultedSettingsBlocks: readonly QualityToolsSettingsBlock[];
    }
  | { readonly kind: "reset" };

interface Notice {
  readonly kind: "success" | "error";
  readonly text: string;
  /** 조용한 시간 입력 오류면 입력칸 설명으로 연결한다. */
  readonly fieldError?: boolean;
}

function parseTimeInputValue(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/** time 입력값용 HH:MM. 입력칸 표시는 브라우저가 로케일대로 바꾼다. */
function formatMinuteOfDay(minuteOfDay: number): string {
  const hour = Math.floor(minuteOfDay / 60) % 24;
  const minute = minuteOfDay % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** 로케일별 시각 포맷터. 렌더마다 새로 만들지 않게 한 번만 만들어 재사용한다. */
const timeFormatters = new Map<string, Intl.DateTimeFormat>();

/** 토글 이름표용 시각. 화면 언어의 12/24시간 표기를 따른다. */
function formatMinuteOfDayLabel(minuteOfDay: number, locale: string): string {
  let formatter = timeFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
    timeFormatters.set(locale, formatter);
  }
  const hour = Math.floor(minuteOfDay / 60) % 24;
  return formatter.format(new Date(2026, 0, 1, hour, minuteOfDay % 60));
}

function ToggleRow({
  label,
  checked,
  onToggle,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-line bg-card px-3 text-left text-sm text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      onClick={onToggle}
    >
      <span>{label}</span>
      <span aria-hidden="true" className="text-xs font-semibold text-fg-2">
        {checked ? "ON" : "OFF"}
      </span>
    </button>
  );
}

export function QualityToolsSettings({
  state,
  onStateChange,
  onResetState,
  externalReplacementSignal,
  confirmationInvalidationSignal,
  saveFailed,
}: QualityToolsSettingsProps) {
  const confirmationSignal = confirmationInvalidationSignal ?? externalReplacementSignal;
  const bt = useBilingual("QualityToolsSettings");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importButtonRef = useRef<HTMLButtonElement | null>(null);
  const resetButtonRef = useRef<HTMLButtonElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingBoxRef = useRef<HTMLDivElement | null>(null);
  const importReadGenerationRef = useRef(0);
  const seenSaveFailedRef = useRef(saveFailed);
  const seenExternalReplacementSignalRef = useRef(externalReplacementSignal);
  const seenConfirmationSignalRef = useRef(confirmationSignal);
  const latestConfirmationSignalRef = useRef(confirmationSignal);
  latestConfirmationSignalRef.current = confirmationSignal;
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  // 확인 박스가 나타나면 확인 버튼으로 포커스를 옮겨 바로 답할 수 있게 한다.
  useEffect(() => {
    if (pending) confirmButtonRef.current?.focus();
  }, [pending]);

  const quietHours = state.notificationPolicy.quietHours;
  const softLock = state.softLockPresenceSettings;
  // 기억 구간은 상태에 저장돼 있어 새로고침·다른 탭 교체 뒤에도 그대로다.
  const rememberedQuietHours = state.rememberedQuietHours ?? null;

  // 교체·충돌 신호가 오면 보지 못한 새 값을 덮을 수 있는 확인을 닫는다.
  // 포커스가 확인 박스 안에 있었으면 원래 버튼으로 돌려 포커스를 잃지 않는다.
  // 충돌에서는 상태가 그대로이므로 안내는 건드리지 않는다.
  useEffect(() => {
    if (seenConfirmationSignalRef.current === confirmationSignal) return;
    seenConfirmationSignalRef.current = confirmationSignal;
    if (pending && pendingBoxRef.current?.contains(document.activeElement)) {
      (pending.kind === "import" ? importButtonRef : resetButtonRef).current?.focus();
    }
    setPending(null);
  }, [confirmationSignal, pending]);

  // 저장 실패에서 회복되면 가져오기·초기화 실패 안내는 더 이상 사실이
  // 아니므로 닫는다. 다시 저장 버튼이나 다음 변경으로 회복한 경우 모두다.
  useEffect(() => {
    const wasSaveFailed = seenSaveFailedRef.current;
    seenSaveFailedRef.current = saveFailed;
    if (wasSaveFailed && !saveFailed) setNotice(null);
  }, [saveFailed]);

  // 실제로 교체될 때만 지난 안내를 닫는다. 기억 구간은 교체된 상태가 들고 온다.
  useEffect(() => {
    if (seenExternalReplacementSignalRef.current === externalReplacementSignal) return;
    seenExternalReplacementSignalRef.current = externalReplacementSignal;
    setNotice(null);
  }, [externalReplacementSignal]);

  const shownQuietHours = quietHours ?? rememberedQuietHours ?? DEFAULT_QUIET_HOURS;
  const locale = getCurrentUiLocale();
  const quietHoursLabel = formatI18nTemplate(
    bt("조용한 시간 {v0}–{v1}", "Quiet hours {v0}–{v1}"),
    {
      v0: formatMinuteOfDayLabel(shownQuietHours.startMinuteOfDay, locale),
      v1: formatMinuteOfDayLabel(shownQuietHours.endMinuteOfDay, locale),
    },
  );

  const exportState = () => {
    const blob = new Blob([serializeQualityToolsState(state)], { type: "application/json" });
    try {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "toonstudio-quality-tools-state.json";
      // 문서에 붙인 뒤 눌러야 내려받기가 시작되는 브라우저가 있고, URL을 바로
      // 해제하면 내려받기가 끊길 수 있어 잠시 뒤에 앵커와 함께 정리한다.
      document.body.appendChild(anchor);
      anchor.click();
      window.setTimeout(() => {
        anchor.remove();
        URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      setNotice({ kind: "error", text: bt("상태 파일을 내려받지 못했어요. 이 브라우저에서 파일 내려받기가 막혀 있는지 확인해 주세요.", "The state file could not be downloaded. Check whether this browser blocks file downloads.") });
      return;
    }
    // 가져오기 한도를 넘은 파일은 내려받아도 다시 가져올 수 없다. 백업으로는
    // 남기되, 그 사실을 바로 알린다.
    setNotice(
      blob.size > MAX_STATE_FILE_BYTES
        ? {
            kind: "error",
            text: bt(
              "내보낸 파일이 2MB를 넘어요. 이 파일은 다시 가져올 수 없어요. 댓글을 줄이고 다시 내보내 주세요.",
              "The exported file is over 2MB, so it cannot be imported back. Trim the comments and export again.",
            ),
          }
        : {
            kind: "success",
            text: bt(
              "상태 파일을 내려받기 시작했어요.",
              "Started downloading the state file.",
            ),
          },
    );
  };

  const readImportFile = async (file: File) => {
    // 가장 최근 선택만 확인을 연다. 앞선 파일 읽기가 늦게 끝나도 뒤의
    // 선택이나 초기화 확인을 덮지 않는다.
    const generation = ++importReadGenerationRef.current;
    const signalAtStart = confirmationSignal;
    if (file.size > MAX_STATE_FILE_BYTES) {
      setPending(null);
      setNotice({ kind: "error", text: bt("파일이 너무 커요. 2MB 이하의 상태 파일만 가져올 수 있어요.", "That file is too large. Only state files up to 2MB can be imported.") });
      return;
    }
    let report: ReturnType<typeof parseQualityToolsStateWithReport>;
    try {
      report = parseQualityToolsStateWithReport(await file.text());
    } catch {
      report = null;
    }
    if (generation !== importReadGenerationRef.current) return;
    if (!report) {
      setPending(null);
      setNotice({ kind: "error", text: bt("읽을 수 없는 파일이에요. 내보낸 상태 파일인지 확인해 주세요.", "That file could not be read. Check it is an exported state file.") });
      return;
    }
    // 파일을 읽는 사이 다른 탭 교체·충돌이 있었으면 확인을 열지 않는다.
    // 새 상태를 보지 못한 채 덮어쓰기 결정을 내리게 되기 때문이다.
    if (latestConfirmationSignalRef.current !== signalAtStart) {
      setPending(null);
      setNotice({
        kind: "error",
        text: bt(
          "다른 탭에서 상태가 바뀌어 가져오기를 멈췄어요. 지금 상태를 확인하고 파일을 다시 골라 주세요.",
          "The state changed in another tab, so the import was stopped. Check the current state and choose the file again.",
        ),
      });
      return;
    }
    setNotice(null);
    setPending({
      kind: "import",
      fileName: file.name,
      next: report.state,
      discardedCommentItemCount: report.discardedCommentItemCount,
      discardedResolutionCount: report.discardedResolutionCount,
      discardedVerificationCount: report.discardedVerificationCount,
      defaultedSettingsBlocks: report.defaultedSettingsBlocks,
    });
  };

  const returnFocusToTrigger = (kind: PendingAction["kind"]) => {
    (kind === "import" ? importButtonRef : resetButtonRef).current?.focus();
  };

  const confirmPending = () => {
    if (!pending) return;
    // 기억 구간은 상태 안에 있다. 가져오면 파일의 구간을, 초기화하면
    // 기본값(기억 없음)을 그대로 쓰므로 예전 구간이 되살아나지 않는다.
    if (pending.kind === "import") {
      const saved = onStateChange(pending.next);
      setNotice(
        saved
          ? { kind: "success", text: bt("상태를 가져왔어요.", "State imported.") }
          : {
              kind: "error",
              text: bt(
                "가져온 상태를 이 기기에 저장하지 못했어요. 새로고침하면 사라질 수 있어요.",
                "The imported state could not be saved on this device. It may be lost on refresh.",
              ),
            },
      );
    } else {
      const saved = onResetState();
      setNotice(
        saved
          ? { kind: "success", text: bt("초기화했어요.", "Reset done.") }
          : {
              kind: "error",
              text: bt(
                "초기화한 상태를 이 기기에 저장하지 못했어요. 새로고침하면 이전 상태로 돌아갈 수 있어요.",
                "The reset state could not be saved on this device. A refresh may bring the old state back.",
              ),
            },
      );
    }
    returnFocusToTrigger(pending.kind);
    setPending(null);
  };

  const cancelPending = () => {
    if (!pending) return;
    returnFocusToTrigger(pending.kind);
    setPending(null);
  };

  const toggleQuietHours = () => {
    // 끌 때도 쓰던 구간을 기억 구간으로 남겨 새로고침 뒤 다시 켤 수 있게 한다.
    // 기억 구간이 없던 기존 상태로 켜져 있었다면 지금 구간이 그 기억이 된다.
    const nextQuietHours = quietHours
      ? null
      : { ...(rememberedQuietHours ?? DEFAULT_QUIET_HOURS) };
    const nextRemembered = quietHours ?? nextQuietHours;
    onStateChange(
      setRememberedQuietHours(
        setNotificationPolicy(state, {
          ...state.notificationPolicy,
          quietHours: nextQuietHours,
        }),
        nextRemembered,
      ),
    );
  };

  const changeQuietHours = (field: "startMinuteOfDay" | "endMinuteOfDay", value: string) => {
    const minuteOfDay = parseTimeInputValue(value);
    if (minuteOfDay === null) return;
    const next = { ...shownQuietHours, [field]: minuteOfDay };
    if (next.startMinuteOfDay === next.endMinuteOfDay) {
      setNotice({
        kind: "error",
        fieldError: true,
        text: bt(
          "시작과 종료가 같으면 조용한 시간이 적용되지 않아요. 다른 시간을 골라 주세요.",
          "Quiet hours do not apply when start and end are the same. Pick a different time.",
        ),
      });
      return;
    }
    setNotice(null);
    if (quietHours) {
      onStateChange(
        setRememberedQuietHours(
          setNotificationPolicy(state, { ...state.notificationPolicy, quietHours: next }),
          next,
        ),
      );
    } else {
      // 꺼져 있을 때는 켤 때 쓸 구간을 상태에 저장해 둔다. 켜는 결정은 토글 몫이다.
      onStateChange(setRememberedQuietHours(state, next));
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-line bg-panel p-3">
      <h3 className="text-sm font-semibold text-fg">{bt("알림과 편집 표시 설정", "Notification and presence settings")}</h3>
      <p className="mt-1 text-xs leading-6 text-fg-2 [word-break:keep-all]">
        {bt(
          "기본은 모두 꺼짐이에요. 지금은 설정값만 이 기기에 저장돼요. 알림 발송과 편집 중 표시에는 아직 쓰이지 않아요.",
          "Everything is off by default. For now these settings are only saved on this device; they do not affect notification delivery or editing presence yet.",
        )}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <ToggleRow
          label={quietHoursLabel}
          checked={quietHours !== null}
          onToggle={toggleQuietHours}
        />
        <ToggleRow
          label={bt("편집 중 표시", "Presence")}
          checked={softLock.presenceEnabled}
          onToggle={() =>
            onStateChange(
              setSoftLockPresenceSettings(state, {
                ...softLock,
                presenceEnabled: !softLock.presenceEnabled,
              }),
            )
          }
        />
        <ToggleRow
          label={bt("소프트 락", "Soft lock")}
          checked={softLock.softLockEnabled}
          onToggle={() =>
            onStateChange(
              setSoftLockPresenceSettings(state, {
                ...softLock,
                softLockEnabled: !softLock.softLockEnabled,
              }),
            )
          }
        />
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div>
          <label
            htmlFor="quality-quiet-hours-start"
            className="mb-1 block text-xs font-medium text-fg [word-break:keep-all]"
          >
            {bt("조용한 시간 시작", "Quiet hours start")}
          </label>
          <input
            id="quality-quiet-hours-start"
            type="time"
            className={TIME_INPUT_CLASS}
            aria-invalid={notice?.fieldError ? true : undefined}
            aria-describedby={notice?.fieldError ? "quality-tools-notice" : undefined}
            value={formatMinuteOfDay(shownQuietHours.startMinuteOfDay)}
            onChange={(event) => changeQuietHours("startMinuteOfDay", event.target.value)}
          />
        </div>
        <div>
          <label
            htmlFor="quality-quiet-hours-end"
            className="mb-1 block text-xs font-medium text-fg [word-break:keep-all]"
          >
            {bt("조용한 시간 종료", "Quiet hours end")}
          </label>
          <input
            id="quality-quiet-hours-end"
            type="time"
            className={TIME_INPUT_CLASS}
            aria-invalid={notice?.fieldError ? true : undefined}
            aria-describedby={notice?.fieldError ? "quality-tools-notice" : undefined}
            value={formatMinuteOfDay(shownQuietHours.endMinuteOfDay)}
            onChange={(event) => changeQuietHours("endMinuteOfDay", event.target.value)}
          />
        </div>
      </div>
      {quietHours ? null : (
        <p className="mt-1 text-xs leading-6 text-fg-2 [word-break:keep-all]">
          {bt(
            "조용한 시간이 꺼져 있어요. 지금 바꾼 시간은 켤 때 그대로 쓰여요.",
            "Quiet hours are off. Times you change now will be used when you turn them on.",
          )}
        </p>
      )}
      <p className="mt-4 text-xs font-semibold text-fg [word-break:keep-all]">
        {bt("상태 관리 · 댓글 트리아지 포함", "State · includes comment triage")}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={BUTTON_CLASS} onClick={exportState}>
          {bt("상태 내보내기", "Export state")}
        </button>
        <button
          ref={importButtonRef}
          type="button"
          className={BUTTON_CLASS}
          onClick={() => fileInputRef.current?.click()}
        >
          {bt("상태 가져오기", "Import state")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          aria-label={bt("상태 파일 선택", "Choose state file")}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void readImportFile(file);
            event.target.value = "";
          }}
        />
        <button
          ref={resetButtonRef}
          type="button"
          className={BUTTON_CLASS}
          onClick={() => {
            // 읽고 있던 가져오기 파일이 초기화 확인을 덮지 않게 무효화한다.
            importReadGenerationRef.current += 1;
            setNotice(null);
            setPending({ kind: "reset" });
          }}
        >
          {bt("초기화", "Reset")}
        </button>
      </div>
      {pending ? (
        <div ref={pendingBoxRef} className="mt-3 rounded-lg border border-line bg-card p-3">
          <p
            id="quality-tools-pending-description"
            className="text-xs leading-6 text-fg [word-break:keep-all]"
          >
            {pending.kind === "import"
              ? formatI18nTemplate(
                  bt(
                    "‘{v0}’ 파일의 상태로 바꿀까요? 지금 댓글 트리아지와 설정이 덮어써져요.",
                    "Replace the current state with ‘{v0}’? Your comment triage and settings will be overwritten.",
                  ),
                  { v0: pending.fileName },
                )
              : bt(
                  "초기화할까요? 댓글 트리아지와 설정이 모두 기본값으로 돌아가요.",
                  "Reset everything? Comment triage and settings will return to their defaults.",
                )}
          </p>
          {pending.kind === "import" ? (
            <>
              <p
                id="quality-tools-pending-counts"
                className="mt-1 text-xs leading-6 text-fg-2 [word-break:keep-all]"
              >
                <span className="block">
                  {formatI18nTemplate(
                    bt(
                      "댓글 {v0}개를 가져와요. 읽지 못해 버려지는 항목은 {v1}개예요.",
                      "This imports {v0} comment(s). {v1} item(s) could not be read and will be discarded.",
                    ),
                    {
                      v0: pending.next.commentTriageItems.length,
                      v1: pending.discardedCommentItemCount,
                    },
                  )}
                </span>
                <span className="block">
                  {formatI18nTemplate(
                    bt(
                      "버려지는 해결 표시는 {v0}개, 검증 표시는 {v1}개예요.",
                      "Discarded resolution marks: {v0}. Discarded verification marks: {v1}.",
                    ),
                    {
                      v0: pending.discardedResolutionCount,
                      v1: pending.discardedVerificationCount,
                    },
                  )}
                </span>
                {pending.defaultedSettingsBlocks.length > 0 ? (
                  <span className="block">
                    {formatI18nTemplate(
                      bt(
                        "읽지 못해 기본값으로 되돌려요: {v0}.",
                        "Could not be read, so these return to their defaults: {v0}.",
                      ),
                      {
                        v0: pending.defaultedSettingsBlocks
                          .map((block) =>
                            block === "notificationPolicy"
                              ? bt("알림 정책", "notification policy")
                              : bt("소프트 락·프레즌스", "soft lock and presence"),
                          )
                          .join(", "),
                      },
                    )}
                  </span>
                ) : null}
              </p>
              {pending.next.commentTriageItems.length === 0 ? (
                <p className="mt-1 text-xs font-semibold leading-6 text-fg [word-break:keep-all]">
                  {bt(
                    "주의: 가져올 댓글이 없어요. 가져오면 지금 댓글 트리아지가 비워져요.",
                    "Careful: there are no comments to import. Importing will empty your current comment triage.",
                  )}
                </p>
              ) : null}
            </>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              ref={confirmButtonRef}
              type="button"
              className={BUTTON_CLASS}
              aria-describedby={
                pending.kind === "import"
                  ? "quality-tools-pending-description quality-tools-pending-counts"
                  : "quality-tools-pending-description"
              }
              onClick={confirmPending}
            >
              {pending.kind === "import"
                ? bt("덮어쓰고 가져오기", "Overwrite and import")
                : bt("초기화하기", "Reset now")}
            </button>
            <button type="button" className={BUTTON_CLASS} onClick={cancelPending}>
              {bt("취소", "Cancel")}
            </button>
          </div>
        </div>
      ) : null}
      {notice ? (
        <p
          id="quality-tools-notice"
          role={notice.kind === "success" ? "status" : "alert"}
          className="mt-2 text-xs text-fg-2 [word-break:keep-all]"
        >
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}
