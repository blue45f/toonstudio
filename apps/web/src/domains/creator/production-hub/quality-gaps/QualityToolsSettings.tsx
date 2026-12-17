/**
 * 품질 도구 설정 — 알림 조용한 시간과 소프트 락·프레즌스 켜고 끄기.
 *
 * 기본값은 모두 꺼짐이다. 켜는 것은 작가의 명시적 선택이며, 설정은 이 기기에
 * 저장된다(베타 시범 서비스).
 */
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  setNotificationPolicy,
  setSoftLockPresenceSettings,
  type QualityToolsState,
} from "./quality-tools-state-model";

export interface QualityToolsSettingsProps {
  readonly state: QualityToolsState;
  readonly onStateChange: (next: QualityToolsState) => void;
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
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-line bg-card px-3 text-left text-sm text-fg [word-break:keep-all]"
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
  const quietHours = state.notificationPolicy.quietHours;
  const softLock = state.softLockPresenceSettings;

  const toggleQuietHours = () => {
    onStateChange(
      setNotificationPolicy(state, {
        ...state.notificationPolicy,
        quietHours: quietHours ? null : { startMinuteOfDay: 22 * 60, endMinuteOfDay: 8 * 60 },
      }),
    );
  };

  return (
    <div className="mt-4 rounded-xl border border-line bg-panel p-3">
      <h3 className="text-sm font-semibold text-fg">{bt("알림과 편집 표시 설정", "Notification and presence settings")}</h3>
      <p className="mt-1 text-xs leading-6 text-fg-2 [word-break:keep-all]">
        {bt("기본은 모두 꺼짐이에요. 필요한 것만 켜세요.", "Everything is off by default. Turn on only what you need.")}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <ToggleRow
          label={bt("조용한 시간 22:00–08:00", "Quiet hours 22:00–08:00")}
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
    </div>
  );
}
