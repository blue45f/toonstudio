import {
  PanelLeft,
  PanelRight,
  RotateCcw,
  Save,
  Settings2,
} from "lucide-react";

import {
  STUDIO_WORKSPACE_DEVICE_KINDS,
  resolveStudioWorkspaceDeviceLayout,
  type setStudioWorkspaceDeviceOverride,
  type StudioWorkspaceDeviceKind,
  type StudioWorkspaceLayout,
  type StudioWorkspaceState,
  type updateStudioWorkspacePreferences,
} from "../studio-workspaces";
import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "../workspace/chrome-ui";
import { SwitchIndicator } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  DEVICE_KIND_ICONS,
  DEVICE_KIND_LABELS,
  focusClass,
  type StudioResolvedWorkspace,
} from "./workspace-menu-constants";

export interface WorkspacePreferencesProps {
  readonly titleId: string;
  readonly view: "switch" | "manage";
  readonly manageTab: "catalog" | "preferences";
  readonly syncedState: StudioWorkspaceState;
  readonly activeWorkspace: StudioResolvedWorkspace | null;
  readonly activeIsCustom: boolean;
  readonly liveLayout: StudioWorkspaceLayout;
  readonly deviceKind: StudioWorkspaceDeviceKind | null;
  readonly appliedDeviceKind: StudioWorkspaceDeviceKind | null | undefined;
  readonly overrideDevice: StudioWorkspaceDeviceKind;
  readonly activeDeviceOverride: StudioWorkspaceLayout["deviceOverrides"][StudioWorkspaceDeviceKind];
  readonly builtinCannotEditMessage: string;
  readonly onSelectOverrideDevice: (device: StudioWorkspaceDeviceKind) => void;
  readonly onUpdateDevicePreferences: (
    preferences: Parameters<typeof updateStudioWorkspacePreferences>[1],
  ) => void;
  readonly onChangeDeviceOverride: (
    override: Parameters<typeof setStudioWorkspaceDeviceOverride>[2],
    message: string,
  ) => void;
}

