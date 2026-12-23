import {
  Check,
  ChevronDown,
  ChevronRight,
  LayoutPanelTop,
  LockKeyhole,
  Search,
  X,
} from "lucide-react";

import { StudioWorkspaceRecommendation } from "../project/StudioWorkspaceRecommendation";
import type { resolveStudioWorkspaceRecommendation } from "../project/workspace-recommendation";
import type {
  STUDIO_DEFAULT_WORKSPACES,
  StudioCustomWorkspace,
  StudioWorkspaceId,
  StudioWorkspaceState,
} from "../studio-workspaces";
import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "../workspace/chrome-ui";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  AUXILIARY_TEXT_CLASS,
  DEFAULT_WORKSPACE_ICONS,
  focusClass,
  type StudioResolvedWorkspace,
  type WorkspaceMenuMessages,
} from "./workspace-menu-constants";
import {
  StudioProComicPresetPreview,
  StudioWorkspaceLayoutPreview,
} from "./WorkspacePreviewCards";

type Recommendation = ReturnType<typeof resolveStudioWorkspaceRecommendation>;
type StudioDefaultWorkspaceEntry = (typeof STUDIO_DEFAULT_WORKSPACES)[number];

export interface WorkspaceCurrentAndPresetsProps {
  readonly dialogId: string;
  readonly titleId: string;
  readonly view: "switch" | "manage";
  readonly manageTab: "catalog" | "preferences";
  readonly syncedState: StudioWorkspaceState;
  readonly activeWorkspace: StudioResolvedWorkspace | null;
  readonly activeIsCustom: boolean;
  readonly dirty: boolean;
  readonly atCustomLimit: boolean;
  readonly recentWorkspaces: readonly StudioResolvedWorkspace[];
  readonly workspaceRecommendation: Recommendation;
  readonly showSearch: boolean;
  readonly query: string;
  readonly searchResultCount: number;
  readonly builtinListExpanded: boolean;
  readonly customListExpanded: boolean;
  readonly filteredBuiltins: readonly StudioDefaultWorkspaceEntry[];
  readonly filteredCustom: readonly StudioCustomWorkspace[];
  readonly messages: Pick<
    WorkspaceMenuMessages,
    "emptyNoBuiltinMatch" | "emptyNoSavedGuide" | "emptyNoCustomMatch"
  >;
  readonly onSaveCurrentChanges: () => void;
  readonly onReloadActiveWorkspace: () => void;
  readonly onRequestWorkspaceSwitch: (
    id: StudioWorkspaceId,
    returnFocus?: HTMLElement | null,
  ) => void;
  readonly onQueryChange: (value: string) => void;
  readonly onToggleBuiltinsExpanded: () => void;
  readonly onToggleCustomExpanded: () => void;
}

