/**
 * Plotr 일관성 소재 스트립(인물 · 배경 · 소품 3분류) 컴포넌트.
 *
 * - 빈 슬롯 채우기, 외형 비우기, 확인 후 삭제와 되돌리기,
 *   다른 작품 소재 선택 가져오기, 현재 컷 참조 토글(`소재 N 참조`)을 담당한다.
 */
import { Check, Lock, Plus, RotateCcw, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { captureStoryAssetDeletion, restoreDeletedStoryAsset, type StoryAssetDeletion } from "./story-asset-undo";
import { storyImageText as t } from "./story-image-copy";
import {
  createConsistencyAsset,
  removeOrClearConsistencyAsset,
  restoreOriginalAssetAppearance,
  updateConsistencyAssetAppearance,
} from "./story-beat-consistency-and-batch";
import {
  hasProtectedAssetAppearance,
  loadAssetSnapshotFromVault,
} from "./story-asset-snapshot-vault";
import { toggleCutAssetReference } from "./story-beat-script-cut-engine";
import {
  PLOTR_ASSET_CATEGORY_LABELS,
  type PlotrAssetCategory,
  type PlotrCutCard,
  type PlotrDocumentState,
} from "./story-beat-types";

import { STORY_ASSET_DRAG_MIME } from "./StoryCutCardItem";
import { StoryAssetImageInput } from "./StoryAssetImageInput";
import { StoryAssetImageImport } from "./StoryAssetImageImport";
import { StoryProjectAssetImport } from "./StoryProjectAssetImport";

export interface PlotrConsistencyAssetStripProps {
  readonly onGenerateAsset?: (id: string) => void;
  readonly imageBusy?: boolean;
  readonly document: PlotrDocumentState;
  readonly primaryCut: PlotrCutCard | null;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
    guard?: () => boolean,
  ) => void | boolean | Promise<void | boolean>;
}

