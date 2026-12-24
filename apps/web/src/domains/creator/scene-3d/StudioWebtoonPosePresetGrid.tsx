"use no memo";

/**
 * 웹툰 포즈 프리셋 탐색 그리드.
 *
 * - 카테고리(액션/일상/드라마틱/감정) × 성별 × 인원수 필터 + 검색어.
 * - 검색어는 통합 포즈 라이브러리와 같은 기준(studio-pose-library-search)으로 맞춘다.
 * - 각 포즈 카드는 적용되는 포즈를 정면에서 본 SVG 실루엣 미니어처를 보여주고,
 *   카드 클릭 한 번으로 `onApplyPreset`이 호출된다(원클릭 적용).
 * - 즐겨찾기(핀)·최근 사용 목록은 localStorage에 방어적으로 저장된다.
 * - 팀 공유: 즐겨찾기 컬렉션을 JSON 파일로 내보내기/가져오기(StudioWebtoonPoseFavoritesShare).
 *
 * VRM 포저가 이 그리드를 그대로 쓰고, 데생 인형 포저는 통합 포즈 라이브러리
 * (StudioMannequinPoserPoseSection)가 실루엣·공유 부품만 가져다 쓴다. 적용 방식(마네킹/VRM)은
 * 호출자가 `onApplyPreset`으로 주입하므로 이 컴포넌트는 렌더링에만 집중한다.
 *
 * 맨 위 지시문은 React Compiler가 번역 결과를 `t`에만 묶어 기억하지 못하게 한다. 켜 두면 늦게 도착한 기계 번역이
 * 화면에 닿지 않는다.
 */

