"use no memo";
import { Sparkles, Upload } from "lucide-react";
import { useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_STAGE_QUICK_PROP_CATALOG,
  type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import {
  evaluateStudioStageMcpPackBudget,
  STUDIO_STAGE_CROSS_MCP_QUICK_CARDS,
  STUDIO_STAGE_MESHY_PROP_PACK,
  STUDIO_STAGE_TRIPO_SET_PACK,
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
  readonly onSpawnProp: (prop: StudioStageActorCatalogEntry) => void;
  readonly onOpenFilePicker: () => void;
}

/** 통합 3D 스테이지 1단계: 배경 공간 세트·가구 소품·Tripo/Meshy 검증 에셋·실시간 예산 진단 섹션. */
export function StudioUnifiedStageBuildSection({
  h,
  busy,
  onNotice,
  onSpawnProp,
  onOpenFilePicker,
}: StudioUnifiedStageBuildSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [spawnedMcpIds, setSpawnedMcpIds] = useState<readonly string[]>([]);
  const mcpBudget = useMemo(() => evaluateStudioStageMcpPackBudget(spawnedMcpIds), [spawnedMcpIds]);

  const handleSpawnMcpAsset = (item: StudioStageVerifiedMcpAssetEntry) => {
    onSpawnProp(item);
    setSpawnedMcpIds((prev) => [...prev, item.id]);
    onNotice(
      bt(
        `“${item.labelKo}” 에셋을 스테이지 바닥(Y=0)에 배치했어요.`,
        `Placed "${item.labelEn}" onto the stage floor (Y=0).`,
      ),
    );
  };

  return (
    <div className="divide-y divide-line">
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-rooms-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-rooms-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("배경 공간 세트 바로 놓기", "Quick Stage Environments")}
          </h3>
          <span className="text-[11px] text-fg-3">{bt("인물·소품 유지", "Keeps cast")}</span>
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
              <span className="text-[11px] text-fg-3">{bt(room.metaKo, room.metaEn)}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-props-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-props-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("캐릭터 연동 가구·소품 추가", "Interactive Furniture & Props")}
          </h3>
          <span className="text-[11px] text-fg-3">{bt("바닥 스냅", "Floor snap")}</span>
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
              <span className="text-[11px] text-fg-3">{bt(prop.badgeKo, prop.badgeEn)}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-mcp-packs-heading">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h3 id="unified-stage-mcp-packs-heading" className="inline-flex items-center gap-1 text-xs font-bold text-fg [word-break:keep-all]">
            <Sparkles size={13} className="text-accent" aria-hidden />
            {bt("Tripo × Meshy 검증 3D 에셋 팩", "Tripo × Meshy Verified 3D Packs")}
          </h3>
          <span className="text-[11px] font-medium text-accent">{bt("GLBForge 100점", "100/100 Verified")}</span>
        </div>
        <p
          data-testid="unified-stage-mcp-budget-badge"
          aria-live="polite"
          className="mb-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[11px] font-medium tabular-nums text-fg-2 [word-break:keep-all]"
        >
          {bt(mcpBudget.statusKo, mcpBudget.statusEn)}
        </p>
        <div className="mb-2 grid grid-cols-2 gap-1.5" data-testid="unified-stage-tripo-pack-grid">
          {STUDIO_STAGE_TRIPO_SET_PACK.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              data-testid={`unified-tripo-item-${item.id}`}
              onClick={() => handleSpawnMcpAsset(item)}
              className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
            >
              <span className="text-xs font-semibold text-fg">{bt(item.labelKo, item.labelEn)}</span>
              <span className="text-[11px] text-fg-3">{bt(item.badgeKo, item.badgeEn)}</span>
            </button>
          ))}
        </div>
        <div className="mb-2.5 grid grid-cols-2 gap-1.5" data-testid="unified-stage-meshy-pack-grid">
          {STUDIO_STAGE_MESHY_PROP_PACK.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              data-testid={`unified-meshy-item-${item.id}`}
              onClick={() => handleSpawnMcpAsset(item)}
              className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
            >
              <span className="text-xs font-semibold text-fg">{bt(item.labelKo, item.labelEn)}</span>
              <span className="text-[11px] text-fg-3">{bt(item.badgeKo, item.badgeEn)}</span>
            </button>
          ))}
        </div>
        <details data-testid="unified-stage-cross-mcp-guide" className="rounded-lg border border-line bg-card">
          <summary className="min-h-11 cursor-pointer px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
            {bt("0크레딧 전처리 × 듀얼 3D 제작 레시피", "Zero-Credit Prep × Dual 3D Recipes")}
          </summary>
          <div className="space-y-1.5 border-t border-line p-2.5">
            {STUDIO_STAGE_CROSS_MCP_QUICK_CARDS.map((card) => (
              <div key={card.id} className="rounded-md border border-line/70 bg-panel px-2.5 py-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] font-semibold text-fg [word-break:keep-all]">
                    {bt(card.titleKo, card.titleEn)}
                  </span>
                  <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                    {card.zeroCreditTagKo}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-fg-3 [word-break:keep-all]">{card.summaryKo}</p>
              </div>
            ))}
          </div>
        </details>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-import-heading">
        <h3 id="unified-stage-import-heading" className="mb-1.5 text-xs font-bold text-fg [word-break:keep-all]">
          {bt("외부 3D 배경·소품·VRM 파일 불러오기", "Import 3D Files (.GLB / .VRM / .SKP / .OBJ)")}
        </h3>
        <p className="mb-2.5 text-[11px] leading-relaxed text-fg-3 [word-break:keep-all]">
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
