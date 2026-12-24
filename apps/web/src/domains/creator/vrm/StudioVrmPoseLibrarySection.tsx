"use no memo";

/**
 * 포즈 탭의 포즈 목록: 상황 분류, 검색, 기본 · 자연 대기 · 확장 포즈 카드, 내가 만든 포즈.
 *
 * 맨 위 지시문은 React Compiler가 번역 결과를 `t`에만 묶어 기억하지 못하게 한다. `t`는 언어가 같으면 그대로라서, 켜 두면
 * 기계 번역이 늦게 도착해도 처음 그린 영어가 남는다.
 */
import { Search, Trash2 } from "lucide-react";

import { useT } from "@/shared/lib/i18n";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { studioVrmPoseBucketTextKey, studioVrmPoseTextKey } from "./studio-vrm-pose-library-i18n";
import { cx } from "./studio-vrm-poser-helpers";
import { POSE_PRESETS } from "./studio-vrm-poser-utils";
import {
  filterStudioVrmPosesByBucket,
  filterStudioVrmPosesByQuery,
  STUDIO_VRM_POSE_BUCKETS,
  type StudioVrmPoseBucketId,
  type StudioVrmPoseListItem,
} from "./studio-vrm-poser-ux";

import type { CustomPose } from "./StudioVrmPoserTypes";
import type { MouseEvent, ReactNode } from "react";

const PRESET_GROUPS = [
  { titleKey: null, poses: POSE_PRESETS },
  { titleKey: "studio.vrmPoseLibrary.idleTitle", poses: NATURAL_IDLE_POSES },
  { titleKey: "studio.vrmPoseLibrary.extraTitle", poses: EXTRA_POSE_PRESETS },
] as const;
const PRESETS: readonly StudioVrmPoseListItem[] = PRESET_GROUPS.flatMap(({ poses }) => poses);

const GROUP_TITLE = "text-xs font-bold uppercase tracking-wider text-fg-3";
const FILE_BUTTON = "inline-flex items-center rounded border border-line bg-card px-1.5 py-0.5 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-40";

export interface StudioVrmPoseLibrarySectionProps {
  /** 포즈를 입힐 캐릭터가 있는지. */
  readonly ready: boolean;
  readonly activePoseId: string;
  readonly bucket: StudioVrmPoseBucketId;
  readonly query: string;
  readonly recentIds: readonly string[];
  readonly savedPoses: readonly CustomPose[];
  readonly savedPosesReady: boolean;
  /** 저장한 포즈를 바꿀 수 없는지. */
  readonly readOnly: boolean;
  readonly storageNotice: ReactNode;
  readonly onBucketChange: (bucket: StudioVrmPoseBucketId) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onSelect: (poseId: string) => void;
  readonly onSelectSaved: (pose: CustomPose) => void;
  readonly onDeleteSaved: (poseId: string, event: MouseEvent<HTMLButtonElement>) => void;
  readonly onExport: () => void;
  readonly onImport: () => void;
}

