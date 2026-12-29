import { Box, Camera, Check, ChevronDown, PenTool, UserRound } from "lucide-react";
import { useState } from "react";

import { STUDIO_3D_ACTION_LABELS, STUDIO_3D_STAGE_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import Link from "@/shared/navigation/router-link";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioBg3dAssetShelf", ko, en);

export type Bg3dShelfStageId = "build" | "pose" | "shot" | "ink";
type AssetShelfCategoryId = "rooms" | "props" | "characters" | "lighting";

export interface AssetShelfEntry {
  readonly id: string;
  readonly category: AssetShelfCategoryId;
  readonly specKo: string;
  readonly specEn: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly metaKo: string;
  readonly metaEn: string;
}

const STAGE_FLOW_STEPS: readonly {
  readonly id: Bg3dShelfStageId;
  readonly icon: typeof Box;
  readonly category: AssetShelfCategoryId;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "build", icon: Box, category: "rooms", ko: STUDIO_3D_STAGE_LABELS.build.fullKo, en: "1. Build Stage" },
  { id: "pose", icon: UserRound, category: "characters", ko: STUDIO_3D_STAGE_LABELS.pose.fullKo, en: "2. Character Pose" },
  { id: "shot", icon: Camera, category: "props", ko: STUDIO_3D_STAGE_LABELS.shot.fullKo, en: "3. Camera Shot" },
  { id: "ink", icon: PenTool, category: "lighting", ko: STUDIO_3D_STAGE_LABELS.ink.fullKo, en: "4. Ink & Bake" },
] as const;

const SHELF_CATEGORIES: readonly {
  readonly id: AssetShelfCategoryId;
  readonly image: string;
  readonly shortKo: string;
  readonly shortEn: string;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "rooms", image: "/brand/ink-tide/genres/classroom.webp", shortKo: "공간", shortEn: "Stage", ko: "공간 프리셋", en: "Stage Presets" },
  { id: "props", image: "/brand/ink-tide/objects/drawer.webp", shortKo: "소품", shortEn: "Props", ko: "가구·소품", en: "Props & Sets" },
  { id: "characters", image: "/brand/ink-tide/tools/pose.webp", shortKo: "캐릭터", shortEn: "Characters", ko: "캐릭터·포즈", en: "Characters & Poses" },
  { id: "lighting", image: "/brand/ink-tide/objects/theme.webp", shortKo: "조명", shortEn: "Lighting", ko: "조명·선화", en: "Lighting & Lineart" },
] as const;

const DCC_MODE_LINKS: readonly {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  readonly href: string;
}[] = [
  { id: "build", ko: "정밀 조립", en: "Precision Build", href: "/studio/3d/dcc/build" },
  { id: "model", ko: STUDIO_3D_ACTION_LABELS.precisionModeler, en: "Precision Modeler", href: "/studio/3d/dcc/model" },
  { id: "sculpt", ko: "스컬프트", en: "Sculpt", href: "/studio/3d/dcc/sculpt" },
  { id: "material", ko: "재질 편집", en: "Material", href: "/studio/3d/dcc/material" },
  { id: "cad", ko: "치수 도면", en: "Precision CAD", href: "/studio/3d/dcc/cad" },
  { id: "shot", ko: "카메라 연출", en: "Camera Shot", href: "/studio/3d/dcc/shot" },
  { id: "companion", ko: "보조기기 컴패니언", en: "Companion Pad", href: "/studio/companion/workspace" },
  { id: "storyworld", ko: "세계관·컬러", en: "Storyworld & Color", href: "/studio/storyworld" },
] as const;