interface AssetEditScope {
  readonly ownerId: string;
  readonly projectId: string;
  readonly sessionRevision: number;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrConsistencyAssetStrip({
  document,
  primaryCut,
  onUpdateDocument,
  onGenerateAsset,
  imageBusy = false,
}: PlotrConsistencyAssetStripProps) {
  const [assetFilter, setAssetFilter] = useState<PlotrAssetCategory | "all">("all");
  const ownerId = useAuthActorId() ?? "local";
  const sessionRevision = getAuthSessionRevision();
  const scope = useRef<AssetEditScope>({ ownerId, projectId: document.projectId, sessionRevision });
  if (scope.current.ownerId !== ownerId || scope.current.projectId !== document.projectId || scope.current.sessionRevision !== sessionRevision) {
    scope.current = { ownerId, projectId: document.projectId, sessionRevision };
  }
  const [deletePrompt, setDeletePrompt] = useState<{ scope: AssetEditScope; document: PlotrDocumentState; id: string } | null>(null);
  const [undoRecord, setUndoRecord] = useState<{ scope: AssetEditScope; deletion: StoryAssetDeletion } | null>(null);
  const undoDeletedAsset = undoRecord?.scope === scope.current ? undoRecord.deletion : null;
  const [workingScope, setWorkingScope] = useState<AssetEditScope | null>(null);
  const [mutationError, setMutationError] = useState<{ scope: AssetEditScope; message: string } | null>(null);
  const pending = useRef<AssetEditScope | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [assetVisualDraft, setAssetVisualDraft] = useState("");
  const [showAddAsset, setShowAddAsset] = useState(false);
  const [newAssetCategory, setNewAssetCategory] = useState<PlotrAssetCategory>("character");
  const [newAssetName, setNewAssetName] = useState("");
  const [newAssetVisual, setNewAssetVisual] = useState("");

  const filteredAssets = useMemo(
    () =>
      assetFilter === "all"
        ? document.assets
        : document.assets.filter((asset) => asset.category === assetFilter),
    [document.assets, assetFilter],
  );

  const mutate = async (
    updater: (previous: PlotrDocumentState) => PlotrDocumentState,
    notice: string,
    after?: (completedScope: AssetEditScope) => void,
  ) => {
    const startedScope = scope.current;
    if (pending.current === startedScope) return;
    const isCurrent = () => mounted.current && scope.current === startedScope &&
      (getAuthUserId() ?? "local") === startedScope.ownerId && getAuthSessionRevision() === startedScope.sessionRevision;
    if (!isCurrent()) return;
    pending.current = startedScope;
    setWorkingScope(startedScope);
    setMutationError(null);
    try {
      const applied = await onUpdateDocument(
        (previous) => isCurrent() && previous.projectId === startedScope.projectId ? updater(previous) : previous,
        notice,
        isCurrent,
      );
      if (!isCurrent()) return;
      if (applied === false) {
        setMutationError({ scope: startedScope, message: t("변경을 적용하지 못했어요. 현재 소재를 확인하고 다시 시도해 주세요.", "The change was not applied. Check the current asset and try again.") });
      } else after?.(startedScope);
    } catch (error) {
      if (isCurrent()) setMutationError({ scope: startedScope, message: error instanceof Error ? error.message : t("소재 변경을 적용하지 못했어요.", "The asset change could not be applied.") });
    } finally {
      if (pending.current === startedScope) pending.current = null;
      if (mounted.current) setWorkingScope((current) => current === startedScope ? null : current);
    }
  };

  const handleRemoveOrClearAsset = (assetId: string, intent: "clear" | "delete") => {
    if (intent === "delete" && (deletePrompt?.scope !== scope.current || deletePrompt.document !== document || deletePrompt.id !== assetId)) return;
    setDeletePrompt(null);
    let deletion: StoryAssetDeletion | null = null;
    void mutate((previous) => {
      const target = previous.assets.find((asset) => asset.id === assetId);
      if (previous !== document || !target || hasProtectedAssetAppearance(target) !== (intent === "clear")) {
        throw new Error(t("소재나 컷이 바뀌었어요. 다시 확인해 주세요.", "Assets or cuts changed. Review them again."));
      }
      const result = removeOrClearConsistencyAsset(previous.assets, assetId, previous.projectId);
      if (result.action === "noop") return previous;
      if (result.action === "deleted-asset") deletion = captureStoryAssetDeletion(previous, assetId, scope.current.ownerId);
      return {
        ...previous,
        assets: result.nextAssets,
        cuts: result.action === "deleted-asset"
          ? previous.cuts.map((cut) => ({ ...cut, referencedAssetIds: cut.referencedAssetIds.filter((id) => id !== assetId) }))
          : previous.cuts,
      };
    }, t("소재 변경을 적용했어요. 삭제한 빈 소재와 컷 참조는 되돌릴 수 있어요.", "Asset updated. You can undo an empty asset deletion and restore its cut references."), (completedScope) => {
      if (deletion) setUndoRecord({ scope: completedScope, deletion });
    });
  };

  const handleRestoreOriginalAppearance = (assetId: string, assetName: string) => {
    void mutate((previous) => {
      const result = restoreOriginalAssetAppearance(previous.assets, assetId, previous.projectId);
      return result.restored ? { ...previous, assets: result.nextAssets } : previous;
    }, t("'" + assetName + "' 소재의 원래 외형 스냅샷을 복원했어요.", "Restored the original appearance of '" + assetName + "'."));
  };

  const handleUndoDeleteAsset = () => {
    const deletion = undoDeletedAsset;
    if (!deletion) return;
    void mutate((previous) => {
      const restored = restoreDeletedStoryAsset(previous, deletion, scope.current.ownerId);
      if (!restored) throw new Error(t("같은 소재가 이미 있거나 작업 범위가 바뀌어 되돌리지 못했어요. 현재 소재를 확인해 주세요.", "This asset already exists or the working scope changed. Check the current assets before retrying."));
      return restored;
    }, t("삭제한 소재와 기존 컷 참조를 원래 위치에 복원했어요.", "Restored the deleted asset and its cut references in their original order."), () => setUndoRecord(null));
  };

  return (
    <fieldset
      disabled={workingScope === scope.current}
      aria-label="일관성 소재 줄"
      data-testid="plotr-consistency-strip"
      className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-fg">
            1. 인물 · 배경 · 소품 일관성 고정
          </h3>
          <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
            소재를 누르거나 아래 컷 카드로 끌어다 놓아 현재 컷({primaryCut?.sceneTitle ?? "선택 없음"}) 참조를 연결해요. 결과의 얼굴·배경은 직접 확인해 주세요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAddAsset((v) => !v)}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>소재 추가</span>
          </button>
          <StoryAssetImageImport document={document} onChange={(next) => onUpdateDocument(() => next)} disabled={imageBusy} />
          <StoryProjectAssetImport
            key={sessionRevision}
            document={document}
            onChange={(next, guard) => onUpdateDocument((previous) => {
              if (previous.projectId !== document.projectId || previous.assets !== document.assets || !guard()) {
                throw new Error(t("현재 소재를 확인하고 다시 가져와 주세요.", "Review the current assets and retry the import."));
              }
              return { ...previous, assets: next.assets, updatedAtIso: next.updatedAtIso };
            }, undefined, guard)}
            disabled={imageBusy}
          />
          {undoDeletedAsset ? (
            <button
              type="button"
              onClick={handleUndoDeleteAsset}
              className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              <span>삭제 되돌리기</span>
            </button>
          ) : null}
        </div>
      </div>

      <div role="group" aria-label="소재 분류 필터" className="flex flex-wrap gap-1.5">
        {(["all", "character", "location", "prop"] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            aria-pressed={assetFilter === cat}
            onClick={() => setAssetFilter(cat)}
            className={`${BTN} ${
              assetFilter === cat
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
            }`}
          >
            {cat === "all" ? "전체" : PLOTR_ASSET_CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>

      {showAddAsset ? (
        <div className="grid gap-2 rounded-xl border border-line bg-card p-3 sm:grid-cols-4">
          <select
            aria-label="새 소재 종류"
            value={newAssetCategory}
            onChange={(e) => setNewAssetCategory(e.target.value as PlotrAssetCategory)}
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
          >
            <option value="character">인물</option>
            <option value="location">배경</option>
            <option value="prop">소품</option>
          </select>
          <input
            type="text"
            value={newAssetName}
            onChange={(e) => setNewAssetName(e.target.value)}
            placeholder="이름 (예: 주인공 수호)"
            aria-label="새 소재 이름"
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
          />
          <input
            type="text"
            value={newAssetVisual}
            onChange={(e) => setNewAssetVisual(e.target.value)}
            placeholder="외형/분위기 (비우면 빈 슬롯+)"
            aria-label="새 소재 외형 메모"
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
          />
          <button
            type="button"
            disabled={!newAssetName.trim()}
            title={!newAssetName.trim() ? "소재 이름을 입력해 주세요" : undefined}
            onClick={() => {
              onUpdateDocument(
                (prev) => ({
                  ...prev,
                  assets: createConsistencyAsset(prev.assets, {
                    category: newAssetCategory,
                    name: newAssetName,
                    visualNote: newAssetVisual,
                    costumeOrMaterial: newAssetVisual || "직접 등록한 소재",
                  }),
                }),
                resolveJosa(`소재 '${newAssetName.trim()}'을(를) 추가했어요.`),
              );
              setNewAssetName("");
              setNewAssetVisual("");
              setShowAddAsset(false);
            }}
            className={`${BTN} border-accent bg-accent text-on-accent disabled:opacity-40`}
          >
            등록하기
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {filteredAssets.length === 0 ? (
          <p className="text-xs text-fg-3">
            표시할 소재가 없어요. 대본에서 인물을 추출하거나 직접 추가해 보세요.
          </p>
        ) : (
          filteredAssets.map((asset) => {
            const isProtected = hasProtectedAssetAppearance(asset);
            const isEmpty = !isProtected;
            const confirmingDelete = isEmpty && deletePrompt?.scope === scope.current &&
              deletePrompt.document === document && deletePrompt.id === asset.id;
            const isReferenced =
              primaryCut?.referencedAssetIds.includes(asset.id) ?? false;
            const isEditing = editingAssetId === asset.id;
            const savedSnapshot =
              asset.originalVisualSnapshot ??
              loadAssetSnapshotFromVault(document.projectId, asset.id);
            const canRestoreOriginal =
              Boolean(savedSnapshot) &&
              (savedSnapshot!.visualNote !== asset.visualNote ||
                savedSnapshot!.referenceImageDataUrl !== asset.referenceImageDataUrl);
            return (
              <div
                key={asset.id}
                draggable={!isEmpty}
                onDragStart={(e) => {
                  if (isEmpty) return;
                  e.dataTransfer.setData(STORY_ASSET_DRAG_MIME, asset.id);
                  e.dataTransfer.setData("text/plain", `story-asset:${asset.id}`);
                  e.dataTransfer.effectAllowed = "copyLink";
                }}
                data-testid={`plotr-asset-chip-${asset.id}`}
                data-empty={isEmpty ? "true" : "false"}
                data-protected={isProtected ? "true" : "false"}
                data-referenced={isReferenced ? "true" : "false"}
                className="plotr-asset-chip flex flex-wrap items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isEmpty) {
                      setEditingAssetId(asset.id);
                      setAssetVisualDraft(asset.costumeOrMaterial);
                      return;
                    }
                    if (!primaryCut) return;
                    onUpdateDocument((prev) => ({
                      ...prev,
                      cuts: toggleCutAssetReference(prev.cuts, primaryCut.id, asset.id),
                    }));
                  }}
                  className="inline-flex min-h-11 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {(asset.referenceImageDataUrl || asset.generatedImage) ? (
                    <img
                      src={asset.referenceImageDataUrl ?? asset.generatedImage?.dataUrl}
                      alt={`${asset.name} 참조 썸네일`}
                      className="size-8 shrink-0 rounded-md border border-line object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="size-3 shrink-0 rounded-full"
                      style={{ backgroundColor: asset.swatchOklch }}
                    />
                  )}
                  <span>
                    <strong className="font-semibold text-fg">
                      {isEmpty ? `+ ${asset.name}` : asset.name}
                    </strong>
                    <span className="ml-1.5 text-xs text-fg-3">
                      {PLOTR_ASSET_CATEGORY_LABELS[asset.category]}
                      {isEmpty ? " · 비어 있음(눌러서 채우기)" : isReferenced ? " · 참조 중" : ""}
                    </span>
                  </span>
                </button>
                <StoryAssetImageInput asset={asset} projectId={document.projectId} disabled={imageBusy} onChange={(next) => onUpdateDocument((previous) => ({ ...previous, assets: previous.assets.map((entry) => entry.id === asset.id ? next : entry) }))} />
                {onGenerateAsset ? <button type="button" className={`${BTN} border-line bg-panel text-fg`} disabled={imageBusy} onClick={() => onGenerateAsset(asset.id)}>{asset.generatedImage ? "소재 이미지 새로 생성" : "소재 이미지 생성"}</button> : null}
                {isProtected ? (
                  <span
                    data-testid={`story-asset-protected-${asset.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs font-semibold text-fg-2"
                    title="일괄 조립 시 기존 외형과 참조 이미지를 덮어쓰지 않고 보존해요"
                  >
                    <Lock className="size-3 text-accent" aria-hidden="true" />
                    <span>보존됨</span>
                  </span>
                ) : null}
                {canRestoreOriginal ? (
                  <button
                    type="button"
                    data-testid={`story-asset-restore-${asset.id}`}
                    onClick={() => handleRestoreOriginalAppearance(asset.id, asset.name)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/50 bg-accent-soft px-2 text-xs font-semibold text-accent hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>↩ 원래 외형 복원</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label={
                    isEmpty
                      ? `${asset.name} 소재 삭제`
                      : `${asset.name} 외형 비우고 빈 슬롯으로 되돌리기`
                  }
                  title={
                    isEmpty
                      ? "빈 소재 삭제(되돌리기 가능)"
                      : "외형만 지워 빈 슬롯(+)으로 되돌리기"
                  }
                  data-testid={`plotr-asset-clear-${asset.id}`}
                  disabled={imageBusy}
                  aria-expanded={isEmpty ? confirmingDelete : undefined}
                  onClick={() => {
                    if (!isEmpty) handleRemoveOrClearAsset(asset.id, "clear");
                    else setDeletePrompt(confirmingDelete ? null : { scope: scope.current, document, id: asset.id });
                  }}
                  className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  <span>{isEmpty ? "삭제" : "비우기"}</span>
                </button>
                {confirmingDelete && (
                  <div role="group" aria-label={t("소재 삭제 확인", "Confirm asset deletion")} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-line bg-panel p-2">
                    <p className="min-w-0 break-words text-xs text-fg" role="status">
                      {t(`‘${asset.name}’ 소재를 삭제할까요? 이 소재를 참조하는 컷 ${document.cuts.filter((cut) => cut.referencedAssetIds.includes(asset.id)).length}개의 연결도 해제돼요.`,
                        `Delete “${asset.name}”? This also removes its links to ${document.cuts.filter((cut) => cut.referencedAssetIds.includes(asset.id)).length} cuts.`)}
                    </p>
                    <button type="button" className={`${BTN} border-line bg-card text-fg`} onClick={() => setDeletePrompt(null)}>{t("취소", "Cancel")}</button>
                    <button type="button" disabled={imageBusy} className={`${BTN} border-line bg-card text-fg`} onClick={() => handleRemoveOrClearAsset(asset.id, "delete")}>
                      {t("삭제 확인", "Confirm deletion")}
                    </button>
                  </div>
                )}
                {isEditing ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={assetVisualDraft}
                      onChange={(e) => setAssetVisualDraft(e.target.value)}
                      aria-label={`${asset.name} 외형 메모 입력`}
                      className="min-h-11 w-36 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateDocument(
                          (prev) => ({
                            ...prev,
                            assets: updateConsistencyAssetAppearance(
                              prev.assets,
                              asset.id,
                              {
                                visualNote: assetVisualDraft.trim() || asset.costumeOrMaterial,
                              },
                              prev.projectId,
                            ),
                          }),
                          `'${asset.name}' 외형 기준을 채웠어요.`,
                        );
                        setEditingAssetId(null);
                      }}
                      className={`${BTN} border-accent bg-accent text-on-accent`}
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                      <span>저장</span>
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
      {mutationError?.scope === scope.current ? <p role="alert" className="text-xs text-fg">{mutationError.message}</p> : null}
    </fieldset>
  );
}

export default PlotrConsistencyAssetStrip;
