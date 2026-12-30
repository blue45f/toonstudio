"use no memo";

import type { StudioStagePreviewSurface } from "./StudioStageScenePreview";
import { ArrowRight, CircleUserRound, Upload, UserPlus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { type StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { webtoonStageModel, type WebtoonStageCast } from "./studio-stage-webtoon-scenes";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { StudioBg3dAssistantScenePicker } from "./StudioBg3dAssistantScenePicker";
import { Bg3dCharacterEditorLink } from "./Bg3dCharacterHandoffNotice";
import { StudioSafeRouterLink } from "../scene-3d/viewport-ui/StudioSafeRouterLink";
import { getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { useStudioBg3dLocationChange } from "./useStudioBg3dLocationChange";
import { describeStudioBg3dEnvironmentUse, orderStudioBg3dEnvironmentCards } from "./studio-bg3d-environment-display";
import { type StudioBg3dSceneChoice } from "./studio-bg3d-assistant-location";
import { STUDIO_STAGE_QUICK_PROP_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { type StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { Bg3dLayoutFlag } from "./StudioBg3dLayoutFlags";
import { StudioStageCastShelf, StudioStagePageCast } from "./StudioStageCastShelf";
import { StudioWebtoonStageLibrary } from "./StudioWebtoonStageLibrary";
import { StudioStageAssistantLibrary } from "./StudioStageAssistantLibrary";
import type { StageGenreChoice } from "./studio-stage-genre";
import { StudioStagePrivateAssets } from "./StudioStagePrivateAssets";
import type { AddStudioStageModels } from "./StudioStageCatalogPlacement";
import { AssetCard, GoalPicker, type StudioBg3dAssistantAssetItem as AssistantAsset } from "./StudioBg3dSceneAssistantChrome";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function SceneAssistantChooseStep({
  h, preview, onAddModels, cast, onCastChange, genre, onGenreChange, goal, showGoals, roomPicker,
  selectedSceneId, assets, busy, replacesScene, canSpawnStageCatalog,
  onGoalChange, onSceneSelect, onAssetAdd, onArrange, onBrowsePlaces,
  onStageCatalogSpawn, onSpawnDialogueDuo, onOpenProfessional,
}: {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly onAddModels: AddStudioStageModels;
  readonly preview: StudioStagePreviewSurface | null;
  readonly genre: StageGenreChoice | null;
  readonly onGenreChange: (next: StageGenreChoice | null) => void;
  readonly cast: WebtoonStageCast | null;
  readonly onCastChange: (next: WebtoonStageCast | null) => void;
  readonly goal: StudioBg3dAssistantGoal;
  readonly showGoals: boolean;
  readonly roomPicker: ReactNode;
  readonly selectedSceneId: string | null;
  readonly assets: readonly AssistantAsset[];
  readonly busy: boolean;
  readonly replacesScene: boolean;
  readonly canSpawnStageCatalog: boolean;
  readonly onGoalChange: (goal: StudioBg3dAssistantGoal) => void;
  readonly onSceneSelect: (preset: StudioBg3dSceneChoice) => void;
  readonly onArrange: (first: boolean) => void;
  readonly onBrowsePlaces: () => void;
  readonly onAssetAdd: (asset: AssistantAsset, replace?: () => Promise<boolean>) => void;
  readonly onStageCatalogSpawn: (entry: StudioStageActorCatalogEntry) => void;
  readonly onSpawnDialogueDuo: () => void;
  readonly onOpenProfessional: () => void;
}) {
  const bt = useBilingual("StudioBg3dSceneAssistantIllustration");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(8);
  const places = useRef<HTMLElement>(null);
  const change = useStudioBg3dLocationChange(h.locationChange, busy, onArrange, h.initialLocation);
  const available = change.fitting && goal === "background" ? assets.filter(asset => change.fits(asset.id)) : assets;
  const terms = query.trim().normalize("NFKC").toLowerCase().split(/\s+/u).filter(Boolean);
  const matches = goal === "background" && terms.length ? available.filter(asset => {
    const entry = getStudioBg3dEnvironmentAsset(asset.id);
    const text = [
      asset.name, entry?.description, describeStudioBg3dEnvironmentUse(asset, bt),
      entry?.detailCamera?.subject.ko, entry?.detailCamera?.subject.en, ...(entry?.tags ?? []),
    ]
      .join(" ").normalize("NFKC").toLowerCase();
    return terms.every(term => text.includes(term));
  }) : available;
  return (
    <div className="scene-assistant__step-body" data-step="choose">
      {showGoals && <GoalPicker goal={goal} onChange={next => { if (next !== goal) change.cancel(); onGoalChange(next); }} />}
      {roomPicker}
      <StudioStageAssistantLibrary key={goal} h={h} goal={goal} genre={genre} onGenreChange={onGenreChange} busy={busy || change.pending}
        preview={preview} onBrowse={() => { change.cancel(); onBrowsePlaces(); }} onAdd={onAddModels} onFilePlaced={() => onArrange(true)}>
        {goal === "background" && assets.length > 0 && (h.initialLocation || h.locationChange?.keepLinkedActor) ? (
          <div className="scene-assistant__section-title compact" data-has-action="true">
            <h4>{bt("장소", "Location")}</h4><Bg3dLayoutFlag flag="locationBrowser" />
            <button type="button" data-stage-location-browser="" className="flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg hover:bg-raised"
              onClick={() => {
                onBrowsePlaces();
                places.current?.focus({ preventScroll: true });
                places.current?.scrollIntoView?.({ block: "start" });
              }}>
              {bt("장소 찾기", "Find a location")}<ArrowRight size={14} aria-hidden />
            </button>
          </div>
        ) : null}
        {goal === "character" && <StudioStagePageCast h={h} busy={busy || change.pending} onArrange={() => onArrange(true)} />}
        <StudioWebtoonStageLibrary preview={preview} h={h} busy={busy || change.pending} goal={goal} genre={genre}
          onAdd={onAddModels} cast={cast} onCastChange={onCastChange} />

        {goal === "background" && <StudioBg3dAssistantScenePicker selectedTemplateId={selectedSceneId}
          busy={busy || change.pending} hasScene={replacesScene} onSelect={onSceneSelect} />}
        {goal === "background" && assets.length > 0 ? (
          <section ref={places} tabIndex={-1} aria-labelledby="scene-assistant-env-assets-title">
            <div className="scene-assistant__section-title">
              <h4 id="scene-assistant-env-assets-title">준비된 3D 환경 모델</h4>
            </div>
            {change.controls}
            <input type="search" aria-label={bt("배경 모델 검색", "Search environment models")}
              placeholder={bt("장소나 소품 검색", "Search by location or prop")} value={query}
              className="mb-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg"
              onChange={event => { setQuery(event.target.value); setVisibleCount(8); }} />
            <div className="scene-assistant__asset-grid" data-testid="scene-assistant-env-asset-grid">
              {orderStudioBg3dEnvironmentCards(matches).slice(0, visibleCount).map((asset) => (
                <AssetCard key={asset.id} asset={asset} replacing={change.active} fitting={change.fitting}
                  disabled={busy || change.disabled(asset.id)}
                  onAdd={change.active || change.fitting ? item => { void change.select(item.id, item.name); } : onAssetAdd} />
              ))}
            </div>
            {matches.length === 0 && <p role="status">{change.fitting
              ? bt("맞는 장소가 없어요. 다른 검색어나 ‘직접 놓기’를 이용해 주세요.", "No matches. Try another term or Place manually.")
              : bt("검색한 배경이 없어요.", "No matching environments.")}</p>}
            {matches.length > visibleCount && <button type="button"
              className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg"
              onClick={() => setVisibleCount(count => count + 8)}>
              {bt(`배경 더 보기 (${visibleCount}/${matches.length})`, `More environments (${visibleCount}/${matches.length})`)}
            </button>}
          </section>
        ) : null}
        {goal !== "background" ? (
          <section aria-labelledby="scene-assistant-assets-title">
            <div className="scene-assistant__section-title">
              <h4 id="scene-assistant-assets-title">
                {goal === "character" ? bt("인물·포즈 소재", "Characters and poses") : bt("바로 놓는 소품", "Quick props")}
              </h4>
              <span>{goal === "character" ? bt("같은 장면에 추가", "Add to scene") : bt("선택 후 화면에서 위치만 정하세요", "Select and place in the scene")}</span>
            </div>
            {canSpawnStageCatalog ? (
              <div className="mb-2.5 space-y-2" data-testid="scene-assistant-unified-stage-cast">
                {goal === "character" ? (
                  <StudioStageCastShelf busy={busy} partner={webtoonStageModel(cast?.[0] ?? "seoyun", chooseStageAssetProfile(h))}
                    onDialogue={onSpawnDialogueDuo} onActor={onStageCatalogSpawn} onAdd={onAddModels} />
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {STUDIO_STAGE_QUICK_PROP_CATALOG.filter(item => !item.besideCast).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        onClick={() => onStageCatalogSpawn(item)}
                        className="flex min-h-12 flex-col items-start justify-center rounded-lg border border-line bg-card px-2.5 py-1.5 text-left transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                      >
                        <span className="text-xs font-semibold text-accent">{item.badgeKo}</span>
                        <span className="text-xs font-bold text-fg">{item.labelKo}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
            {goal === "character" ? (
              <div className="scene-assistant__tool-links" role="group" aria-label={bt("인물 제작 도구", "Character tools")}>
                <Bg3dCharacterEditorLink surface="poser">
                  <CircleUserRound size={18} aria-hidden />
                  <span><strong>{bt("포즈 편집기", "Pose editor")}</strong>
                    <small>{bt("원고 인물의 표정, 포즈, 의상 조정", "Adjust the expression, pose and outfit of a page character")}</small></span>
                  <ArrowRight size={15} aria-hidden />
                </Bg3dCharacterEditorLink>
                <Bg3dCharacterEditorLink>
                  <UserPlus size={18} aria-hidden />
                  <span><strong>{bt("새 캐릭터 만들기", "Create a character")}</strong>
                    <small>{bt("외형을 만들고 프로젝트 소재로 재사용", "Design a character to reuse in this project")}</small></span>
                  <ArrowRight size={15} aria-hidden />
                </Bg3dCharacterEditorLink>
              </div>
            ) : null}
            <StudioStagePrivateAssets key={goal} h={h} onTemplatePreview={() => onLocationChanged(true)} assets={assets} goal={goal} busy={busy}
              onAdd={onAssetAdd} onOpenProfessional={onOpenProfessional} />
          </section>
        ) : null}
      </StudioStageAssistantLibrary>

      <section className="scene-assistant__handoff" aria-label="이미지에서 3D 만들기">
        <div><Upload size={18} aria-hidden /><span><strong>이미지에서 3D 만들기</strong><small>캐릭터, 소품, 배경 이미지를 입체 장면으로 변환</small></span></div>
        <StudioSafeRouterLink to="/studio/lift3d">이미지 선택</StudioSafeRouterLink>
      </section>
    </div>
  );
}
