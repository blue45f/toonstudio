"use no memo";

// h는 참조를 유지한 채 선택·재질 묶음을 갱신하므로 내부 연결부까지 매 렌더에서 읽는다.
/**
 * StudioBg3dGlbTexturePaintMount — 표면 그리기 패널의 사이드바 마운트 (D4, 2026-10-23 프리미티브 위임 추가).
 *
 * 호스트 백(h)의 glbTexturePaint 묶음(useStudioBg3dGlbTexturePaintHost)을
 * 패널 props로 그대로 잇는 얇은 어댑터다. 선택된 커스텀 모델이 없으면 GLB 패널을
 * 그리지 않고, 표시는 모델 탭(BG_PANEL_TABS의 "models")에서만 한다 —
 * 다른 섹션과 같은 hideOnTab 계약을 따른다.
 * 프리미티브(도형) 표면 그리기는 StudioBg3dSurfacePaintMount 가 맡는다. 사이드바에는 이 마운트 한 줄만 있어,
 * 여기서 함께 그려 붙인다(선택한 첫 항목은 모델이거나 도형 하나뿐이라 둘이 동시에 보이지 않는다).
 *
 * 머리 모델 불러오기는 모델이 없을 때도 보인다: 얼굴을 그릴 모델을 골라
 * 장면에 불러오면(검증·저장·배치·선택은 파일 가져오기 경로가 맡는다) 그
 * 모델이 선택돼 표면 그리기 패널이 바로 열린다.
 */

import { useState } from "react";

import {
  STUDIO_BG3D_CONTROL_BUTTON as CONTROL_BUTTON,
  studioBg3dClassNames as cx,
} from "./studio-bg3d-editor-ui";
import { StudioBg3dGlbTexturePaintPanel } from "./StudioBg3dGlbTexturePaintPanel";
import { StudioBg3dMaterialPanel } from "./StudioBg3dMaterialPanel";
import type { StudioBg3dMaterialEditor } from "./useStudioBg3dMaterialEditor";
import type { StudioBg3dModelFacingEditor } from "./useStudioBg3dModelFacingEditor";
import { StudioBg3dModelFacingPanel } from "./StudioBg3dModelFacingPanel";
import { StudioBg3dSurfacePaintMount, type StudioBg3dSurfacePaintMountHost } from "./StudioBg3dSurfacePaintMount";
import {
  loadStudioBg3dModelLibraryModule,
  type Bg3dModelImportItem,
} from "./studio-bg3d-model-library-loader";
import {
  STUDIO_BG3D_HEAD_MODEL_GAP_NOTE,
  listStudioBg3dHeadPaintModels,
  resolveStudioBg3dHeadPaintModel,
} from "./studio-bg3d-head-paint-models";
import { loadStudioBg3dHeadPaintModel } from "./studio-bg3d-head-paint-model-loader";

import type { StudioBg3dGlbTexturePaintHostBag } from "./useStudioBg3dGlbTexturePaintHost";

export interface StudioBg3dGlbTexturePaintMountHost extends StudioBg3dSurfacePaintMountHost {
  readonly glbTexturePaint?: StudioBg3dGlbTexturePaintHostBag;
  readonly materialEditor?: StudioBg3dMaterialEditor;
  readonly modelFacingEditor?: StudioBg3dModelFacingEditor;
  readonly hideOnTab?: (tab: string) => boolean;
  /** 파일 가져오기 경로(검증·저장·장면 배치·선택). 없으면 머리 모델 불러오기는 안내만 한다. */
  readonly importMarketplaceModelFiles?: (
    files: readonly File[],
    rights: NonNullable<Bg3dModelImportItem["rights"]>,
  ) => Promise<boolean>;
}

export function StudioBg3dGlbTexturePaintMount({
  h,
}: {
  readonly h: StudioBg3dGlbTexturePaintMountHost;
}) {
  return (
    <>
      <StudioBg3dSurfacePaintMount h={h} />
      <StudioBg3dHeadPaintModelSection h={h} />
      {h.materialEditor ? <StudioBg3dMaterialPanel editor={h.materialEditor} hidden={h.hideOnTab?.("models") ?? false} /> : null}
      {h.modelFacingEditor ? <StudioBg3dModelFacingPanel editor={h.modelFacingEditor} hidden={(h.hideOnTab?.("models") ?? false) && (h.hideOnTab?.("shapes") ?? false)} /> : null}
      <StudioBg3dGlbModelPaintSection h={h} />
    </>
  );
}