const SHELF_ENTRIES: readonly AssetShelfEntry[] = [
  {
    id: "room-classroom",
    category: "rooms",
    specKo: "2점 투시 · 벽 자동 숨김",
    specEn: "2-point · Auto-hide walls",
    titleKo: "학교 교실·복도 모듈",
    titleEn: "Classroom & Hallway Set",
    metaKo: "2점 투시 · 가림 벽면 자동 투명화",
    metaEn: "2-point perspective · auto-hide occluding walls",
  },
  {
    id: "room-alley",
    category: "rooms",
    specKo: "야간 · 빗길 반사",
    specEn: "Night · Wet reflection",
    titleKo: "야간 골목길·상점가",
    titleEn: "Night Alley & Storefronts",
    metaKo: "빗길 반사 · 네온 간판 분리 레이어",
    metaEn: "Wet road reflections · layered signage",
  },
  {
    id: "room-office",
    category: "rooms",
    specKo: "격자 스냅",
    specEn: "Snap grid",
    titleKo: "현대 오피스·회의실",
    titleEn: "Modern Office & Boardroom",
    metaKo: "파티션·데스크 격자 스냅 지원",
    metaEn: "Modular desks & partition snap grid",
  },
  {
    id: "prop-desk",
    category: "props",
    specKo: "바닥 스냅",
    specEn: "Floor snap",
    titleKo: "책상, 의자, 모니터 세트",
    titleEn: "Desk, Chair & Monitor Kit",
    metaKo: "바닥 충돌 스냅 · 원근 자동 정렬",
    metaEn: "Floor collision snap & perspective align",
  },
  {
    id: "prop-cafe",
    category: "props",
    specKo: "선화에 맞춤",
    specEn: "Clean lineart",
    titleKo: "카페 테이블·식기 소품",
    titleEn: "Cafe Table & Tableware Props",
    metaKo: "외곽선 두께를 따로 뽑기 좋음",
    metaEn: "Optimized for clean contour lineart",
  },
  {
    id: "char-turnaround",
    category: "characters",
    specKo: "24관절 포즈",
    specEn: "24-joint rig",
    titleKo: "기본 체형 더미·포즈 릭",
    titleEn: "Body Mannequin & 24-Joint Rig",
    metaKo: "관절 기즈모 · 카메라 시선 고정",
    metaEn: "IK joint gizmos & camera gaze lock",
  },
  {
    id: "char-duo",
    category: "characters",
    specKo: "신장비 가이드",
    specEn: "Height ratio",
    titleKo: "대화 투샷 구도 가이드",
    titleEn: "Two-Shot Dialogue Framing",
    metaKo: "등신대·신장비 자동 비교 가이드",
    metaEn: "Automatic character height-ratio guide",
  },
  {
    id: "light-sunset",
    category: "lighting",
    specKo: "선화 분할 비교",
    specEn: "Split-wipe lineart",
    titleKo: "노을 역광 + 외곽선 추출",
    titleEn: "Sunset Rim Light & Lineart",
    metaKo: "툰 음영 · 그림자/선화 분리 패스",
    metaEn: "Toon shading with separated shadow & ink passes",
  },
  {
    id: "light-cc0",
    category: "lighting",
    specKo: "상업 무료 (CC0)",
    specEn: "Commercial free (CC0)",
    titleKo: "상업 무료 표면 재질(CC0)",
    titleEn: "Commercial Free Materials (CC0)",
    metaKo: "출처와 이용 조건을 확인하고 현재 장면에 적용",
    metaEn: "Verify source terms and apply to current scene",
  },
] as const;

export interface StudioBg3dAssetShelfProps {
  readonly onClose: () => void;
  readonly activeStage?: Bg3dShelfStageId;
  readonly onSelectStage?: (stage: Bg3dShelfStageId) => void;
  readonly placedAssetIds?: readonly string[];
  readonly pendingAssetId?: string | null;
  readonly placementNotice?: string | null;
  readonly onInsertAsset?: (entry: AssetShelfEntry) => void;
  readonly onBakeToManuscriptCut?: () => void;
}