import { Download, MousePointerClick, Pin, Search, Compass, Upload, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { useT } from "@/shared/lib/i18n";
import { ensureStudioScene3dStatusI18n } from "../studio-scene3d-status-i18n";

import {
  StudioSectionHeader,
  StudioToggleChip,
} from "../studio-panel-ui";
import {
  ADVANCED_WEBTOON_POSES,
  WEBTOON_POSE_CATEGORY_META,
  WEBTOON_POSE_FIGURE_META,
  WEBTOON_POSE_GENDER_META,
  filterWebtoonPosePresets,
  getWebtoonPosePresetById,
  type CharacterFullBodyPosePreset,
  type CharacterPoseCategory,
  type WebtoonPoseFigureCount,
  type WebtoonPoseGender,
  type WebtoonPosePresetFilter,
} from "./studio-3d-advanced-poses-library";
import {
  buildStudioWebtoonPoseSearchIndex,
  matchesStudioPoseSearch,
  studioWebtoonPoseDisplayName as displayName,
} from "./studio-pose-library-search";
import {
  buildWebtoonPoseShareFileName,
  parseWebtoonPoseSharePayload,
  serializeWebtoonPoseSharePayload,
} from "./studio-webtoon-pose-share";
import {
  studioWebtoonPoseCategoryKey,
  studioWebtoonPoseFigureKey,
  studioWebtoonPoseGenderKey,
  studioWebtoonPoseNameKey,
} from "./studio-webtoon-pose-grid-i18n";
import {
  readWebtoonPosePresetFavorites,
  readWebtoonPosePresetRecent,
  recordWebtoonPosePresetRecent,
  toggleWebtoonPosePresetFavorite,
  writeWebtoonPosePresetFavorites,
} from "./studio-webtoon-pose-preset-storage";
import { StudioWebtoonPoseSilhouette } from "./StudioWebtoonPoseSilhouette";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import type { ReactElement } from "react";

ensureStudioScene3dStatusI18n();

export interface StudioWebtoonPosePresetGridProps {
  /** 포즈 카드 클릭(원클릭 적용) 시 호출. preset id를 전달한다. */
  readonly onApplyPreset: (presetId: string) => void;
  /** 적용 버튼 비활성화 여부 (예: 씬이 준비되지 않았을 때). */
  readonly applyDisabled?: boolean;
}

type CategoryFilter = CharacterPoseCategory | "all";
type GenderFilter = WebtoonPoseGender | "all";
type FiguresFilter = WebtoonPoseFigureCount | "all";

/** 프리셋별 검색 색인 — 통합 라이브러리와 같은 기준을 쓰도록 한 번만 만든다. */
const SEARCH_INDEX_BY_ID = new Map(
  ADVANCED_WEBTOON_POSES.map((preset) => [preset.id, buildStudioWebtoonPoseSearchIndex(preset)] as const),
);

type Translate = ReturnType<typeof useT>;

/** 화면에 보이는 짧은 이름. */
function shownName(t: Translate, preset: CharacterFullBodyPosePreset): string {
  return t(studioWebtoonPoseNameKey(preset.id), displayName(preset.name));
}

/** 읽어 주는 이름. 한국어 화면에서는 영어까지 적힌 원래 이름을 그대로 읽는다. */
function spokenName(t: Translate, preset: CharacterFullBodyPosePreset): string {
  const name = shownName(t, preset);
  return name === displayName(preset.name) ? preset.name : name;
}

function PresetCard({
  preset,
  pinned,
  disabled,
  onApply,
  onTogglePin,
}: {
  preset: CharacterFullBodyPosePreset;
  pinned: boolean;
  disabled: boolean;
  onApply: (presetId: string) => void;
  onTogglePin: (presetId: string) => void;
}): ReactElement {
  const t = useT();
  const name = shownName(t, preset);
  const fullName = spokenName(t, preset);
  return (
    <div
      className={cn(
        "group relative flex flex-col rounded-xl border p-1.5 transition-colors",
        pinned
          ? "border-accent/50 bg-accent-soft/25"
          : "border-line bg-card/45 hover:border-accent/40 hover:bg-raised",
      )}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => onApply(preset.id)}
        title={t("studio.webtoonPoseGrid.applyHint", { name: fullName })}
        aria-label={t("studio.webtoonPoseGrid.apply", { name: fullName })}
        className="flex w-full flex-col rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
      >
        <StudioWebtoonPoseSilhouette preset={preset} label={t("studio.webtoonPoseGrid.silhouette", { name })} />
        <span className="mt-1 block truncate text-xs font-bold text-fg" title={fullName}>
          {name}
        </span>
        <span className="block text-xs text-fg-3">
          {t(studioWebtoonPoseCategoryKey(preset.category))} · {t(studioWebtoonPoseFigureKey(preset.figures))}
        </span>
      </button>
      <button
        type="button"
        onClick={() => onTogglePin(preset.id)}
        aria-pressed={pinned}
        aria-label={t(pinned ? "studio.webtoonPoseGrid.unpin" : "studio.webtoonPoseGrid.pin", { name })}
        title={t(pinned ? "studio.webtoonPoseGrid.unpinHint" : "studio.webtoonPoseGrid.pinHint")}
        className={cn(
          // 터치에서는 44px 누름 영역을 준다(카드 모서리에 겹쳐도 실루엣 클릭과 겹치지 않는다).
          "absolute right-1 top-1 grid size-7 place-items-center rounded-md transition-colors pointer-coarse:size-11",
          pinned
            ? "text-accent hover:bg-accent-soft"
            : "text-fg-3 opacity-0 hover:bg-raised hover:text-fg focus-visible:opacity-100",
          // 터치 기기에는 hover가 없어 항상 보이게 한다.
          "group-hover:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        <Pin size={13} aria-hidden className={pinned ? "fill-accent" : undefined} />
      </button>
    </div>
  );
}

/**
 * 웹툰 포즈 즐겨찾기 팀 공유(JSON 내보내기·가져오기). 이 그리드와 통합 포즈 라이브러리가
 * 같은 부품을 쓴다. 결과 문구는 onMessage로 넘겨 호출자가 자기 상태 줄에 보여 준다.
 */
export function StudioWebtoonPoseFavoritesShare({
  favorites,
  onFavoritesChange,
  onMessage,
  scope = "scopeFavorites",
}: {
  readonly favorites: readonly string[];
  readonly onFavoritesChange: (next: string[]) => void;
  readonly onMessage: (message: string) => void;
  /** 단추가 읽어 주는 묶음 이름. 데생 인형 포저처럼 출처가 섞인 곳에서는 "웹툰 즐겨찾기"로 좁힌다. */
  readonly scope?: "scopeFavorites" | "scopeWebtoon";
}): ReactElement {
  const t = useT();
  const scopeName = t(`studio.webtoonPoseGrid.${scope}`);
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleExportShare = () => {
    try {
      const json = serializeWebtoonPoseSharePayload({
        presetIds: favorites.length > 0 ? [...favorites] : ADVANCED_WEBTOON_POSES.map((p) => p.id),
        favoriteIds: [...favorites],
      });
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = buildWebtoonPoseShareFileName();
      anchor.click();
      URL.revokeObjectURL(url);
      onMessage(
        favorites.length > 0
          ? t("studio.webtoonPoseGrid.exportedFavorites", { count: favorites.length })
          : t("studio.webtoonPoseGrid.exportedAll"),
      );
    } catch {
      onMessage(t("studio.scene3dStatus.posePresetGrid.exportFailed", "내보내기에 실패했어요. 다시 시도해 주세요."));
    }
  };

  const handleImportShareFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      const payload = parseWebtoonPoseSharePayload(loadEvent.target?.result);
      if (!payload) {
        onMessage(t("studio.webtoonPoseGrid.importUnreadable"));
        return;
      }
      const merged = [...payload.favoriteIds];
      for (const id of favorites) {
        if (!merged.includes(id)) merged.push(id);
      }
      if (writeWebtoonPosePresetFavorites(merged)) onFavoritesChange(merged);
      onMessage(t("studio.webtoonPoseGrid.imported", {
        presets: payload.presetIds.length, favorites: payload.favoriteIds.length,
      }));
    };
    reader.onerror = () => {
      onMessage(t("studio.scene3dStatus.posePresetGrid.fileReadFailed", "파일을 읽지 못했어요. 다시 시도해 주세요."));
    };
    reader.readAsText(file);
  };

  return (
    <div className="flex gap-1">
      <button
        type="button"
        onClick={handleExportShare}
        className={buttonClass({ size: "sm", variant: "quiet", className: "gap-1 text-xs" })}
        title={t("studio.webtoonPoseGrid.exportHint", { scope: scopeName })}
        aria-label={t("studio.webtoonPoseGrid.exportLabel", { scope: scopeName })}
      >
        <Download size={13} aria-hidden /> {t("studio.webtoonPoseGrid.export")}
      </button>
      <button
        type="button"
        onClick={() => importInputRef.current?.click()}
        className={buttonClass({ size: "sm", variant: "quiet", className: "gap-1 text-xs" })}
        title={t("studio.webtoonPoseGrid.importHint")}
        aria-label={t("studio.webtoonPoseGrid.importLabel", { scope: scopeName })}
      >
        <Upload size={13} aria-hidden /> {t("studio.webtoonPoseGrid.import")}
      </button>
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label={t("studio.webtoonPoseGrid.importFile")}
        onChange={handleImportShareFile}
      />
    </div>
  );
}