function StudioBg3dHeadPaintModelSection({ h }: { readonly h: StudioBg3dGlbTexturePaintMountHost }) {
  const models = listStudioBg3dHeadPaintModels();
  const [selectedId, setSelectedId] = useState(models[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const hidden = h.hideOnTab ? h.hideOnTab("models") : false;
  const importer = h.importMarketplaceModelFiles;
  const selected = resolveStudioBg3dHeadPaintModel(selectedId);

  const handleLoad = async () => {
    if (!selected || !importer || loading) return;
    setLoading(true);
    setNotice(null);
    // 모델 라이브러리는 무거운 모듈이라 클릭 시점에 지연 로드한다 — 마운트의
    // 정적 그래프에 끌어오면 sparse worktree 테스트가 공개 에셋 없이 깨진다.
    const library = await loadStudioBg3dModelLibraryModule().catch(() => null);
    const ok = library
      ? await loadStudioBg3dHeadPaintModel(selected, {
          importModelFiles: importer,
          rights: library.DEFAULT_BG3D_MODEL_RIGHTS,
        })
      : false;
    setLoading(false);
    setNotice(
      ok
        ? `${selected.labelKo} 모델을 장면에 불러오고 선택했어요. 표면 그리기에서 바로 그릴 수 있어요.`
        : "머리 모델을 불러오지 못했어요. 다시 시도해 주세요.",
    );
  };

  return (
    <section hidden={hidden} className="border-t border-line pt-4" aria-label="머리 모델 불러오기">
      <h3 className="mb-2 text-sm font-bold text-fg">머리 모델 불러오기</h3>
      <p className="mb-2 text-xs leading-relaxed text-fg-3">
        얼굴을 그릴 모델을 골라 장면에 불러오세요. 불러온 모델이 선택되면 표면 그리기가 열려요.
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-bold text-fg-2">머리·얼굴 그리기용 모델</span>
        <select
          aria-label="머리·얼굴 그리기용 모델"
          value={selectedId}
          disabled={loading}
          onChange={(event) => {
            setSelectedId(event.target.value);
            setNotice(null);
          }}
          className="min-h-11 rounded-lg border border-line bg-field px-2 py-1 text-xs"
        >
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.labelKo}
              {model.skinned ? " · 캐릭터 스킨" : ""}
            </option>
          ))}
        </select>
      </label>
      {selected ? (
        <p className="mt-1 text-xs leading-relaxed text-fg-3">{selected.noteKo}</p>
      ) : null}
      <button
        type="button"
        disabled={loading || !importer || !selected}
        onClick={() => void handleLoad()}
        className={cx(CONTROL_BUTTON, "mt-2")}
      >
        {loading ? "머리 모델을 불러오는 중…" : "장면에 불러오기"}
      </button>
      {!importer ? (
        <p role="status" className="mt-1 text-xs leading-relaxed text-fg-3">
          이 화면에서는 머리 모델을 바로 불러올 수 없어요. 모델 보관함에서 가져온 뒤 선택해 주세요.
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-1 text-xs leading-relaxed text-fg-3">
          {notice}
        </p>
      ) : null}
      <p className="mt-2 text-xs leading-relaxed text-fg-3">
        {STUDIO_BG3D_HEAD_MODEL_GAP_NOTE}
      </p>
    </section>
  );
}

function StudioBg3dGlbModelPaintSection({ h }: { readonly h: StudioBg3dGlbTexturePaintMountHost }) {
  const paint = h.glbTexturePaint;
  if (!paint?.instance) return null;
  const hidden = h.hideOnTab ? h.hideOnTab("models") : false;
  return (
    <section hidden={hidden} className="border-t border-line pt-4" aria-label="GLB 텍스처 페인트">
      <h3 className="mb-2 text-sm font-bold text-fg">모델 표면 그리기 · GLB 텍스처</h3>
      <StudioBg3dGlbTexturePaintPanel
        instance={paint.instance}
        paintability={paint.paintability}
        paintActive={paint.paintActive}
        onPaintActiveChange={paint.onPaintActiveChange}
        brush={paint.brush}
        onBrushChange={paint.onBrushChange}
        activeTargetKey={paint.activeTargetKey}
        onActiveTargetChange={paint.onActiveTargetChange}
        onPaintChange={paint.onPaintChange}
        baseImageSource={paint.baseImageSource}
        baseImageSize={paint.baseImageSize}
      />
    </section>
  );
}