export function StudioBg3dAssetShelf({
  onClose,
  activeStage: controlledStage,
  onSelectStage,
  placedAssetIds = [],
  pendingAssetId,
  placementNotice,
  onInsertAsset,
  onBakeToManuscriptCut,
}: StudioBg3dAssetShelfProps) {
  useBilingualI18nRevision();
  const [internalStage, setInternalStage] = useState<Bg3dShelfStageId>("build");
  const [category, setCategory] = useState<AssetShelfCategoryId>("rooms");
  const shelfNotice = placementNotice ?? (!onInsertAsset
    ? bi("이 장면에서는 소재를 배치할 수 없어요.", "Placement is unavailable for this scene.") : null);

  const activeStage = controlledStage ?? internalStage;
  const items = SHELF_ENTRIES.filter((entry) => entry.category === category);

  const handleStageSelect = (step: (typeof STAGE_FLOW_STEPS)[number]) => {
    setInternalStage(step.id);
    setCategory(step.category);
    onSelectStage?.(step.id);
  };

  return (
    <section
      aria-label={bi("3D 소재함", "3D Asset Shelf")}
      data-testid="studio-bg3d-asset-shelf"
      className="max-h-[min(44dvh,32rem)] shrink-0 overflow-y-auto overscroll-contain border-b border-line bg-panel p-2 [word-break:keep-all] sm:px-3.5"
    >
      <div role="group" aria-label={bi("소재 종류", "Asset category")} className="grid grid-cols-4 gap-1 sm:gap-2">
        {SHELF_CATEGORIES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={category === item.id}
            aria-label={bi(item.ko, item.en)}
            onClick={() => setCategory(item.id)}
            className="inline-flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-line bg-card px-1 py-1 text-xs font-semibold text-fg-2 hover:border-line-strong aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent sm:flex-row sm:gap-2"
          >
            <img width={36} height={32} decoding="async" src={item.image} alt="" className="h-8 w-9 rounded object-cover" />
            <span className="sm:hidden">{bi(item.shortKo, item.shortEn)}</span>
            <span className="hidden sm:inline">{bi(item.ko, item.en)}</span>
          </button>
        ))}
      </div>

      {shelfNotice ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="studio-bg3d-asset-shelf-status"
          className="mt-2 rounded-lg border border-accent/35 bg-accent-soft px-3 py-1.5 text-xs font-medium text-accent"
        >
          {shelfNotice}
        </p>
      ) : null}

      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((entry) => {
          const pending = entry.id === pendingAssetId;
          const placed = placedAssetIds.includes(entry.id);
          return (
            <button
              key={entry.id}
              type="button"
              data-testid={`studio-bg3d-shelf-item-${entry.id}`}
              aria-pressed={placed}
              aria-busy={pending}
              disabled={!onInsertAsset || Boolean(pendingAssetId)}
              onClick={() => onInsertAsset?.(entry)}
              className={cn(
                "group flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed aria-busy:border-accent [word-break:keep-all]",
                placed
                  ? "border-accent bg-accent-soft/45 shadow-[inset_2px_0_0_var(--color-accent)]"
                  : "border-line bg-card hover:border-accent/55 hover:bg-raised",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="mb-0.5 hidden rounded bg-panel px-1.5 py-0.5 text-xs font-medium text-accent xl:inline-block">
                  {bi(entry.specKo, entry.specEn)}
                </span>
                <span className="block text-sm font-semibold text-fg group-hover:text-accent">
                  {bi(entry.titleKo, entry.titleEn)}
                </span>
                <span className="block text-xs text-fg-2">
                  {bi(entry.metaKo, entry.metaEn)}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent">
                {!pending && placed ? <Check size={12} aria-hidden="true" /> : null}
                {pending ? bi("배치 중", "Placing") : placed ? bi("배치됨", "Placed") : bi("씬에 배치", "Place")}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
        <div
          role="group"
          aria-label={bi("3D 세트·선화 4단계 모드 전환", "4-stage 3D set to lineart mode switch")}
          className="flex flex-wrap items-center gap-1.5"
        >
          {STAGE_FLOW_STEPS.map((step) => {
            const Icon = step.icon;
            const active = activeStage === step.id;
            return (
              <button
                key={step.id}
                type="button"
                aria-pressed={active}
                data-testid={`studio-bg3d-stage-step-${step.id}`}
                onClick={() => handleStageSelect(step)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent shadow-[inset_2px_0_0_var(--color-accent)]"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                <Icon size={13} aria-hidden="true" />
                {bi(step.ko, step.en)}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="studio-bg3d-bake-to-panel-cta"
            onClick={onBakeToManuscriptCut}
            disabled={!onBakeToManuscriptCut || Boolean(pendingAssetId)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-2 [word-break:keep-all]"
          >
            <PenTool size={14} aria-hidden="true" />
            {bi("현재 컷에 바로 굽기", "Bake to current cut")}
          </button>
        </div>
      </div>

      <nav
        aria-label={bi("정밀 3D 모델러 및 보조 작업실", "Precision 3D modeler and companion modes")}
        data-testid="studio-bg3d-dcc-mode-bar"
        className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5"
      >
        <span className="mr-1 text-xs font-medium text-fg-3">
          {bi("다른 작업실", "Other workspaces")}
        </span>
        {DCC_MODE_LINKS.map((mode) => (
          <Link
            key={mode.id}
            href={mode.href}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/55 hover:text-accent"
          >
            {bi(mode.ko, mode.en)}
          </Link>
        ))}
      </nav>
      <button
        type="button"
        onClick={(event) => {
          const host = event.currentTarget.closest("[data-bg3d-professional-workspace]");
          onClose();
          host?.querySelector<HTMLElement>("[data-bg3d-shelf-toggle]")?.focus();
        }}
        className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:text-fg"
      >
        <ChevronDown size={14} aria-hidden className="rotate-180" />
        {bi("소재함 접기", "Close assets")}
      </button>
    </section>
  );
}