export function WorkspacePreferencesSection({
  titleId,
  view,
  manageTab,
  syncedState,
  activeWorkspace,
  activeIsCustom,
  liveLayout,
  deviceKind,
  appliedDeviceKind,
  overrideDevice,
  activeDeviceOverride,
  builtinCannotEditMessage,
  onSelectOverrideDevice,
  onUpdateDevicePreferences,
  onChangeDeviceOverride,
}: WorkspacePreferencesProps) {
  return (
    <section
      hidden={view !== "manage" || manageTab !== "preferences"}
      aria-labelledby={`${titleId}-preferences`}
      data-workspace-view="manage-preferences"
      className="[word-break:keep-all]"
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-fg-2">
        <Settings2
          size={STUDIO_ICON_SIZE.subtab}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "default" })}
        />
        <h3 id={`${titleId}-preferences`} className="text-xs font-bold">
          전환 설정
        </h3>
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
        <button
          type="button"
          role="switch"
          aria-checked={syncedState.applyQuickActionsOnSwitch}
          aria-label={`주요 도구도 함께 전환: ${syncedState.applyQuickActionsOnSwitch ? "켬" : "끔"}`}
          onClick={() =>
            onUpdateDevicePreferences({
              applyQuickActionsOnSwitch: !syncedState.applyQuickActionsOnSwitch,
            })
          }
          className={cn("flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised pointer-coarse:min-h-11", focusClass)}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-fg-2">주요 도구도 함께 전환</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">
              끄면 현재 6방향 퀵 액션 배치를 유지해요.
            </span>
          </span>
          <SwitchIndicator checked={syncedState.applyQuickActionsOnSwitch} />
        </button>

        <div className="px-3 py-2">
          <p className="text-xs font-bold text-fg-2">모바일 주요 도구 위치</p>
          <p className="mt-0.5 text-xs text-fg-3">주로 쓰는 손에 가까운 쪽을 선택하세요.</p>
          <div role="group" aria-label="모바일 주요 도구 위치" className="mt-2 grid min-w-0 grid-cols-2 gap-1.5">
            {(["left", "right"] as const).map((side) => {
              const selected = syncedState.mobileControlSide === side;
              const Icon = side === "left" ? PanelLeft : PanelRight;
              return (
                <button
                  key={side}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`모바일 주요 도구 ${side === "left" ? "왼쪽" : "오른쪽"} 배치`}
                  onClick={() => onUpdateDevicePreferences({ mobileControlSide: side })}
                  className={cn(
                    "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border text-xs font-bold transition-colors pointer-coarse:min-h-11",
                    selected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:bg-raised",
                    focusClass,
                  )}
                >
                  <Icon
                    size={STUDIO_ICON_SIZE.subtab}
                    strokeWidth={STUDIO_ICON_STROKE}
                    aria-hidden
                    className={studioChromeIconClass({ tone: "default" })}
                  /> {side === "left" ? "왼쪽" : "오른쪽"}
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-line px-3 py-2">
          <p className="text-xs font-bold text-fg-2">기기별 배치</p>
          <p className="mt-0.5 text-xs text-fg-3">
            {activeIsCustom
              ? "저장한 배치는 그대로 두고, 기기마다 도크만 다르게 맞춰요."
              : builtinCannotEditMessage}
          </p>
          <div
            role="group"
            aria-label="조정할 기기"
            className="mt-2 grid min-w-0 grid-cols-5 gap-1"
          >
            {STUDIO_WORKSPACE_DEVICE_KINDS.map((device) => {
              const Icon = DEVICE_KIND_ICONS[device];
              const selected = device === overrideDevice;
              const overridden = Boolean(
                activeWorkspace?.layout.deviceOverrides[device],
              );
              return (
                <button
                  key={device}
                  type="button"
                  aria-pressed={selected}
                  aria-label={[
                    DEVICE_KIND_LABELS[device],
                    device === deviceKind ? "지금 이 기기" : null,
                    overridden ? "따로 조정됨" : "저장된 배치를 따름",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  onClick={() => onSelectOverrideDevice(device)}
                  className={cn(
                    "relative inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border transition-colors pointer-coarse:min-h-11",
                    selected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:bg-raised",
                    focusClass,
                  )}
                >
                  <Icon
                    size={STUDIO_ICON_SIZE.subtab}
                    strokeWidth={STUDIO_ICON_STROKE}
                    aria-hidden
                    className={studioChromeIconClass({ tone: "default" })}
                  />
                  {overridden ? (
                    <span
                      aria-hidden
                      className="absolute right-1 top-1 size-1.5 rounded-full bg-accent"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-fg-3">
            {[
              DEVICE_KIND_LABELS[overrideDevice],
              overrideDevice === deviceKind ? "지금 이 기기" : null,
              activeDeviceOverride ? "따로 조정됨" : "저장된 배치를 따름",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          <div
            role="group"
            aria-label={`${DEVICE_KIND_LABELS[overrideDevice]} 주요 도구 위치`}
            className="mt-2 grid min-w-0 grid-cols-3 gap-1.5"
          >
            {([null, "left", "right"] as const).map((side) => {
              const selected = (activeDeviceOverride?.controlSide ?? null) === side;
              const label =
                side === null ? "기본" : side === "left" ? "왼쪽" : "오른쪽";
              return (
                <button
                  key={label}
                  type="button"
                  disabled={!activeIsCustom}
                  aria-pressed={selected}
                  aria-label={
                    side === null
                      ? resolveJosa`${DEVICE_KIND_LABELS[overrideDevice]}은(는) 기본 손 위치를 따름`
                      : `${DEVICE_KIND_LABELS[overrideDevice]} 주요 도구 ${label} 배치`
                  }
                  onClick={() =>
                    onChangeDeviceOverride(
                      { controlSide: side },
                      `${DEVICE_KIND_LABELS[overrideDevice]} 손 위치를 ${label}으로 바꿨어요.`,
                    )
                  }
                  className={cn(
                    "inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border text-xs font-bold transition-colors pointer-coarse:min-h-11",
                    selected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:bg-raised",
                    "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-panel",
                    focusClass,
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="mt-1.5 grid min-w-0 grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!activeIsCustom}
              onClick={() =>
                onChangeDeviceOverride(
                  // 화면에 실제로 서 있는 기하 — liveLayout 은 저자형이라 .desktop 을 그대로
                  // 쓰면 지금 보이는 도크가 아니라 저술된 도크를 집는다.
                  {
                    desktop: resolveStudioWorkspaceDeviceLayout(
                      liveLayout,
                      appliedDeviceKind === undefined ? deviceKind : appliedDeviceKind,
                    ).desktop,
                  },
                  `지금 도크 배치를 ${DEVICE_KIND_LABELS[overrideDevice]} 값으로 저장했어요.`,
                )
              }
              className={cn(
                "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel text-xs font-bold text-fg-2 transition-colors hover:bg-raised pointer-coarse:min-h-11",
                "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-panel",
                focusClass,
              )}
            >
              <Save
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              /> 지금 도크로
            </button>
            <button
              type="button"
              disabled={!activeIsCustom || !activeDeviceOverride}
              onClick={() =>
                onChangeDeviceOverride(
                  null,
                  `${DEVICE_KIND_LABELS[overrideDevice]} 조정을 지웠어요.`,
                )
              }
              className={cn(
                "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel text-xs font-bold text-fg-2 transition-colors hover:bg-raised pointer-coarse:min-h-11",
                "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-panel",
                focusClass,
              )}
            >
              <RotateCcw
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              /> 조정 지우기
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
