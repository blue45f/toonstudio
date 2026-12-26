"use no memo";
import { Box, Compass, Info, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import {
  STAGE_BLOCKOUT_PRIMITIVES,
  type StageBlockoutPrimitiveSpec,
} from "./studio-bg3d-camera-matrix";
import {
  STUDIO_STAGE_QUICK_PROP_CATALOG,
  type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import { StudioStageCatalogShelf } from "./StudioStageCatalogShelf";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { isStageSetLocation, planStageBundleLayout } from "./studio-stage-bundle-layout";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { captureStageBundleSelection, placedStageCatalogEntries } from "./studio-stage-catalog-selection";
import { buildStudioStageMcpRightsBomManifest } from "./studio-stage-continuity";
import {
  evaluateStudioStageMcpPackBudget,
  resolveGenreStarterBundleSpawnPlan,
  STUDIO_STAGE_CROSS_MCP_QUICK_CARDS,
  type StudioStageGenreStarterBundle,
  type StudioStageVerifiedMcpAssetEntry,
} from "./studio-stage-mcp-asset-packs";
import {
  QUICK_ROOM_TEMPLATES,
  type StudioUnifiedStageHostLike,
} from "./studio-unified-stage-inspector-types";

export interface StudioUnifiedStageBuildSectionProps {
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly onNotice: (message: string) => void;
  readonly onSpawnProp: (prop: StudioStageActorCatalogEntry) => Promise<boolean>;
  readonly onSpawnBundle: (label: string, models: readonly StageSpawnSpec[], isCurrent: () => boolean) => Promise<void>;
  readonly onOpenFilePicker: () => void;
}

/** 통합 3D 스테이지 1단계: 배경 공간 세트·가구 소품·장르 복합 번들·Tripo/Meshy 검증 에셋·실시간 예산 진단 섹션. */
export function StudioUnifiedStageBuildSection({
  h,
  busy,
  onNotice,
  onSpawnProp,
  onSpawnBundle,
  onOpenFilePicker,
}: StudioUnifiedStageBuildSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [includeExisting, setIncludeExisting] = useState(false);
  const profile = chooseStageAssetProfile(h);
  const placed = placedStageCatalogEntries(h);
  const mcpBudget = evaluateStudioStageMcpPackBudget(placed);
  const rightsBom = buildStudioStageMcpRightsBomManifest(placed);

  const placementPending = useRef(false);
  const handleSpawnMcpAsset = async (item: StudioStageVerifiedMcpAssetEntry) => {
    if (busy || placementPending.current) return;
    if (isStageSetLocation(item)) {
      const { isCurrent } = captureStageBundleSelection(h);
      return placeSet(bt(item.labelKo, item.labelEn), [item], isCurrent);
    }
    placementPending.current = true;
    try {
      await onSpawnProp(item);
    } finally {
      placementPending.current = false;
    }
  };

  const handleSpawnGenreBundle = async (bundle: StudioStageGenreStarterBundle) => {
    if (busy || placementPending.current) return;
    const selection = captureStageBundleSelection(h);
    const plan = resolveGenreStarterBundleSpawnPlan(bundle.id, includeExisting ? [] : selection.ids, profile);
    if (plan.length === 0) {
      onNotice(bt("이 묶음의 소재가 모두 있어요. 한 세트 더 놓으려면 ‘묶음에 이미 있는 소재도 추가’를 켜세요.",
        "All items are in the scene. Turn on “Include existing items when adding sets” to add another set."));
      return;
    }
    return placeSet(bt(bundle.labelKo, bundle.labelEn), plan, selection.isCurrent);
  };

  const placeSet = async (label: string, plan: readonly StudioStageVerifiedMcpAssetEntry[], isCurrent: () => boolean) => {
    placementPending.current = true;
    try {
      const models = planStageBundleLayout(plan);
      if (models.length !== plan.length) {
        onNotice(bt("빈자리를 확인하지 못해 묶음을 놓지 않았어요.", "Couldn’t place this set safely. The scene is unchanged."));
        return;
      }
      await onSpawnBundle(label, models, isCurrent);
    } catch {
      onNotice(bt("묶음을 불러오지 못했어요. 장면을 확인한 뒤 다시 골라 주세요.",
        "Couldn’t load the set. Check the scene and try again."));
    } finally {
      placementPending.current = false;
    }
  };

  const handleSpawnBlockoutPrimitive = (spec: StageBlockoutPrimitiveSpec) => {
    if (busy) return;
    if ((spec.overrideScale || spec.overridePosition || spec.overrideColor) && typeof h.addGeneratedParts === "function") {
      (h.addGeneratedParts as (factory: (count: number) => readonly Record<string, unknown>[]) => unknown)((count) => [{
        id: `prim-blockout-${spec.id}-${count + 1}`,
        kind: spec.schemaKind,
        name: bt(spec.labelKo, spec.labelEn),
        position: [...(spec.overridePosition ?? [0, 0.5, 0])],
        rotation: [0, 0, 0],
        scale: [...(spec.overrideScale ?? [1, 1, 1])],
        color: spec.overrideColor ?? "#9eb8d0",
      }]);
    } else if (typeof h.addPrimitive === "function") {
      (h.addPrimitive as (kind: string) => void)(spec.schemaKind);
    } else {
      return;
    }
    onNotice(bt(resolveJosa`기본 도형 “${spec.labelKo}”을(를) 3D 무대에 추가했어요.`, `Added primitive "${spec.labelEn}".`));
  };

  return (
    <div className="divide-y divide-line">
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-primitives-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-primitives-heading" className="inline-flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
            <Box size={13} className="text-accent" aria-hidden />
            {bt("기본 도형", "Basic shapes")}
          </h3>
          <span className="text-xs text-fg-3">{bt("구도 잡기", "Blockout")}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5" data-testid="unified-stage-primitive-palette">
          {STAGE_BLOCKOUT_PRIMITIVES.map((spec) => (
            <button
              key={spec.id}
              type="button"
              disabled={busy}
              data-testid={`unified-primitive-${spec.id}`}
              onClick={() => handleSpawnBlockoutPrimitive(spec)}
              className="min-h-11 rounded-lg border border-line bg-card px-2 py-1.5 text-center text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:bg-raised hover:text-fg disabled:opacity-45 [word-break:keep-all]"
            >
              {bt(spec.labelKo.split(" · ")[1] ?? spec.labelEn, spec.labelEn)}
            </button>
          ))}
        </div>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-rooms-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-rooms-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("배경 공간 세트 바로 놓기", "Quick Stage Environments")}
          </h3>
          <span className="text-xs text-fg-3">{bt("인물·소품 유지", "Keeps cast")}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_ROOM_TEMPLATES.map((room) => (
            <button
              key={room.id}
              type="button"
              disabled={busy}
              data-testid={`unified-room-preset-${room.id}`}
              onClick={() => {
                const created = h.addSceneTemplate?.(room.id);
                if (created) {
                  onNotice(
                    bt(
                      `“${room.ko}” 배경을 세팅했어요. 이제 2단계(캐릭터·포즈)에서 인물을 같은 공간에 올려보세요.`,
                      `Loaded "${room.en}". Switch to Step 2 to place characters in the same space.`,
                    ),
                  );
                }
              }}
              className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
            >
              <span className="text-xs font-semibold text-fg">{bt(room.ko, room.en)}</span>
              <span className="text-xs text-fg-3">{bt(room.metaKo, room.metaEn)}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-props-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-props-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("캐릭터 연동 가구·소품 추가", "Interactive Furniture & Props")}
          </h3>
          <span className="text-xs text-fg-3">{bt("바닥 스냅", "Floor snap")}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_STAGE_QUICK_PROP_CATALOG.map((prop) => (
            <button
              key={prop.id}
              type="button"
              disabled={busy}
              data-testid={`unified-prop-item-${prop.id}`}
              onClick={() => onSpawnProp(prop)}
              className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
            >
              <span className="text-xs font-semibold text-fg">{bt(prop.labelKo, prop.labelEn)}</span>
              <span className="text-xs text-fg-3">{bt(prop.badgeKo, prop.badgeEn)}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-mcp-packs-heading">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h3 id="unified-stage-mcp-packs-heading" className="inline-flex items-center gap-1 text-xs font-bold text-fg [word-break:keep-all]">
            <Compass size={13} className="text-accent" aria-hidden />
            {bt("공간과 소품", "Sets and props")}
          </h3>
          <span className="text-xs font-medium text-accent">{bt("Tripo · Meshy", "Tripo · Meshy")}</span>
        </div>
        <div className="mb-2 flex items-center gap-1.5">
          <p
            data-testid="unified-stage-mcp-budget-badge"
            aria-live="polite"
            className="flex-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium tabular-nums text-fg-2 [word-break:keep-all]"
          >
            {bt(mcpBudget.statusKo, mcpBudget.statusEn)}
          </p>
        </div>

        {rightsBom.uniqueAssetCount > 0 ? (
          <p
            data-testid="unified-stage-rights-bom-summary"
            className="mb-2 flex items-center gap-1.5 rounded-lg border border-accent/30 bg-accent-soft/45 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-fg [word-break:keep-all]"
          >
            <Info size={12} className="shrink-0 text-accent" aria-hidden />
            <span>{bt(rightsBom.summaryKo, rightsBom.summaryEn)}</span>
          </p>
        ) : null}

        <StudioStageCatalogShelf busy={busy} onItem={handleSpawnMcpAsset} onBundle={handleSpawnGenreBundle}
          profile={profile} placed={placed.map(entry => entry.id)} includeExisting={includeExisting} onIncludeExisting={setIncludeExisting} />
        <details data-testid="unified-stage-cross-mcp-guide" className="rounded-lg border border-line bg-card">
          <summary className="min-h-11 cursor-pointer px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
            {bt("Tripo와 Meshy로 소품 만들기", "Make props with Tripo and Meshy")}
          </summary>
          <div className="space-y-1.5 border-t border-line p-2.5">
            {STUDIO_STAGE_CROSS_MCP_QUICK_CARDS.map((card) => (
              <div key={card.id} className="rounded-md border border-line/70 bg-panel px-2.5 py-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-fg [word-break:keep-all]">
                    {bt(card.titleKo, card.titleEn)}
                  </span>
                  <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
                    {card.zeroCreditTagKo}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-fg-3 [word-break:keep-all]">{card.summaryKo}</p>
              </div>
            ))}
          </div>
        </details>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-import-heading">
        <h3 id="unified-stage-import-heading" className="mb-1.5 text-xs font-bold text-fg [word-break:keep-all]">
          {bt("외부 3D 배경·소품·VRM 파일 불러오기", "Import 3D Files (.GLB / .VRM / .SKP / .OBJ)")}
        </h3>
        <p className="mb-2.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {bt(
            "SketchUp(.skp), Blender(.glb/.obj/.fbx), 캐릭터(.vrm) 파일을 같은 3D 공간으로 바로 가져옵니다.",
            "Import SketchUp (.skp), Blender (.glb/.obj/.fbx), and VRM (.vrm) files directly into this stage.",
          )}
        </p>
        <button
          type="button"
          disabled={busy}
          data-testid="unified-stage-upload-btn"
          onClick={onOpenFilePicker}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors hover:border-accent/60 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
        >
          <Upload size={14} className="text-accent" aria-hidden />
          {bt("내 컴퓨터에서 3D 파일 선택", "Choose 3D / VRM File")}
        </button>
      </section>
    </div>
  );
}
