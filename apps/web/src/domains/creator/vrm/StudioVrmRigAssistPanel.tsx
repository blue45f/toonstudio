"use no memo";

/**
 * 맨 위 지시문은 늦게 도착한 기계 번역이 화면에 닿게 한다(`StudioVrmPoseLibrarySection`과 같은 까닭).
 */
import { useId } from "react";

import { useT } from "@/shared/lib/i18n";

import { studioVrmRigProfileKey } from "./studio-vrm-rig-assist-i18n";
import {
  STUDIO_VRM_RIG_PROFILES,
  STUDIO_VRM_RIG_PROFILE_IDS,
  normalizeStudioVrmRigProfile,
  type StudioVrmRigProfileId,
} from "./studio-vrm-rig-profile";

import type {
  StudioVrmIkConstraint,
  StudioVrmIkEffector,
  StudioVrmPoseTranslations,
} from "./studio-vrm-scene-document";

export interface StudioVrmRigAssistPanelProps {
  readonly disabled: boolean;
  readonly jointProfile: StudioVrmRigProfileId;
  readonly fullBodyIk: boolean;
  readonly footPlant: boolean;
  readonly floorHeight: number;
  readonly rootYOffset: number;
  readonly translations: StudioVrmPoseTranslations;
  readonly ikConstraints: readonly StudioVrmIkConstraint[];
  readonly onJointProfileChange: (profile: StudioVrmRigProfileId) => void;
  readonly onFullBodyIkChange: (enabled: boolean) => void;
  readonly onFootPlantChange: (enabled: boolean) => void;
  readonly onFloorHeightChange: (height: number) => void;
  readonly onResetTranslations: () => void;
  readonly onConstraintEnabledChange: (effector: StudioVrmIkEffector, enabled: boolean) => void;
  readonly onConstraintLockedChange: (effector: StudioVrmIkEffector, locked: boolean) => void;
  readonly onConstraintRemove: (effector: StudioVrmIkEffector) => void;
}

