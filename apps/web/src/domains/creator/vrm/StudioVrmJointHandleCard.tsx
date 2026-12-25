"use no memo";

/**
 * 포즈 탭의 직접 관절 조작 카드: 3D 핸들 켜기, IK 핸들의 이동 방식과 축 제한, 방금 한 관절 편집의 안내.
 *
 * 맨 위 지시문은 늦게 도착한 기계 번역이 화면에 닿게 한다(`StudioVrmPoseLibrarySection`과 같은 까닭).
 */
import { useT } from "@/shared/lib/i18n";

import { studioVrmIkAxisLockKey, studioVrmIkDragModeKey } from "./studio-vrm-joint-i18n";
import { STUDIO_VRM_IK_AXIS_LOCKS, STUDIO_VRM_IK_DRAG_MODES } from "./studio-vrm-poser-catalogs";
import { cx } from "./studio-vrm-poser-helpers";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

export function StudioVrmJointHandleCard({ h }: { h: StudioVrmPoserHost }) {
  const t = useT();
  const {
    vrm,
    webcamActive,
    idleAnimation,
    jointHandlesVisible,
    setJointHandlesVisible,
    ikHandleDragMode,
    setIkHandleDragMode,
    ikHandleAxisLock,
    setIkHandleAxisLock,
    jointHandleInteracting,
    jointHandleStatus,
    setJointHandleStatus,
    cancelJointIkTransaction,
  } = h;
  return (
    <div className="mb-3 rounded-xl border border-accent/25 bg-accent-soft/20 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-fg">{t("studio.vrmJoint.control.title")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {t("studio.vrmJoint.control.hint")}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={jointHandlesVisible}
          disabled={!vrm}
          onClick={() => {
            setJointHandlesVisible((visible: boolean) => !visible);
            setJointHandleStatus("");
          }}
          className={cx(
            "min-h-11 min-w-11 shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors disabled:opacity-45",
            jointHandlesVisible
              ? "border-accent/60 bg-accent-soft text-accent"
              : "border-line bg-card text-fg-2 hover:bg-raised",
          )}
        >
          {t(jointHandlesVisible ? "studio.vrmJoint.control.on" : "studio.vrmJoint.control.off")}
        </button>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[2fr_3fr]">
        <div>
          <p className="mb-1 text-xs font-bold text-fg-3">{t("studio.vrmJoint.control.dragMode")}</p>
          <div
            className="flex max-w-full gap-1 overflow-x-auto"
            role="group"
            aria-label={t("studio.vrmJoint.control.dragModeLabel")}
          >
            {STUDIO_VRM_IK_DRAG_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={ikHandleDragMode === mode.id}
                disabled={!vrm || jointHandleInteracting}
                title={t(studioVrmIkDragModeKey(mode.id, "hint"), mode.description)}
                onClick={() => {
                  cancelJointIkTransaction();
                  setIkHandleDragMode(mode.id);
                  setJointHandleStatus(t(mode.id === "depth"
                    ? "studio.vrmJoint.control.depthChosen"
                    : "studio.vrmJoint.control.screenChosen"));
                }}
                className={cx(
                  "min-h-11 min-w-11 flex-1 rounded-lg border px-2 text-xs font-bold transition-colors disabled:opacity-45",
                  ikHandleDragMode === mode.id
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                {t(studioVrmIkDragModeKey(mode.id, "name"), mode.label)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-xs font-bold text-fg-3">{t("studio.vrmJoint.control.axisLock")}</p>
          <div
            className="flex max-w-full gap-1 overflow-x-auto"
            role="group"
            aria-label={t("studio.vrmJoint.control.axisLockLabel")}
          >
            {STUDIO_VRM_IK_AXIS_LOCKS.map((axis) => (
              <button
                key={axis.id}
                type="button"
                aria-pressed={ikHandleAxisLock === axis.id}
                disabled={!vrm || jointHandleInteracting}
                title={t(studioVrmIkAxisLockKey(axis.id, "hint"), axis.description)}
                onClick={() => {
                  cancelJointIkTransaction();
                  setIkHandleAxisLock(axis.id);
                  setJointHandleStatus(t("studio.vrmJoint.control.axisChosen", {
                    mode: t(studioVrmIkAxisLockKey(axis.id, "hint"), axis.description),
                  }));
                }}
                className={cx(
                  "min-h-11 min-w-11 flex-1 rounded-lg border px-2 text-xs font-bold transition-colors disabled:opacity-45",
                  ikHandleAxisLock === axis.id
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                {t(studioVrmIkAxisLockKey(axis.id, "name"), axis.label)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {webcamActive || idleAnimation ? (
        <p className="mt-1.5 text-xs text-warn" role="status">
          {t("studio.vrmJoint.control.blocked")}
        </p>
      ) : null}
      {jointHandleStatus ? (
        <p className="mt-1.5 text-xs leading-relaxed text-fg-2" role="status" aria-live="polite">
          {jointHandleStatus}
        </p>
      ) : null}
    </div>
  );
}
