/**
 * Saved layer-view panel.
 *
 * Keeps the persisted Layer Comp schema for project compatibility while presenting
 * the feature as a ToonStudio-native "saved view" workflow.
 */

import {
  Bookmark,
  Check,
  Download,
  Eye,
  FolderSync,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";

import {
  captureLayerComp,
  planLayerCompsBatchExport,
  STUDIO_LAYER_COMPS_MAX_COUNT,
  updateLayerCompWithCurrentLayers,
  type StudioLayerComp,
  type StudioLayerCompGroupLike,
  type StudioLayerLikeItem,
} from "./studio-layer-comps";
import type { LineArtSource } from "./line-art-svg-copy";
import type { InstantiatedLayerTemplateResult, StudioLayerTemplate } from "./studio-layer-template";

import {
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
  StudioContextPill,
  StudioEmptyState,
  StudioSectionHeader,
} from "../studio-panel-ui";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";

const StudioLayerTemplateDrawer = lazyRetry(
  () => import("./StudioLayerTemplateDrawer").then((m) => ({ default: m.StudioLayerTemplateDrawer })),
  "StudioLayerTemplateDrawer",
);

export interface StudioLayerCompsPanelProps<T extends StudioLayerLikeItem = StudioLayerLikeItem> {
  readonly layers: readonly T[];
  readonly groups?: readonly StudioLayerCompGroupLike[];
  readonly comps?: readonly StudioLayerComp[];
  readonly activeCompId?: string | null;
  readonly onApplyComp: (comp: StudioLayerComp) => void | Promise<boolean>;
  readonly onCompsChange?: (
    nextComps: readonly StudioLayerComp[],
    expectedComps?: readonly StudioLayerComp[],
  ) => void | boolean | Promise<boolean>;
  /** The editor captures from its flushed document; standalone consumers may use `layers`. */
  readonly onCaptureComp?: (name: string, compId?: string) => boolean | Promise<boolean>;
  readonly onBatchExportPlan?: (
    plan: ReturnType<typeof planLayerCompsBatchExport>,
  ) => void;
  readonly onApplyLayerTemplate?: (instantiated: InstantiatedLayerTemplateResult, template: StudioLayerTemplate) => void;
  /** 선화를 SVG로 복사할 때 쓰는 페이지. */
  readonly lineArt?: LineArtSource;
  readonly className?: string;
  readonly disabled?: boolean;
}

export function StudioLayerCompsPanel<T extends StudioLayerLikeItem = StudioLayerLikeItem>({
  layers,
  groups,
  comps,
  activeCompId = null,
  onApplyComp,
  onCompsChange,
  onCaptureComp,
  onBatchExportPlan,
  onApplyLayerTemplate,
  lineArt,
  className,
  disabled = false,
}: StudioLayerCompsPanelProps<T>) {
  const bt = useBilingual("studio.layerViews");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [internalComps, setInternalComps] = useState<readonly StudioLayerComp[]>([]);
  const effectiveComps = comps ?? internalComps;

  const updateComps = (next: readonly StudioLayerComp[]) => {
    if (onCompsChange) {
      return onCompsChange(next, effectiveComps);
    }
    setInternalComps(next);
    return true;
  };

  const [newCompName, setNewCompName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [editingCompId, setEditingCompId] = useState<string | null>(null);
  const [pendingCompAction, setPendingCompAction] = useState<{ id: string; kind: "update" | "delete" } | null>(null);
  const [editNameText, setEditNameText] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const operationRef = useRef<object | null>(null);
  useEffect(() => () => { operationRef.current = null; }, []);

  const runAction = (
    action: () => void | boolean | Promise<boolean>,
    errorMessage: string,
    onSuccess?: () => void,
  ) => {
    if (disabled || operationRef.current) return;
    const operation = {};
    operationRef.current = operation;
    setBusy(true);
    setActionError(null);
    const finish = (success: boolean) => {
      if (operationRef.current !== operation) return;
      if (success) onSuccess?.();
      operationRef.current = null;
      setBusy(false);
    };
    const fail = () => {
      if (operationRef.current !== operation) return;
      setActionError(errorMessage);
      finish(false);
    };
    try {
      const result = action();
      if (typeof result === "boolean" || result === undefined) finish(result !== false);
      else void result.then((success) => finish(success !== false), fail);
    } catch {
      fail();
    }
  };

  const handleApplyComp = (comp: StudioLayerComp) => {
    if (disabled || operationRef.current) return;
    setPendingCompAction(null);
    runAction(() => onApplyComp(comp), subStatusText("studio.subStatus.comps.applyFailed", "저장한 보기를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요."));
  };

  const handleCreateComp = () => {
    if (disabled || effectiveComps.length >= STUDIO_LAYER_COMPS_MAX_COUNT) return;
    const trimmed = newCompName.trim();
    const defaultName = say("보기 {order}", "View {order}", { order: effectiveComps.length + 1 });
    const nameToUse = trimmed || defaultName;
    runAction(
      () => onCaptureComp
        ? onCaptureComp(nameToUse)
        : updateComps([...effectiveComps, captureLayerComp(nameToUse, layers, undefined, Date.now(), groups)]),
      subStatusText("studio.subStatus.comps.saveFailed", "레이어 보기를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요."),
      () => { setNewCompName(""); setIsCreating(false); },
    );
  };

  const handleUpdateComp = (compId: string) => {
    if (disabled || operationRef.current) return;
    const target = effectiveComps.find((c) => c.id === compId);
    if (!target) return;
    if (pendingCompAction?.id !== compId || pendingCompAction.kind !== "update") {
      setPendingCompAction({ id: compId, kind: "update" });
      return;
    }
    setPendingCompAction(null);
    runAction(
      () => onCaptureComp
        ? onCaptureComp(target.name, target.id)
        : updateComps(effectiveComps.map((c) => c.id === compId
          ? updateLayerCompWithCurrentLayers(target, layers, groups) : c)),
      subStatusText("studio.subStatus.comps.updateFailed", "저장한 보기를 현재 상태로 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요."),
    );
  };

  const handleDeleteComp = (compId: string) => {
    if (disabled || operationRef.current) return;
    if (!effectiveComps.some((c) => c.id === compId)) return;
    if (pendingCompAction?.id !== compId || pendingCompAction.kind !== "delete") {
      setPendingCompAction({ id: compId, kind: "delete" });
      return;
    }
    setPendingCompAction(null);
    runAction(
      () => updateComps(effectiveComps.filter((c) => c.id !== compId)),
      subStatusText("studio.subStatus.comps.deleteFailed", "저장한 보기를 삭제하지 못했어요. 잠시 뒤 다시 시도해 주세요."),
      () => { if (editingCompId === compId) setEditingCompId(null); },
    );
  };

  const handleSaveRename = () => {
    if (!editingCompId) return;
    const trimmed = editNameText.trim();
    if (!trimmed) {
      setActionError(bt("보기 이름을 입력해 주세요. 비워 두면 원래 이름을 유지해요.", "Enter a name for the view. If you leave it empty, the old name stays."));
      return;
    }
    runAction(
      () => updateComps(
        effectiveComps.map((c) =>
          c.id === editingCompId ? { ...c, name: trimmed } : c,
        ),
      ),
      subStatusText("studio.subStatus.comps.renameFailed", "보기 이름을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요."),
      () => setEditingCompId(null),
    );
  };

  const handleBatchExport = () => {
    if (disabled || operationRef.current || effectiveComps.length === 0 || !onBatchExportPlan) return;
    const plan = planLayerCompsBatchExport(effectiveComps, "webtoon_cut", "png");
    onBatchExportPlan(plan);
  };

return (
    <fieldset
      disabled={disabled || busy}
      aria-busy={busy}
      aria-label={bt("레이어 보기", "Layer views")}
      className={cn(
        "flex min-w-0 shrink-0 flex-col gap-3 rounded-xl border border-line bg-card p-3 text-xs text-fg shadow-sm",
        className,
      )}
      data-testid="studio-layer-comps-panel"
    >
      <StudioSectionHeader
        title={
          <span className="flex items-center gap-1.5">
            <Bookmark size={15} className="text-accent" aria-hidden />
            <span>{bt("레이어 보기", "Layer views")}</span>
          </span>
        }
        description={
          <>
            {bt("레이어 표시 여부, 불투명도, 합성 상태를 저장해 두고 필요한 버전을 한 번에 다시 불러와요.", "Save which layers show, their opacity, and their blending, then bring that version back in one step.")}
            {onBatchExportPlan ? bt(" 저장한 보기는 한꺼번에 내보낼 수도 있어요.", " You can also export all saved views at once.") : null}
          </>
        }
        action={
          <button
            type="button"
            onClick={() => {
              if (!disabled && !operationRef.current) setIsCreating(!isCreating);
            }}
            disabled={effectiveComps.length >= STUDIO_LAYER_COMPS_MAX_COUNT}
            className={buttonClass({
              size: "sm",
              variant: "outline",
              className: cn(
                "min-h-11 gap-1 px-2.5 text-xs text-fg-2 hover:border-accent/40 hover:bg-raised hover:text-fg",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
              ),
            })}
            title={
              effectiveComps.length >= STUDIO_LAYER_COMPS_MAX_COUNT
                ? bt("페이지마다 레이어 보기를 64개까지 저장할 수 있어요", "Each page can keep up to 64 layer views")
                : bt("현재 레이어 상태를 보기로 저장", "Save the current layers as a view")
            }
          >
            <Plus size={13} aria-hidden />
            <span>{bt("현재 보기 저장", "Save current view")}</span>
          </button>
        }
      />

      {actionError ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-2 text-xs leading-relaxed text-danger"
        >
          {actionError}
        </p>
      ) : null}

      {pendingCompAction ? (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs leading-relaxed text-fg">
          {pendingCompAction.kind === "update"
            ? bt("기존 저장 상태를 현재 레이어 상태로 덮어써요. 확정 버튼을 한 번 더 눌러 주세요.", "This replaces the saved view with the current layers. Press the confirm button again.")
            : bt("저장한 보기를 삭제해요. 확정 버튼을 한 번 더 눌러 주세요.", "This deletes the saved view. Press the confirm button again.")}
        </p>
      ) : null}

      {isCreating ? (
        <div className="flex items-center gap-1.5 rounded-xl border border-accent/35 bg-accent-soft/25 p-2">
          <input
            type="text"
            aria-label={bt("저장할 보기 이름", "Name for the view")}
            data-studio-escape-scope="true"
            maxLength={160}
            value={newCompName}
            onChange={(e) => setNewCompName(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.key === "Process") return;
              if (disabled || operationRef.current) {
                e.preventDefault();
                e.stopPropagation();
                return;
              }
              if (e.key === "Enter") handleCreateComp();
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setIsCreating(false);
              }
            }}
            placeholder={bt("이름 (예: 대사 없는 클린본)", "Name (for example, No dialogue)")}
            className={cn(
              "min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-base text-fg placeholder:text-fg-3 sm:text-xs",
              STUDIO_FOCUS_RING,
            )}
          />
          <button
            type="button"
            onClick={handleCreateComp}
            className={buttonClass({
              size: "sm",
              variant: "solid",
              className: cn("min-h-11 px-2.5 text-xs", STUDIO_FOCUS_RING),
            })}
          >
            {bt("보기 저장", "Save view")}
          </button>
        </div>
      ) : null}

      <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto pr-0.5">
        {effectiveComps.length === 0 ? (
          <StudioEmptyState
            icon={<Layers size={20} aria-hidden />}
            title={subStatusText("studio.subStatus.comps.emptyTitle", "저장한 레이어 보기가 없어요")}
            description={bt("선화만 보기, 대사 없는 버전, 조명별 버전처럼 자주 확인하는 상태를 저장해 보세요.", "Save the states you check often, such as line art only, no dialogue, or each lighting.")}
            className="border border-dashed border-line/80 bg-panel/35 py-4"
          />
        ) : (
          effectiveComps.map((comp) => {
            const isActive = comp.id === activeCompId;
            const visibleCount = Object.values(comp.layerStates).filter(
              (state) =>
                state.visible &&
                (state.groupId === undefined || comp.groupStates?.[state.groupId]?.visible !== false),
            ).length;
            const totalCount = Object.keys(comp.layerStates).length;

            return (
              <div
                key={comp.id}
                className={cn(
                  "group flex items-center justify-between gap-2 rounded-xl border p-2 transition-colors [contain-intrinsic-block-size:auto_4rem] [content-visibility:auto] focus-within:[content-visibility:visible]",
                  isActive
                    ? "border-accent/45 bg-accent-soft/35"
                    : "border-line/70 bg-panel/45 hover:border-line-strong hover:bg-raised/70",
                )}
              >
                {editingCompId === comp.id ? (
                  <div className="mr-1 flex min-w-0 flex-1 items-center gap-1.5">
                    <input
                      type="text"
                      aria-label={say("{name} 보기 이름 바꾸기", "Rename view {name}", { name: comp.name })}
                      data-studio-escape-scope="true"
                      maxLength={160}
                      value={editNameText}
                      onChange={(e) => setEditNameText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.key === "Process") return;
                        if (disabled || operationRef.current) {
                          e.preventDefault();
                          e.stopPropagation();
                          return;
                        }
                        if (e.key === "Enter") handleSaveRename();
                        if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setEditingCompId(null);
                        }
                      }}
                      className={cn(
                        "min-h-11 w-full rounded-lg border border-accent/50 bg-card px-2 py-1 text-base text-fg sm:text-xs",
                        STUDIO_FOCUS_RING,
                      )}
                    />
                    <button
                      type="button"
                      onClick={handleSaveRename}
                      aria-label={bt("보기 이름 저장", "Save view name")}
                      title={bt("보기 이름 저장", "Save view name")}
                      className={cn(
                        "grid min-h-11 min-w-11 place-items-center rounded-md text-accent hover:bg-accent-soft",
                        STUDIO_EASE,
                        STUDIO_FOCUS_RING,
                      )}
                    >
                      <Check size={13} aria-hidden />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={cn(
                      "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg bg-transparent p-1 text-left text-inherit",
                      STUDIO_EASE,
                      STUDIO_FOCUS_RING,
                    )}
                    onClick={() => handleApplyComp(comp)}
                    title={bt("이 보기 불러오기", "Load this view")}
                    aria-label={say("{name} 보이는 레이어 {visible} / {total}개", "{name}, visible layers {visible} of {total}", { name: comp.name, visible: visibleCount, total: totalCount })}
                    aria-current={isActive ? "true" : undefined}
                  >
                    <Eye size={14} className={isActive ? "text-accent" : "text-fg-3"} aria-hidden />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[12px] font-semibold text-fg">{comp.name}</span>
                        {isActive ? <StudioContextPill tone="accent">{bt("사용 중", "In use")}</StudioContextPill> : null}
                      </span>
                      <span className="mt-0.5 text-xs text-fg-3">
                        {say("보이는 레이어 {visible} / {total}개", "Visible layers: {visible} / {total}", { visible: visibleCount, total: totalCount })}
                      </span>
                    </span>
                  </button>
                )}

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleUpdateComp(comp.id)}
                    aria-label={pendingCompAction?.id === comp.id && pendingCompAction.kind === "update" ? say("{name} 보기 덮어쓰기 확정", "Confirm replacing view {name}", { name: comp.name }) : say("{name} 보기 현재 레이어 상태로 덮어쓰기", "Replace view {name} with the current layers", { name: comp.name })}
                    title={pendingCompAction?.id === comp.id && pendingCompAction.kind === "update" ? bt("덮어쓰기 확정", "Confirm replace") : bt("현재 레이어 상태로 덮어쓰기", "Replace with the current layers")}
                    className={cn(
                      pendingCompAction?.id === comp.id && pendingCompAction.kind === "update"
                        ? "min-h-11 rounded-md border border-warning/50 bg-warning/10 px-2 text-xs font-semibold text-warning"
                        : "grid min-h-11 min-w-11 place-items-center rounded-md text-fg-3 hover:bg-raised hover:text-fg",
                      STUDIO_EASE,
                      STUDIO_FOCUS_RING,
                    )}
                  >
                    {pendingCompAction?.id === comp.id && pendingCompAction.kind === "update" ? bt("덮어쓰기 확정", "Confirm replace") : <FolderSync size={13} aria-hidden />}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (disabled || operationRef.current) return;
                      setEditingCompId(comp.id);
                      setEditNameText(comp.name);
                    }}
                    aria-label={bt("보기 이름 바꾸기", "Rename view")}
                    title={bt("보기 이름 바꾸기", "Rename view")}
                    className={cn(
                      "grid min-h-11 min-w-11 place-items-center rounded-md text-fg-3 hover:bg-raised hover:text-fg",
                      STUDIO_EASE,
                      STUDIO_FOCUS_RING,
                    )}
                  >
                    <Pencil size={12} aria-hidden />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteComp(comp.id)}
                    aria-label={pendingCompAction?.id === comp.id && pendingCompAction.kind === "delete" ? say("{name} 보기 삭제 확정", "Confirm deleting view {name}", { name: comp.name }) : say("{name} 저장한 보기 삭제", "Delete saved view {name}", { name: comp.name })}
                    title={pendingCompAction?.id === comp.id && pendingCompAction.kind === "delete" ? bt("삭제 확정", "Confirm delete") : bt("저장한 보기 삭제", "Delete saved view")}
                    className={cn(
                      pendingCompAction?.id === comp.id && pendingCompAction.kind === "delete"
                        ? "ml-1 min-h-11 rounded-md border border-danger/50 bg-danger/10 px-2 text-xs font-semibold text-danger"
                        : "ml-1 grid min-h-11 min-w-11 place-items-center rounded-md text-fg-3 hover:bg-danger/10 hover:text-danger",
                      STUDIO_EASE,
                      STUDIO_FOCUS_RING,
                    )}
                  >
                    {pendingCompAction?.id === comp.id && pendingCompAction.kind === "delete" ? bt("삭제 확정", "Confirm delete") : <Trash2 size={12} aria-hidden />}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {effectiveComps.length > 0 && onBatchExportPlan ? (
        <div className="flex items-center justify-between border-t border-line/60 pt-2">
          <span className="text-xs text-fg-3">{say("저장한 보기 {count}개", "Saved views: {count}", { count: effectiveComps.length })}</span>
          <button
            type="button"
            onClick={handleBatchExport}
            className={buttonClass({
              size: "sm",
              variant: "outline",
              className: cn(
                "min-h-11 gap-1.5 px-2.5 text-xs text-fg-2 hover:border-accent/40 hover:bg-raised hover:text-fg",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
              ),
            })}
          >
            <Download size={12} aria-hidden />
            <span>{bt("모두 내보내기", "Export all")}</span>
          </button>
        </div>
      ) : null}

      <Suspense fallback={null}>
        <StudioLayerTemplateDrawer
          layers={layers}
          groups={groups}
          onApplyLayerTemplate={onApplyLayerTemplate}
          lineArt={lineArt}
        />
      </Suspense>
    </fieldset>
  );
}