/** Controlled product panel for the versioned VRM drawing-assist rig settings. */
export function StudioVrmRigAssistPanel({
  disabled,
  jointProfile,
  fullBodyIk,
  footPlant,
  floorHeight,
  rootYOffset,
  translations,
  ikConstraints,
  onJointProfileChange,
  onFullBodyIkChange,
  onFootPlantChange,
  onFloorHeightChange,
  onResetTranslations,
  onConstraintEnabledChange,
  onConstraintLockedChange,
  onConstraintRemove,
}: StudioVrmRigAssistPanelProps) {
  const t = useT();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="mb-3 rounded-lg border border-line/60 bg-panel/35 p-2.5 [word-break:keep-all]"
    >
      <h3 id={headingId} className="text-xs font-bold text-fg">
        {t("studio.vrmRigAssist.title")}
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-fg-3">
        {t("studio.vrmRigAssist.notice")}
      </p>

      <label className="mt-2.5 block text-xs font-semibold text-fg-2">
        {t("studio.vrmRigAssist.profile")}
        <select
          aria-label={t("studio.vrmRigAssist.profile")}
          className="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-2.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
          disabled={disabled}
          value={jointProfile}
          onChange={(event) => {
            const profile = normalizeStudioVrmRigProfile(event.target.value);
            if (profile) onJointProfileChange(profile.id);
          }}
        >
          {STUDIO_VRM_RIG_PROFILE_IDS.map((id) => (
            <option key={id} value={id}>{t(studioVrmRigProfileKey(id), STUDIO_VRM_RIG_PROFILES[id].label)}</option>
          ))}
        </select>
      </label>

      <div className="mt-2.5 grid gap-1.5">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-fg-2">
          <span>
            {t("studio.vrmRigAssist.wholeBody")}
            <span className="ml-1 font-normal text-fg-3">{t("studio.vrmRigAssist.wholeBodyHint")}</span>
          </span>
          <input
            type="checkbox"
            aria-label={t("studio.vrmRigAssist.wholeBody")}
            checked={fullBodyIk}
            disabled={disabled}
            className="size-4 shrink-0 accent-accent"
            onChange={(event) => onFullBodyIkChange(event.target.checked)}
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-fg-2">
          <span>
            {t("studio.vrmRigAssist.plantFeet")}
            <span className="ml-1 font-normal text-fg-3">{t("studio.vrmRigAssist.plantFeetHint")}</span>
          </span>
          <input
            type="checkbox"
            aria-label={t("studio.vrmRigAssist.plantFeetLabel")}
            checked={footPlant}
            disabled={disabled}
            className="size-4 shrink-0 accent-accent"
            onChange={(event) => onFootPlantChange(event.target.checked)}
          />
        </label>
      </div>

      <label className="mt-2.5 block text-xs font-semibold text-fg-2">
        <span className="flex items-center justify-between gap-2">
          <span>{t("studio.vrmRigAssist.floor")}</span>
          <output className="numeral tabular-nums text-fg-3">{floorHeight.toFixed(2)}m</output>
        </span>
        <input
          type="range"
          aria-label={t("studio.vrmRigAssist.floorLabel")}
          min="-10"
          max="10"
          step="0.01"
          value={floorHeight}
          disabled={disabled || !footPlant}
          className="mt-1.5 h-2 w-full accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
          onChange={(event) => onFloorHeightChange(Number(event.target.value))}
        />
      </label>
      {fullBodyIk && !footPlant ? (
        <p className="mt-1.5 text-xs leading-relaxed text-fg-3" role="status">
          {t("studio.vrmRigAssist.wholeBodyGuide")}
        </p>
      ) : null}
      <div className="mt-2.5 rounded-md border border-line/60 bg-card/45 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">{t("studio.vrmRigAssist.moves")}</span>
          <button
            type="button"
            disabled={disabled}
            className="min-h-11 rounded-md border border-line px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 motion-reduce:transition-none"
            onClick={onResetTranslations}
          >
            {t("studio.vrmRigAssist.resetMoves")}
          </button>
        </div>
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs text-fg-3">
          <dt>Root X/Y/Z</dt>
          <dd className="numeral text-right tabular-nums">{translations.root[0].toFixed(2)} / {rootYOffset.toFixed(2)} / {translations.root[2].toFixed(2)}m</dd>
          <dt>{t("studio.vrmRigAssist.hips")}</dt>
          <dd className="numeral text-right tabular-nums">{translations.hips.map((value) => value.toFixed(2)).join(" / ")}m</dd>
          <dt>{t("studio.vrmRigAssist.spine")}</dt>
          <dd className="numeral text-right tabular-nums">{translations.spine.map((value) => value.toFixed(2)).join(" / ")}m</dd>
        </dl>
        <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
          {t("studio.vrmRigAssist.movesHint")}
        </p>
      </div>
      <div className="mt-2.5 rounded-md border border-line/60 bg-card/45 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">{t("studio.vrmRigAssist.pins")}</span>
          <span className="numeral text-xs tabular-nums text-fg-3">{ikConstraints.length}/4</span>
        </div>
        {ikConstraints.length === 0 ? (
          <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
            {t("studio.vrmRigAssist.pinsEmpty")}
          </p>
        ) : (
          <ul className="mt-1.5 grid gap-1.5">
            {ikConstraints.map((constraint) => {
              const limb = t(`studio.vrmRigAssist.${constraint.effector}`);
              return (
              <li
                key={constraint.effector}
                className="flex min-h-11 flex-wrap items-center gap-2 rounded-md border border-line/50 bg-panel/40 px-2.5 py-1"
              >
                <span className="min-w-10 flex-1 text-xs font-semibold text-fg-2">
                  {limb}
                </span>
                <label className="flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-xs text-fg-2">
                  <input
                    type="checkbox"
                    aria-label={t("studio.vrmRigAssist.useLabel", { limb })}
                    checked={constraint.enabled}
                    disabled={disabled}
                    className="size-4 shrink-0 accent-accent"
                    onChange={(event) => onConstraintEnabledChange(
                      constraint.effector,
                      event.target.checked,
                    )}
                  />
                  {t("studio.vrmRigAssist.use")}
                </label>
                <label className="flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-xs text-fg-2">
                  <input
                    type="checkbox"
                    aria-label={t("studio.vrmRigAssist.keepLabel", { limb })}
                    checked={constraint.locked}
                    disabled={disabled || !constraint.enabled}
                    className="size-4 shrink-0 accent-accent"
                    onChange={(event) => onConstraintLockedChange(
                      constraint.effector,
                      event.target.checked,
                    )}
                  />
                  {t("studio.vrmRigAssist.keep")}
                </label>
                <button
                  type="button"
                  aria-label={t("studio.vrmRigAssist.removeLabel", { limb })}
                  disabled={disabled}
                  className="min-h-11 rounded-md border border-line px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 motion-reduce:transition-none"
                  onClick={() => onConstraintRemove(constraint.effector)}
                >
                  {t("studio.vrmRigAssist.remove")}
                </button>
              </li>
              );
            })}
          </ul>
        )}
        <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
          {t("studio.vrmRigAssist.pinsHint")}
        </p>
      </div>
    </section>
  );
}
