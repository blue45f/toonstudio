import { Check, UserRoundPen } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  emitSpaceStatusExtrasChange,
  readSpaceProximityPreferences,
  SPACE_PROXIMITY_RANGE_OPTIONS,
  SPACE_STATUS_EXPIRY_OPTIONS,
  SPACE_STATUS_OPTIONS,
  SPACE_STATUS_URGENCY_OPTIONS,
  useSpaceStatusExtras,
  writeSpaceProximityPreferences,
  writeSpaceStatusUrgency,
  type SpaceProximityPreferences,
  type SpaceProximityRangeOption,
  type SpaceStatusExpiryMinutes,
  type SpaceStatusId,
  type SpaceStatusOption,
  type SpaceStatusUrgency,
} from "./space-dock-model";
import type { SpaceProximityRangeMode } from "./space-proximity-media";

/**
 * 내 상태 6종(대화 가능·집중·검토·회의·휴식·자리 비움), 자동 해제 시간, 긴급도 배지,
 * 팀 공간 전용 근접 음성 범위·따라가기 거절, 캐릭터·이름 바꾸기 메뉴.
 * 색 점과 글자를 함께 표시하며 실제 동작하는 항목만 노출한다.
 */
export function SpaceStatusMenu({
  status,
  personal = false,
  onStatus,
  onEditCharacter,
  proximityRange,
  onProximityRange,
  statusExpiryMinutes = null,
  onStatusExpiry,
  statusUrgency,
  onStatusUrgency,
  proximityPreferences,
  onProximityPreferences,
}: {
  readonly status: SpaceStatusId;
  /** 개인 스튜디오에서는 팀 전용 근접 음성 범위와 따라가기 요청 거절을 숨긴다. */
  readonly personal?: boolean;
  /** close가 true면 고른 뒤 메뉴를 닫는다(클릭). 화살표 이동은 메뉴를 유지한다. */
  readonly onStatus: (option: SpaceStatusOption, close: boolean) => void;
  readonly onEditCharacter: () => void;
  /** 근접 음성 범위. 팀 공간에서 onProximityRange와 함께 주어질 때만 그린다. */
  readonly proximityRange?: SpaceProximityRangeMode;
  readonly onProximityRange?: (option: SpaceProximityRangeOption, close: boolean) => void;
  /** 상태 자동 해제 시간(분). */
  readonly statusExpiryMinutes?: SpaceStatusExpiryMinutes;
  readonly onStatusExpiry?: (minutes: SpaceStatusExpiryMinutes) => void;
  /** 상태 긴급도 배지(일반·주의·긴급). */
  readonly statusUrgency?: SpaceStatusUrgency;
  readonly onStatusUrgency?: (urgency: SpaceStatusUrgency) => void;
  /** 따라가기 요청 자동 거절(팀 공간 전용). */
  readonly proximityPreferences?: SpaceProximityPreferences;
  readonly onProximityPreferences?: (next: SpaceProximityPreferences) => void;
}) {
  const bt = useBilingual("SpaceStatusMenu");
  const group = useRef<HTMLDivElement>(null);
  const rangeGroup = useRef<HTMLDivElement>(null);
  const extras = useSpaceStatusExtras();
  const [localPrefs, setLocalPrefs] = useState<SpaceProximityPreferences>(() => readSpaceProximityPreferences());
  const activeUrgency = statusUrgency ?? extras.statusUrgency;
  const activePrefs = proximityPreferences ?? localPrefs;
  const showTeamProximity = !personal && Boolean(proximityRange && onProximityRange);
  const showFollowRefuse = !personal && Boolean(onProximityRange || onProximityPreferences);

  const selectUrgency = (next: SpaceStatusUrgency) => {
    writeSpaceStatusUrgency(next);
    emitSpaceStatusExtrasChange();
    onStatusUrgency?.(next);
  };
  const updatePrefs = (patch: Partial<SpaceProximityPreferences>) => {
    const next: SpaceProximityPreferences = { ...activePrefs, ...patch };
    setLocalPrefs(next);
    writeSpaceProximityPreferences(next);
    onProximityPreferences?.(next);
  };

  // 라디오 그룹 관례: 화살표로 선택을 옮기고 초점도 따라간다.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = SPACE_STATUS_OPTIONS[(index + step + SPACE_STATUS_OPTIONS.length) % SPACE_STATUS_OPTIONS.length];
    if (!next) return;
    onStatus(next, false);
    group.current?.querySelector<HTMLButtonElement>(`[data-status-option="${next.id}"]`)?.focus();
  };

  const onRangeKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!onProximityRange) return;
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = SPACE_PROXIMITY_RANGE_OPTIONS[(index + step + SPACE_PROXIMITY_RANGE_OPTIONS.length) % SPACE_PROXIMITY_RANGE_OPTIONS.length];
    if (!next) return;
    onProximityRange(next, false);
    rangeGroup.current?.querySelector<HTMLButtonElement>(`[data-range-option="${next.id}"]`)?.focus();
  };

  return (
    <div className="space-status-menu [word-break:keep-all]">
      <div ref={group} role="radiogroup" aria-label={bt("내 상태", "My status")} className="space-status-menu__options">
        {SPACE_STATUS_OPTIONS.map((option, index) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={status === option.id}
            tabIndex={status === option.id ? 0 : -1}
            data-status-option={option.id}
            data-activity-option={option.activity}
            className="space-menu-row min-h-11"
            onClick={() => onStatus(option, true)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <span className="space-status-dot" data-activity={option.activity} data-status={option.id} aria-hidden />
            <span className="space-menu-row__label">{bt(option.labelKo, option.labelEn)}</span>
            {status === option.id ? <Check size={16} aria-hidden /> : null}
          </button>
        ))}
      </div>
      <p className="space-status-menu__note">
        {bt(
          "집중·자리 비움 중에는 새 대화 요청을 받지 않아요. 회의·휴식 중은 이름표에만 표시돼요.",
          "Focusing or away pauses new conversation requests. Meeting and break only change your name tag.",
        )}
      </p>
      {status !== "available" && onStatusExpiry ? (
        <div role="radiogroup" aria-label={bt("상태 자동 해제", "Auto-clear status")} className="space-status-menu__options">
          {SPACE_STATUS_EXPIRY_OPTIONS.map((item) => (
            <button
              key={String(item.minutes)}
              type="button"
              role="radio"
              aria-checked={statusExpiryMinutes === item.minutes}
              className="space-menu-row min-h-11"
              onClick={() => onStatusExpiry(item.minutes)}
            >
              <span className="space-menu-row__label">{bt(item.labelKo, item.labelEn)}</span>
              {statusExpiryMinutes === item.minutes ? <Check size={16} aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div role="radiogroup" aria-label={bt("상태 긴급도", "Status urgency")} className="space-status-menu__options">
        {SPACE_STATUS_URGENCY_OPTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={activeUrgency === item.id}
            data-urgency-option={item.id}
            className="space-menu-row min-h-11"
            onClick={() => selectUrgency(item.id)}
          >
            <span className="space-menu-row__label">{item.badge ? `${item.badge} ` : ""}{bt(item.labelKo, item.labelEn)}</span>
            {activeUrgency === item.id ? <Check size={16} aria-hidden /> : null}
          </button>
        ))}
      </div>
      {showFollowRefuse ? (
        <button
          type="button"
          className="space-menu-row min-h-11"
          aria-pressed={activePrefs.ignoreFollowRequests}
          onClick={() => updatePrefs({ ignoreFollowRequests: !activePrefs.ignoreFollowRequests })}
        >
          <span className="space-menu-row__label">{bt("따라가기 요청 자동 거절", "Ignore follow requests")}</span>
          {activePrefs.ignoreFollowRequests ? <Check size={16} aria-hidden /> : null}
        </button>
      ) : null}
      {showTeamProximity && proximityRange && onProximityRange ? (
        <>
          <div ref={rangeGroup} role="radiogroup" aria-label={bt("근접 음성 범위", "Proximity voice range")} className="space-status-menu__options">
            {SPACE_PROXIMITY_RANGE_OPTIONS.map((option, index) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={proximityRange === option.id}
                tabIndex={proximityRange === option.id ? 0 : -1}
                data-range-option={option.id}
                className="space-menu-row min-h-11"
                onClick={() => onProximityRange(option, true)}
                onKeyDown={(event) => onRangeKeyDown(event, index)}
              >
                <span className="space-status-dot" data-range={option.id === "standard" ? undefined : option.id} aria-hidden />
                <span className="space-menu-row__label">
                  {bt(option.labelKo, option.labelEn)}
                  <small>{bt(option.hintKo, option.hintEn)}</small>
                </span>
                {proximityRange === option.id ? <Check size={16} aria-hidden /> : null}
              </button>
            ))}
          </div>
          <p className="space-status-menu__note">
            {bt(
              "좁게·끄기를 고르면 도크의 내 상태 점이 빨간색으로 바뀌어요.",
              "Choosing Quiet or Off turns your status dot in the dock red.",
            )}
          </p>
        </>
      ) : null}
      <button type="button" className="space-menu-row min-h-11" onClick={onEditCharacter}>
        <UserRoundPen size={16} aria-hidden />
        <span className="space-menu-row__label">{bt("캐릭터·이름 바꾸기", "Change character & name")}</span>
      </button>
    </div>
  );
}