export function StudioWebtoonPosePresetGrid({
  onApplyPreset,
  applyDisabled = false,
}: StudioWebtoonPosePresetGridProps): ReactElement {
  const t = useT();
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [gender, setGender] = useState<GenderFilter>("all");
  const [figures, setFigures] = useState<FiguresFilter>("all");
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState<string[]>(() => readWebtoonPosePresetFavorites());
  const [recent, setRecent] = useState<string[]>(() => readWebtoonPosePresetRecent());
  const [shareMessage, setShareMessage] = useState<string | null>(null);

  const isDefaultFilter = category === "all" && gender === "all" && figures === "all" && query.trim() === "";

  const filter: WebtoonPosePresetFilter = { category, gender, figures };
  // 검색어는 통합 포즈 라이브러리와 같은 기준(한 글자 낱말 정확 일치·동의어)으로 거르고, 화면에 보이는 이름으로도 찾는다.
  const filtered = filterWebtoonPosePresets(filter).filter((preset) =>
    matchesStudioPoseSearch(
      SEARCH_INDEX_BY_ID.get(preset.id) ?? buildStudioWebtoonPoseSearchIndex(preset),
      query,
    ) || shownName(t, preset).toLowerCase().includes(query.trim().toLowerCase()),
  );

  const favoritePresets = useMemo(
    () =>
      favorites
        .map((id) => getWebtoonPosePresetById(id))
        .filter((preset): preset is CharacterFullBodyPosePreset => preset !== undefined),
    [favorites],
  );

  const recentPresets = useMemo(
    () =>
      recent
        .map((id) => getWebtoonPosePresetById(id))
        .filter((preset): preset is CharacterFullBodyPosePreset => preset !== undefined),
    [recent],
  );

  const pinnedSet = useMemo(() => new Set(favorites), [favorites]);

  const handleApply = (presetId: string) => {
    onApplyPreset(presetId);
    setRecent(recordWebtoonPosePresetRecent(presetId));
  };

  const handleTogglePin = (presetId: string) => {
    setFavorites(toggleWebtoonPosePresetFavorite(presetId));
  };

  return (
    <div className="space-y-3">
      <StudioSectionHeader
        title={t("studio.webtoonPoseGrid.title")}
        action={
          <StudioWebtoonPoseFavoritesShare
            favorites={favorites}
            onFavoritesChange={setFavorites}
            onMessage={setShareMessage}
          />
        }
      />

      {shareMessage ? (
        <p role="status" aria-live="polite" className="rounded-lg border border-line bg-card/60 px-2 py-1.5 text-xs text-fg-2">
          {shareMessage}
        </p>
      ) : null}

      {/* 한 줄 목적 설명: 처음 보는 사용자도 10초 안에 이해한다. 좁은 패널에서 머리글 버튼과
          설명이 한 줄을 다투지 않도록 설명은 머리글 아래 전체 폭에 둔다. 실루엣은 실제 관절 각도로 그린다.
          영문 병기는 두지 않는다 — 언어 전환은 앱 번역 계층의 일이다. */}
      <p className="flex items-start gap-1.5 text-xs leading-relaxed text-fg-3">
        <MousePointerClick size={13} aria-hidden className="mt-0.5 shrink-0 text-accent" />
        <span>{t("studio.webtoonPoseGrid.intro")}</span>
      </p>

      {/* 필터: 카테고리 × 성별 × 인원수 */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("studio.webtoonPoseGrid.category")}>
          <StudioToggleChip active={category === "all"} onClick={() => setCategory("all")}>
            {t(studioWebtoonPoseCategoryKey("all"))}
          </StudioToggleChip>
          {WEBTOON_POSE_CATEGORY_META.map((meta) => (
            <StudioToggleChip
              key={meta.id}
              active={category === meta.id}
              onClick={() => setCategory(meta.id)}
            >
              {t(studioWebtoonPoseCategoryKey(meta.id))}
            </StudioToggleChip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("studio.webtoonPoseGrid.genderFilter")}>
          <span className="mr-1 text-xs font-semibold text-fg-3">{t("studio.webtoonPoseGrid.gender")}</span>
          {WEBTOON_POSE_GENDER_META.map((meta) => (
            <StudioToggleChip
              key={meta.id}
              active={gender === meta.id}
              onClick={() => setGender(meta.id)}
            >
              {t(studioWebtoonPoseGenderKey(meta.id))}
            </StudioToggleChip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("studio.webtoonPoseGrid.figureFilter")}>
          <span className="mr-1 text-xs font-semibold text-fg-3">{t("studio.webtoonPoseGrid.figure")}</span>
          {WEBTOON_POSE_FIGURE_META.map((meta) => (
            <StudioToggleChip
              key={String(meta.id)}
              active={figures === meta.id}
              onClick={() => setFigures(meta.id)}
            >
              {t(studioWebtoonPoseFigureKey(meta.id))}
            </StudioToggleChip>
          ))}
        </div>
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-fg-3" aria-hidden />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value.slice(0, 200))}
            placeholder={t("studio.webtoonPoseGrid.searchPlaceholder")}
            aria-label={t("studio.webtoonPoseGrid.search")}
            className="w-full rounded-lg border border-line bg-card py-1 pl-7 pr-7 text-xs placeholder:text-fg-3 outline-none transition-colors focus:border-accent pointer-coarse:min-h-11 pointer-coarse:pr-11"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("studio.webtoonPoseGrid.clearSearch")}
              className="absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-fg-3 hover:bg-raised hover:text-fg pointer-coarse:size-10"
            >
              <X size={12} aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {/* 최근 사용 */}
      {isDefaultFilter && recentPresets.length > 0 ? (
        <section aria-label={t("studio.webtoonPoseGrid.recentRegion")}>
          <h4 className="mb-1.5 text-xs font-bold text-fg-2">{t("studio.webtoonPoseGrid.recent")}</h4>
          <div className="flex flex-wrap gap-1">
            {recentPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={applyDisabled}
                onClick={() => handleApply(preset.id)}
                title={t("studio.webtoonPoseGrid.applyHint", { name: spokenName(t, preset) })}
                className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-accent/40 bg-accent-soft/30 px-2.5 py-1 text-xs font-semibold text-fg-2 transition-colors hover:bg-accent-soft/60 disabled:opacity-50 pointer-coarse:min-h-11"
              >
                <span className="truncate">{shownName(t, preset)}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* 즐겨찾기 */}
      {isDefaultFilter && favoritePresets.length > 0 ? (
        <section aria-label={t("studio.webtoonPoseGrid.favoritesRegion")}>
          <h4 className="mb-1.5 flex items-center gap-1 text-xs font-bold text-fg-2">
            <Pin size={11} aria-hidden className="text-accent" /> {t("studio.webtoonPoseGrid.favorites")}
          </h4>
          <div className="grid grid-cols-2 gap-1.5 min-[420px]:grid-cols-3">
            {favoritePresets.map((preset) => (
              <PresetCard
                key={preset.id}
                preset={preset}
                pinned
                disabled={applyDisabled}
                onApply={handleApply}
                onTogglePin={handleTogglePin}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* 전체 그리드 */}
      <section aria-label={t("studio.webtoonPoseGrid.listRegion")}>
        <h4 className="mb-1.5 flex items-center gap-1 text-xs font-bold text-fg-2">
          <Compass size={11} aria-hidden className="text-accent" />
          {t("studio.webtoonPoseGrid.all")}
          <span className="font-semibold text-fg-3">{t("studio.webtoonPoseGrid.allCount", { count: filtered.length })}</span>
        </h4>
        {filtered.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line/60 bg-card/30 px-3 py-5 text-center text-xs text-fg-3">
            {t("studio.scene3dStatus.posePresetGrid.noMatchingPoses", "조건에 맞는 포즈가 없어요. 필터나 검색어를 바꿔 보세요.")}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5 min-[420px]:grid-cols-3" role="group" aria-label={t("studio.webtoonPoseGrid.list")}>
            {filtered.map((preset) => (
              <PresetCard
                key={preset.id}
                preset={preset}
                pinned={pinnedSet.has(preset.id)}
                disabled={applyDisabled}
                onApply={handleApply}
                onTogglePin={handleTogglePin}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