export function StudioVrmPoseLibrarySection({
  ready,
  activePoseId,
  bucket,
  query,
  recentIds,
  savedPoses,
  savedPosesReady,
  readOnly,
  storageNotice,
  onBucketChange,
  onQueryChange,
  onSelect,
  onSelectSaved,
  onDeleteSaved,
  onExport,
  onImport,
}: StudioVrmPoseLibrarySectionProps) {
  const t = useT();
  const items: readonly StudioVrmPoseListItem[] = [...PRESETS, ...savedPoses];
  const inBucket = new Set(filterStudioVrmPosesByBucket(items, bucket, recentIds).map(({ id }) => id));
  const matches = (id: string, texts: readonly StudioVrmPoseListItem[]) =>
    inBucket.has(id) && filterStudioVrmPosesByQuery(texts, query).length > 0;

  const groups = PRESET_GROUPS.map(({ titleKey, poses }) => ({
    titleKey,
    cards: poses.flatMap((pose) => {
      const shown = {
        id: pose.id,
        label: t(studioVrmPoseTextKey(pose.id, "name"), pose.label),
        tone: t(studioVrmPoseTextKey(pose.id, "mood"), pose.tone),
      };
      // 화면의 언어로도, 한국어 이름과 id로도 찾는다.
      return matches(pose.id, [pose, shown]) ? [shown] : [];
    }),
  })).filter(({ cards }) => cards.length > 0);
  const savedCards = savedPoses.filter((pose) => matches(pose.id, [pose]));
  const searching = query.trim() !== "";

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {STUDIO_VRM_POSE_BUCKETS.map(({ id, label, hint }) => {
          const count = filterStudioVrmPosesByBucket(items, id, recentIds).length;
          const countText = id === "recent" && count === 0
            ? t("studio.vrmPoseLibrary.recentNone")
            : t("studio.vrmPoseLibrary.count", { count });
          return (
            <button
              key={id}
              type="button"
              data-vrm-pose-bucket={id}
              title={`${t(studioVrmPoseBucketTextKey(id, "hint"), hint)} · ${countText}`}
              aria-pressed={bucket === id}
              className={cx(
                "min-h-8 rounded-full border px-2.5 text-xs font-bold transition-colors",
                bucket === id
                  ? "border-accent/55 bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
              onClick={() => onBucketChange(id)}
            >
              {t(studioVrmPoseBucketTextKey(id, "name"), label)}{" "}
              <span className="ml-1 opacity-75">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="relative mb-3">
        <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t("studio.vrmPoseLibrary.searchPlaceholder")}
          aria-label={t("studio.vrmPoseLibrary.search")}
          className="w-full rounded-lg border border-line bg-card py-1.5 pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </div>
      {groups.length === 0 && savedCards.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line/55 bg-card/20 py-4 text-center text-xs italic text-fg-3">
          {searching
            ? t("studio.vrmPoseLibrary.emptySearch", { query })
            : t(bucket === "recent" ? "studio.vrmPoseLibrary.emptyRecent" : "studio.vrmPoseLibrary.emptyCategory")}
        </p>
      ) : null}

      {groups.map(({ titleKey, cards }) => (
        <div key={titleKey} className={titleKey ? "mt-3.5 border-t border-line/45 pt-3" : undefined}>
          {titleKey ? <p className={cx("mb-2", GROUP_TITLE)}>{t(titleKey, { count: cards.length })}</p> : null}
          <div className="grid grid-cols-2 gap-2">
            {cards.map((card) => (
              <button
                key={card.id}
                type="button"
                data-vrm-pose-card={card.id}
                className={cx(
                  "min-h-[3.2rem] rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45",
                  activePoseId === card.id
                    ? "border-accent/55 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
                disabled={!ready}
                onClick={() => onSelect(card.id)}
              >
                <span className="block text-xs font-bold">{card.label}</span>
                <span className="mt-0.5 block text-xs text-fg-3">{card.tone}</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      {searching && savedCards.length === 0 ? null : (
        <div className="mt-3.5 space-y-2 border-t border-line/45 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className={GROUP_TITLE}>{t("studio.vrmPoseLibrary.savedTitle", { count: savedPoses.length })}</p>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={onExport}
                disabled={savedPoses.length === 0}
                className={FILE_BUTTON}
                title={t("studio.vrmPoseLibrary.exportHint")}
              >
                {t("studio.vrmPoseLibrary.export")}
              </button>
              <button
                type="button"
                onClick={onImport}
                disabled={readOnly}
                className={FILE_BUTTON}
                title={t("studio.vrmPoseLibrary.importHint")}
              >
                {t("studio.vrmPoseLibrary.import")}
              </button>
            </div>
          </div>

          {storageNotice}

          {savedPoses.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line/55 bg-card/20 py-4 text-center text-xs italic text-fg-3">
              {t("studio.vrmPoseLibrary.emptySaved")}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {savedCards.map((pose) => (
                <div
                  key={pose.id}
                  className={cx(
                    "relative flex min-h-[3.2rem] flex-col justify-center rounded-xl border px-3 py-2 text-left transition-colors",
                    activePoseId === pose.id
                      ? "border-accent/55 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2",
                  )}
                >
                  <button
                    type="button"
                    className="w-full rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    disabled={!savedPosesReady}
                    onClick={() => onSelectSaved(pose)}
                  >
                    <span className="block truncate pr-5 text-xs font-bold">{pose.label}</span>
                    <span className="mt-0.5 block text-xs text-fg-3">Y-Offset: {pose.yOffset.toFixed(2)}m</span>
                  </button>
                  <button
                    type="button"
                    onClick={(event) => onDeleteSaved(pose.id, event)}
                    disabled={readOnly}
                    className="absolute right-2 top-2 grid size-5 place-items-center rounded-md text-fg-3 hover:bg-raised hover:text-bad"
                    aria-label={t("studio.vrmPoseLibrary.delete")}
                    title={t("studio.vrmPoseLibrary.deleteHint")}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