export function WorkspaceCurrentAndPresetsSection({
  dialogId,
  titleId,
  view,
  manageTab,
  syncedState,
  activeWorkspace,
  activeIsCustom,
  dirty,
  atCustomLimit,
  recentWorkspaces,
  workspaceRecommendation,
  showSearch,
  query,
  searchResultCount,
  builtinListExpanded,
  customListExpanded,
  filteredBuiltins,
  filteredCustom,
  messages,
  onSaveCurrentChanges,
  onReloadActiveWorkspace,
  onRequestWorkspaceSwitch,
  onQueryChange,
  onToggleBuiltinsExpanded,
  onToggleCustomExpanded,
}: WorkspaceCurrentAndPresetsProps) {
  return (
    <>
      <section hidden={view !== "switch"} aria-labelledby={`${titleId}-current`}>
        <h3 id={`${titleId}-current`} className="mb-1.5 text-xs font-bold text-fg-2">
          현재 및 최근
        </h3>
        <article
          tabIndex={-1}
          data-workspace-initial-focus="true"
          aria-label={`현재 작업공간 ${activeWorkspace?.name ?? "알 수 없음"}, ${dirty ? "변경됨" : "저장됨"}`}
          className={cn(
            "rounded-lg border px-3 py-2.5",
            dirty ? "border-warn/40 bg-warn/5" : "border-line bg-card",
            focusClass,
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-raised text-accent">
              <LayoutPanelTop
                size={STUDIO_ICON_SIZE.context}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "accent" })}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold text-fg">
                {activeWorkspace?.name ?? "작업공간"}
              </span>
              <span className={cn("mt-0.5 block text-fg-3", AUXILIARY_TEXT_CLASS)}>
                {activeIsCustom ? "내 작업공간" : "기본 작업공간"} · {dirty ? "저장 전 변경 있음" : "저장된 배치와 같음"}
              </span>
            </span>
            <Check
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "accent" })}
            />
          </div>
          <StudioWorkspaceLayoutPreview
            layout={syncedState.liveLayout}
            mobileControlSide={syncedState.mobileControlSide}
          />
          {dirty ? (
            <div className="mt-2 grid min-w-0 grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onSaveCurrentChanges}
                disabled={!activeIsCustom && atCustomLimit}
                aria-label={activeIsCustom ? "현재 작업공간 변경 저장" : "현재 배치를 사본으로 저장"}
                className={cn(
                  "min-h-11 min-w-0 whitespace-normal rounded-lg bg-accent px-2 text-xs font-bold leading-tight text-on-accent hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-45",
                  focusClass,
                )}
              >
                {activeIsCustom ? "변경 저장" : "사본으로 저장"}
              </button>
              <button
                type="button"
                onClick={onReloadActiveWorkspace}
                className={cn(
                  "min-h-11 min-w-0 whitespace-normal rounded-lg border border-line px-2 text-xs font-bold leading-tight text-fg-2 hover:bg-raised hover:text-fg",
                  focusClass,
                )}
              >
                저장된 배치 다시 불러오기
              </button>
            </div>
          ) : null}
        </article>

        {recentWorkspaces.length > 0 ? (
          <div className="mt-1.5 grid min-w-0 grid-cols-2 gap-1.5" aria-label="최근 작업공간">
            {recentWorkspaces.map((workspace) => (
              <button
                key={workspace.id}
                type="button"
                onClick={(event) => onRequestWorkspaceSwitch(workspace.id, event.currentTarget)}
                aria-label={resolveJosa(`최근 작업공간 ${workspace.name}(으)로 전환`)}
                className={cn(
                  "min-h-11 min-w-0 truncate rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
                  focusClass,
                )}
              >
                {workspace.name}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {view === "switch" && workspaceRecommendation ? (
        <StudioWorkspaceRecommendation
          recommendation={workspaceRecommendation}
          onSelect={(event) =>
            onRequestWorkspaceSwitch(
              workspaceRecommendation.workspace.id,
              event.currentTarget,
            )
          }
        />
      ) : null}

      {showSearch ? (
        <div role="search" hidden={view === "manage" && manageTab !== "catalog"}>
          <label htmlFor={`${dialogId}-search`} className="sr-only">
            작업공간 검색
          </label>
          <div className="relative">
            <Search
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={cn(
                "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2",
                studioChromeIconClass({ tone: "muted" }),
              )}
            />
            <input
              id={`${dialogId}-search`}
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.currentTarget.value)}
              maxLength={64}
              autoComplete="off"
              placeholder="작업공간 이름 또는 용도 검색"
              className={cn(
                "min-h-11 w-full rounded-lg border border-line bg-card pl-9 pr-11 text-xs text-fg outline-none placeholder:text-fg-3",
                focusClass,
              )}
            />
            {query ? (
              <button
                type="button"
                onClick={() => onQueryChange("")}
                aria-label="작업공간 검색어 지우기"
                className={cn(
                  "absolute right-0 top-0 grid size-11 place-items-center rounded-lg text-fg-3 hover:text-fg",
                  focusClass,
                )}
              >
                <X
                  size={STUDIO_ICON_SIZE.contextMenu}
                  strokeWidth={STUDIO_ICON_STROKE}
                  aria-hidden
                  className={studioChromeIconClass({ tone: "default" })}
                />
              </button>
            ) : null}
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            검색 결과 {searchResultCount}개
          </p>
        </div>
      ) : null}

      <section hidden={view !== "switch"} aria-labelledby={`${titleId}-defaults`}>
        <h3 id={`${titleId}-defaults`}>
          <button
            type="button"
            onClick={onToggleBuiltinsExpanded}
            aria-expanded={builtinListExpanded}
            aria-controls={`${dialogId}-builtin-list`}
            className={cn(
              "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg",
              focusClass,
            )}
          >
            {builtinListExpanded ? (
              <ChevronDown
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
            ) : (
              <ChevronRight
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
            )}
            <span className="min-w-0 flex-1 truncate">기본 작업공간</span>
            <span className={cn("inline-flex shrink-0 items-center gap-1 font-normal text-fg-3", AUXILIARY_TEXT_CLASS)}>
              <LockKeyhole
                size={STUDIO_ICON_SIZE.subtab}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "muted" })}
              /> {filteredBuiltins.length}개 · 수정 불가
            </span>
          </button>
        </h3>
        <div
          id={`${dialogId}-builtin-list`}
          hidden={!builtinListExpanded}
          className="mt-1.5 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1"
        >
          {filteredBuiltins.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-3 py-3 text-center text-xs text-fg-3">
              {messages.emptyNoBuiltinMatch}
            </p>
          ) : null}
          {filteredBuiltins.map((workspace) => {
            const Icon = DEFAULT_WORKSPACE_ICONS[workspace.id];
            const active = syncedState.activeWorkspaceId === workspace.id;
            return (
              <button
                key={workspace.id}
                type="button"
                onClick={(event) => onRequestWorkspaceSwitch(workspace.id, event.currentTarget)}
                disabled={active}
                aria-current={active ? "true" : undefined}
                aria-label={`${workspace.name}${active ? ", 현재 작업공간" : ", 작업공간으로 전환"}`}
                data-workspace-kind="builtin"
                data-workspace-id={workspace.id}
                className={cn(
                  "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors pointer-coarse:min-h-11",
                  active
                    ? "border-accent/60 bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised",
                  "disabled:cursor-default disabled:opacity-100",
                  focusClass,
                )}
              >
                <span className={cn("grid size-8 shrink-0 place-items-center rounded-md bg-raised", active && "text-accent")}>
                  <Icon
                    size={STUDIO_ICON_SIZE.context}
                    strokeWidth={STUDIO_ICON_STROKE}
                    aria-hidden
                    className={studioChromeIconClass({ tone: "default" })}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold">
                    <span className="truncate">{workspace.name}</span>
                    {active ? (
                      <Check
                        size={STUDIO_ICON_SIZE.contextMenu}
                        strokeWidth={STUDIO_ICON_STROKE}
                        aria-hidden
                        className={studioChromeIconClass({ tone: "accent" })}
                      />
                    ) : null}
                  </span>
                  <span className="mt-0.5 block line-clamp-2 text-xs leading-snug text-fg-3">
                    {workspace.description}
                  </span>
                  {workspace.id === "pro-comic" ? (
                    <StudioProComicPresetPreview layout={workspace.layout} />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        hidden={view !== "switch"}
        aria-labelledby={`${titleId}-quick-custom`}
        data-workspace-view="switch"
      >
        <h3 id={`${titleId}-quick-custom`}>
          <button
            type="button"
            onClick={onToggleCustomExpanded}
            aria-expanded={customListExpanded}
            aria-controls={`${dialogId}-quick-custom-list`}
            className={cn(
              "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg",
              focusClass,
            )}
          >
            {customListExpanded ? (
              <ChevronDown
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
            ) : (
              <ChevronRight
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
            )}
            <span className="min-w-0 flex-1 truncate">내 작업공간</span>
            <span className={cn("shrink-0 tabular-nums font-normal text-fg-3", AUXILIARY_TEXT_CLASS)}>
              {query
                ? `${filteredCustom.length}/${syncedState.customWorkspaces.length}개`
                : `${syncedState.customWorkspaces.length}개`}
            </span>
          </button>
        </h3>
        <div
          id={`${dialogId}-quick-custom-list`}
          hidden={!customListExpanded}
          className="mt-1.5 space-y-1.5"
        >
          {syncedState.customWorkspaces.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-3 py-3 text-center text-xs text-fg-3">
              {messages.emptyNoSavedGuide}
            </p>
          ) : filteredCustom.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-3 py-3 text-center text-xs text-fg-3">
              {messages.emptyNoCustomMatch}
            </p>
          ) : (
            filteredCustom.map((workspace) => {
              const active = syncedState.activeWorkspaceId === workspace.id;
              return (
                <button
                  key={workspace.id}
                  type="button"
                  onClick={(event) =>
                    onRequestWorkspaceSwitch(workspace.id, event.currentTarget)
                  }
                  disabled={active}
                  aria-current={active ? "true" : undefined}
                  aria-label={`${workspace.name}${active ? ", 현재 작업공간" : ", 작업공간으로 전환"}`}
                  data-workspace-kind="custom-switch"
                  data-workspace-id={workspace.id}
                  className={cn(
                    "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors",
                    active
                      ? "border-accent/60 bg-accent-soft text-fg"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised",
                    "disabled:cursor-default disabled:opacity-100",
                    focusClass,
                  )}
                >
                  <LayoutPanelTop
                    size={STUDIO_ICON_SIZE.toolCompact}
                    strokeWidth={STUDIO_ICON_STROKE}
                    aria-hidden
                    className={studioChromeIconClass({
                      tone: "default",
                      active,
                    })}
                  />
                  <span className="min-w-0 flex-1 truncate text-xs font-bold">
                    {workspace.name}
                  </span>
                  {active ? (
                    <Check
                      size={STUDIO_ICON_SIZE.contextMenu}
                      strokeWidth={STUDIO_ICON_STROKE}
                      aria-hidden
                      className={studioChromeIconClass({ tone: "accent", active: true })}
                    />
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </section>
    </>
  );
}
