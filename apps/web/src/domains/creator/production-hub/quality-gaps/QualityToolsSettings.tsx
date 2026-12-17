/**
 * 품질 도구 설정 — 알림 조용한 시간과 소프트 락·프레즌스 켜고 끄기.
 *
 * 기본값은 모두 꺼짐이다. 켜는 것은 작가의 명시적 선택이며, 설정은 이 기기에
 * 저장된다(베타 시범 서비스). 지금은 저장만 되고 실제 알림 발송이나 편집 중
 * 표시에는 쓰이지 않으므로, 그 사실을 화면 문구에 그대로 적는다.
 */
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  createDefaultQualityToolsState,
  parseQualityToolsState,
  serializeQualityToolsState,
  setNotificationPolicy,
  setSoftLockPresenceSettings,
  type QualityToolsState,
} from "./quality-tools-state-model";

export interface QualityToolsSettingsProps {
  readonly state: QualityToolsState;
  readonly onStateChange: (next: QualityToolsState) => void;
}

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const DEFAULT_QUIET_HOURS = { startMinuteOfDay: 22 * 60, endMinuteOfDay: 8 * 60 } as const;
const BUTTON_CLASS =
  "min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

type QuietHours = NonNullable<QualityToolsState["notificationPolicy"]["quietHours"]>;

type PendingAction =
  | { readonly kind: "import"; readonly fileName: string; readonly next: QualityToolsState }
  | { readonly kind: "reset" };

interface Notice {
  readonly kind: "success" | "error";
  readonly text: string;
}

function formatMinuteOfDay(minuteOfDay: number): string {
  const hour = Math.floor(minuteOfDay / 60) % 24;
  const minute = minuteOfDay % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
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

export function QualityToolsSettings({ state, onStateChange }: QualityToolsSettingsProps) {
  const bt = useBilingual("QualityToolsSettings");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importButtonRef = useRef<HTMLButtonElement | null>(null);
  const resetButtonRef = useRef<HTMLButtonElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  // 확인 박스가 나타나면 확인 버튼으로 포커스를 옮겨 바로 답할 수 있게 한다.
  useEffect(() => {
    if (pending) confirmButtonRef.current?.focus();
  }, [pending]);

  const quietHours = state.notificationPolicy.quietHours;
  const softLock = state.softLockPresenceSettings;

  // 끈 뒤 다시 켤 때 쓰던 구간을 그대로 되살리기 위해 마지막 구간을 기억한다.
  const [rememberedQuietHours, setRememberedQuietHours] = useState<QuietHours | null>(quietHours);
  useEffect(() => {
    if (quietHours) setRememberedQuietHours(quietHours);
  }, [quietHours]);

  const shownQuietHours = quietHours ?? rememberedQuietHours ?? DEFAULT_QUIET_HOURS;
  const quietHoursLabel = `${bt("조용한 시간", "Quiet hours")} ${formatMinuteOfDay(shownQuietHours.startMinuteOfDay)}–${formatMinuteOfDay(shownQuietHours.endMinuteOfDay)}`;

  const exportState = () => {
    const blob = new Blob([serializeQualityToolsState(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "toonstudio-quality-tools-state.json";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const readImportFile = async (file: File) => {
    if (file.size > MAX_IMPORT_BYTES) {
      setPending(null);
      setNotice({ kind: "error", text: bt("파일이 너무 커요. 2MB 이하의 상태 파일만 가져올 수 있어요.", "That file is too large. Only state files up to 2MB can be imported.") });
      return;
    }
    let parsed: QualityToolsState | null;
    try {
      parsed = parseQualityToolsState(await file.text());
    } catch {
      parsed = null;
    }
    if (!parsed) {
      setPending(null);
      setNotice({ kind: "error", text: bt("읽을 수 없는 파일이에요. 내보낸 상태 파일인지 확인해 주세요.", "That file could not be read. Check it is an exported state file.") });
      return;
    }
    setNotice(null);
    setPending({ kind: "import", fileName: file.name, next: parsed });
  };

  const returnFocusToTrigger = (kind: PendingAction["kind"]) => {
    (kind === "import" ? importButtonRef : resetButtonRef).current?.focus();
  };

  const confirmPending = () => {
    if (!pending) return;
    // 초기화·가져오기 뒤에는 예전 조용한 시간 구간을 되살리지 않는다.
    // 가져온 상태에 구간이 있으면 위 effect가 그 구간을 다시 기억한다.
    setRememberedQuietHours(null);
    if (pending.kind === "import") {
      onStateChange(pending.next);
      setNotice({ kind: "success", text: bt("상태를 가져왔어요.", "State imported.") });
    } else {
      onStateChange(createDefaultQualityToolsState());
      setNotice({ kind: "success", text: bt("초기화했어요.", "Reset done.") });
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
    onStateChange(
      setNotificationPolicy(state, {
        ...state.notificationPolicy,
        quietHours: quietHours ? null : { ...(rememberedQuietHours ?? DEFAULT_QUIET_HOURS) },
      }),
    );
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
      <div className="mt-3 flex flex-wrap gap-2">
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
            setNotice(null);
            setPending({ kind: "reset" });
          }}
        >
          {bt("초기화", "Reset")}
        </button>
      </div>
      {pending ? (
        <div className="mt-3 rounded-lg border border-line bg-card p-3">
          <p
            id="quality-tools-pending-description"
            className="text-xs leading-6 text-fg [word-break:keep-all]"
          >
            {pending.kind === "import"
              ? bt(
                  `‘${pending.fileName}’ 파일의 상태로 바꿀까요? 지금 댓글 트리아지와 설정이 덮어써져요.`,
                  `Replace the current state with ‘${pending.fileName}’? Your comment triage and settings will be overwritten.`,
                )
              : bt(
                  "초기화할까요? 댓글 트리아지와 설정이 모두 기본값으로 돌아가요.",
                  "Reset everything? Comment triage and settings will return to their defaults.",
                )}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              ref={confirmButtonRef}
              type="button"
              className={BUTTON_CLASS}
              aria-describedby="quality-tools-pending-description"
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
          role={notice.kind === "success" ? "status" : "alert"}
          className="mt-2 text-xs text-fg-2 [word-break:keep-all]"
        >
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}
