/**
 * Studio Export Book Layout Section — 단행본 조판(책 재단 크기·바깥 여백(도련)·안전 영역) 옵션.
 * 이 섹션 자신은 상태도 PDF 조립도 소유하지 않는 순수 컨트롤이다(인쇄 스펙 섹션과 같은
 * 관례) — 상태·초안 보존·요청 해석·PDF 실행은 StudioExportMenuPanel이 소유한다.
 * 켜면 PDF 내보내기가 단행본 빌더를 타며, 인쇄 스펙보다 우선한다.
 */
import type { BranchingNarrativeGraph } from "@toonstudio/contracts";
import { ChevronDown } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { PictureBookSpreadGuideOverlay } from "../picture-book/PictureBookSpreadGuideOverlay";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { BOOK_BINDING_PRESETS } from "./studio-book-binding";
import {
  BOOK_TRIM_PRESETS,
  PICTURE_BOOK_EPUB_COMPAT_NOTICE,
  bookPagePixelSize,
  bookSafeInsetsMm,
  computeBookPageBoxes,
  findBookTrimPreset,
} from "./studio-book-layout-model";
import {
  applyBookBindingPreset,
  matchesBookBindingPreset,
  type StudioBookLayoutSpecState,
} from "./studio-export-book-spec";

import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyPictureBookHotspotEditor = lazyRetry(
  () => import("../picture-book/PictureBookHotspotEditor").then((m) => ({ default: m.PictureBookHotspotEditor })),
  "PictureBookHotspotEditor",
);

export interface StudioExportBookLayoutSectionProps {
  bookLayoutSpec: StudioBookLayoutSpecState;
  setBookLayoutSpec: Dispatch<SetStateAction<StudioBookLayoutSpecState>>;
  readonly sourceWorkId?: string | null;
  readonly hotspotStore?: StudioAsyncKeyValueStore;
}

const BOOK_BTN_BASE =
  "min-h-11 min-w-11 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

const PICTURE_BOOK_HOTSPOTS_KV_NAMESPACE = "studio-picture-book-hotspots";

function encodeScopeSegment(value: string): string {
  return encodeURIComponent(value);
}

function pictureBookHotspotsStorageKey(
  actorId: string | null,
  sourceWorkId: string | null | undefined,
  presetId: string,
): string {
  const actorScope = actorId && actorId.trim() ? actorId.trim() : "guest";
  const workScope = sourceWorkId && sourceWorkId.trim() ? sourceWorkId.trim() : "local-draft";
  return `${encodeScopeSegment(actorScope)}:${encodeScopeSegment(workScope)}:${encodeScopeSegment(presetId)}`;
}

type LocalDatabaseRuntimeModule = typeof import("../workspace/local-database-runtime");

let localDatabaseRuntimePromise: Promise<LocalDatabaseRuntimeModule> | null = null;

function loadLocalDatabaseRuntime(): Promise<LocalDatabaseRuntimeModule> {
  if (!localDatabaseRuntimePromise) {
    localDatabaseRuntimePromise = import("../workspace/local-database-runtime").catch((error: unknown) => {
      localDatabaseRuntimePromise = null;
      throw error;
    });
  }
  return localDatabaseRuntimePromise;
}

async function defaultHotspotStore(): Promise<StudioAsyncKeyValueStore> {
  const { acquireStudioLocalDatabase } = await loadLocalDatabaseRuntime();
  const database = await acquireStudioLocalDatabase();
  return database.asAsyncKeyValueStore(PICTURE_BOOK_HOTSPOTS_KV_NAMESPACE);
}

function isStoredPictureBookGraph(value: unknown): value is BranchingNarrativeGraph {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.title === "string"
    && typeof candidate.startNodeId === "string"
    && Array.isArray(candidate.cuts)
    && Array.isArray(candidate.nodes)
    && candidate.nodes.length > 0
    && candidate.nodes.every(
      (node) =>
        typeof node === "object"
        && node !== null
        && typeof (node as Record<string, unknown>).id === "string"
        && typeof (node as Record<string, unknown>).title === "string"
        && Array.isArray((node as Record<string, unknown>).cutIds)
        && Array.isArray((node as Record<string, unknown>).choices),
    )
  );
}

type StoredPictureBookLoadResult =
  | { readonly status: "ready"; readonly graph: BranchingNarrativeGraph | undefined }
  | { readonly status: "corrupt" }
  | { readonly status: "error" };

async function retryDefaultHotspotStore(): Promise<void> {
  const { retryFailedStudioLocalDatabaseOpen } = await loadLocalDatabaseRuntime();
  await retryFailedStudioLocalDatabaseOpen();
}

async function loadStoredPictureBookGraph(
  key: string,
  store?: StudioAsyncKeyValueStore,
): Promise<StoredPictureBookLoadResult> {
  try {
    const target = store ?? (await defaultHotspotStore());
    const raw = await target.get(key);
    if (!raw) return { status: "ready", graph: undefined };
    try {
      const parsed: unknown = JSON.parse(raw);
      return isStoredPictureBookGraph(parsed) ? { status: "ready", graph: parsed } : { status: "corrupt" };
    } catch {
      return { status: "corrupt" };
    }
  } catch {
    return { status: "error" };
  }
}

async function saveStoredPictureBookGraph(
  key: string,
  graph: BranchingNarrativeGraph,
  store?: StudioAsyncKeyValueStore,
): Promise<boolean> {
  try {
    const target = store ?? (await defaultHotspotStore());
    await target.set(key, JSON.stringify(graph));
    return true;
  } catch {
    return false;
  }
}

function mm1(value: number): string {
  return `${Math.round(value * 10) / 10}mm`;
}

export function StudioExportBookLayoutSection({
  bookLayoutSpec,
  setBookLayoutSpec,
  sourceWorkId = null,
  hotspotStore,
}: StudioExportBookLayoutSectionProps) {
  const bt = useBilingual("studio.exportBookLayout");
  const actorId = useAuthActorId();
  const [showSpreadGuide, setShowSpreadGuide] = useState(false);
  const [hotspotEditorOpen, setHotspotEditorOpen] = useState(false);
  const [hotspotGraphsByKey, setHotspotGraphsByKey] = useState<
    Readonly<Record<string, BranchingNarrativeGraph>>
  >({});
  const [hotspotRetryToken, setHotspotRetryToken] = useState(0);
  const [retryingHotspotStore, setRetryingHotspotStore] = useState(false);
  const [loadedHotspotEntry, setLoadedHotspotEntry] = useState<{
    readonly key: string;
    readonly store: StudioAsyncKeyValueStore | undefined;
    readonly revision: number;
    readonly result: StoredPictureBookLoadResult;
  } | null>(null);
  const [hotspotSaveError, setHotspotSaveError] = useState<{
    readonly key: string;
    readonly store: StudioAsyncKeyValueStore | undefined;
  } | null>(null);
  const preset = findBookTrimPreset(bookLayoutSpec.presetId) ?? BOOK_TRIM_PRESETS[0];
  const hotspotKey = useMemo(
    () => pictureBookHotspotsStorageKey(actorId, sourceWorkId, preset.id),
    [actorId, sourceWorkId, preset.id],
  );
  const activeScopeRef = useRef<{ readonly key: string; readonly store: StudioAsyncKeyValueStore | undefined }>({
    key: hotspotKey,
    store: hotspotStore,
  });
  activeScopeRef.current = { key: hotspotKey, store: hotspotStore };
  const writeScopesRef = useRef(
    new Map<
      string,
      {
        store: StudioAsyncKeyValueStore | undefined;
        latestGraph: BranchingNarrativeGraph | undefined;
        seq: number;
        lastSavedSeq: number;
        queue: Promise<boolean>;
      }
    >(),
  );
  const getWriteScope = useCallback((key: string, store: StudioAsyncKeyValueStore | undefined) => {
    const existing = writeScopesRef.current.get(key);
    if (existing && existing.store === store) return existing;
    const created = {
      store,
      latestGraph: undefined as BranchingNarrativeGraph | undefined,
      seq: 0,
      lastSavedSeq: 0,
      queue: Promise.resolve(true),
    };
    writeScopesRef.current.set(key, created);
    return created;
  }, []);
  const enqueueHotspotSave = useCallback(
    (
      targetKey: string,
      targetStore: StudioAsyncKeyValueStore | undefined,
      options: { readonly graph?: BranchingNarrativeGraph; readonly retryOnlyIfUnsaved?: boolean } = {},
    ): Promise<boolean> => {
      const scope = getWriteScope(targetKey, targetStore);
      if (options.graph) {
        scope.latestGraph = options.graph;
        scope.seq += 1;
      }
      const targetSeq = scope.seq;
      const run = scope.queue.then(async () => {
        if (scope.store !== targetStore) return false;
        const graphToSave = scope.latestGraph;
        if (!graphToSave) return false;
        if (options.retryOnlyIfUnsaved && scope.lastSavedSeq >= scope.seq) return true;
        const attemptSeq = scope.seq;
        const saved = await saveStoredPictureBookGraph(targetKey, graphToSave, targetStore);
        if (saved && attemptSeq > scope.lastSavedSeq) {
          scope.lastSavedSeq = attemptSeq;
        }
        if (!mountedRef.current) return saved;
        if (activeScopeRef.current.key !== targetKey || activeScopeRef.current.store !== targetStore) return saved;
        if (scope.seq !== attemptSeq) return saved;
        if (scope.seq !== targetSeq && !options.retryOnlyIfUnsaved) return saved;
        setHotspotSaveError((current) => {
          if (saved) {
            return current && current.key === targetKey && current.store === targetStore ? null : current;
          }
          return { key: targetKey, store: targetStore };
        });
        if (saved) {
          setLoadedHotspotEntry((previous) => ({
            key: targetKey,
            store: targetStore,
            revision:
              previous && previous.key === targetKey && previous.store === targetStore
                ? previous.revision
                : hotspotRetryToken,
            result: { status: "ready", graph: graphToSave },
          }));
        }
        return saved;
      });
      scope.queue = run.catch(() => false);
      return run;
    },
    [getWriteScope, hotspotRetryToken],
  );
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (!hotspotEditorOpen) return;
    let current = true;
    void loadStoredPictureBookGraph(hotspotKey, hotspotStore).then((result) => {
      if (!current) return;
      setLoadedHotspotEntry({
        key: hotspotKey,
        store: hotspotStore,
        revision: hotspotRetryToken,
        result,
      });
    });
    return () => {
      current = false;
    };
  }, [hotspotEditorOpen, hotspotKey, hotspotStore, hotspotRetryToken]);
  const currentHotspotEntry =
    loadedHotspotEntry !== null
    && loadedHotspotEntry.key === hotspotKey
    && loadedHotspotEntry.store === hotspotStore
      ? loadedHotspotEntry
      : null;
  const isHotspotReady = currentHotspotEntry !== null;
  const hotspotLoadFailed = currentHotspotEntry?.result.status === "error";
  const hotspotCorrupt = currentHotspotEntry?.result.status === "corrupt";
  const hotspotSaveFailed =
    hotspotSaveError !== null
    && hotspotSaveError.key === hotspotKey
    && hotspotSaveError.store === hotspotStore;
  const loadedHotspotGraph =
    currentHotspotEntry?.result.status === "ready" ? currentHotspotEntry.result.graph : undefined;
  const activeHotspotGraph = hotspotGraphsByKey[hotspotKey] ?? loadedHotspotGraph;
  const handleHotspotGraphChange = useCallback(
    (nextGraph: BranchingNarrativeGraph) => {
      const targetKey = hotspotKey;
      const targetStore = hotspotStore;
      setHotspotGraphsByKey((current) => ({ ...current, [targetKey]: nextGraph }));
      void enqueueHotspotSave(targetKey, targetStore, { graph: nextGraph });
    },
    [enqueueHotspotSave, hotspotKey, hotspotStore],
  );
  const handleRetryHotspotStore = useCallback(async () => {
    const targetKey = hotspotKey;
    const targetStore = hotspotStore;
    setRetryingHotspotStore(true);
    try {
      if (!targetStore) {
        await retryDefaultHotspotStore();
      }
      if (!mountedRef.current) return;
      if (activeScopeRef.current.key !== targetKey || activeScopeRef.current.store !== targetStore) return;
      const scope = getWriteScope(targetKey, targetStore);
      if (scope.latestGraph) {
        await enqueueHotspotSave(targetKey, targetStore, { retryOnlyIfUnsaved: true });
        return;
      }
      setHotspotRetryToken((value) => value + 1);
    } finally {
      if (mountedRef.current) setRetryingHotspotStore(false);
    }
  }, [enqueueHotspotSave, getWriteScope, hotspotKey, hotspotStore]);
  const boxes = computeBookPageBoxes(preset.spec, "single");
  const pixels = bookPagePixelSize(preset.spec, bookLayoutSpec.dpi);
  const pt = (value: number): number => Math.round(value * 100) / 100;
  // 첫 본문 면(오른쪽 페이지) 기준 안전 여백 — 안쪽은 제본 여백이 더해진 값이다.
  const rightPage = bookSafeInsetsMm(preset.spec, "right");
  const insets = { outside: rightPage.right, inside: rightPage.left, top: rightPage.top };

  return (
    <div className="mt-2.5 border-t border-line pt-2.5">
      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-xs font-semibold text-fg-2 [word-break:keep-all]">
        <input
          type="checkbox"
          data-testid="export-book-layout-enabled"
          checked={bookLayoutSpec.enabled}
          onChange={(event) =>
            setBookLayoutSpec((current) => ({ ...current, enabled: event.target.checked }))
          }
          className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]"
        />
        <span>{bt("단행본 조판 (인쇄용 PDF)", "Book layout (print PDF)")}</span>
      </label>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("책 프리셋", "Book presets")}>
        {BOOK_BINDING_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`export-book-binding-preset-${item.id}`}
            aria-pressed={matchesBookBindingPreset(bookLayoutSpec, item.id)}
            onClick={() => setBookLayoutSpec((current) => applyBookBindingPreset(current, item.id))}
            className={cx(
              BOOK_BTN_BASE,
              matchesBookBindingPreset(bookLayoutSpec, item.id)
                ? "border-accent bg-accent-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      {bookLayoutSpec.enabled ? (
        <div className="mt-2 space-y-2.5">
          <div>
            <span className="mb-1 block text-xs font-semibold text-fg-3">{bt("책 재단 크기", "Trim size")}</span>
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={bt("단행본 판형 프리셋", "Book trim presets")}
            >
              {BOOK_TRIM_PRESETS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`export-book-layout-preset-${item.id}`}
                  aria-pressed={bookLayoutSpec.presetId === item.id}
                  onClick={() =>
                    setBookLayoutSpec((current) => ({ ...current, presetId: item.id }))
                  }
                  className={cx(
                    BOOK_BTN_BASE,
                    bookLayoutSpec.presetId === item.id
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-card text-fg-2 hover:bg-raised",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-line pt-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="export-book-spread-guide-toggle"
                aria-pressed={showSpreadGuide}
                onClick={() => setShowSpreadGuide((current) => !current)}
                className={cx(
                  BOOK_BTN_BASE,
                  showSpreadGuide
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                {bt("펼침면 접지선 가이드", "Spread gutter guide")}
              </button>
              <button
                type="button"
                data-testid="export-book-open-hotspot-editor"
                aria-expanded={hotspotEditorOpen}
                onClick={() => setHotspotEditorOpen((current) => !current)}
                className={cx(
                  BOOK_BTN_BASE,
                  hotspotEditorOpen
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                {bt("인터랙티브 그림책 핫스팟 편집", "Edit picture book hotspots")}
              </button>
            </div>
            {showSpreadGuide ? (
              <div
                data-testid="export-book-spread-guide-preview"
                style={{
                  aspectRatio: `${preset.spec.trimWidthMm * 2 + preset.spec.bleedMm * 2} / ${preset.spec.trimHeightMm + preset.spec.bleedMm * 2}`,
                }}
                className="relative w-full overflow-hidden rounded-lg border border-line bg-card"
              >
                <PictureBookSpreadGuideOverlay spec={preset.spec} />
              </div>
            ) : null}
            <p data-testid="export-book-epub-compat-notice" className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
              {PICTURE_BOOK_EPUB_COMPAT_NOTICE}
            </p>
            {hotspotEditorOpen ? (
              isHotspotReady ? (
                <div className="space-y-2">
                  {hotspotLoadFailed || hotspotSaveFailed ? (
                    <div
                      role="alert"
                      data-testid="export-book-hotspot-store-error"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 text-xs text-fg [word-break:keep-all]"
                    >
                      <span>
                        {hotspotSaveFailed
                          ? bt(
                              "핫스팟 구성을 기기 저장소에 저장하지 못했어요. 지금 편집한 내용은 이 화면을 닫기 전까지만 유지돼요.",
                              "Could not save hotspots to device storage. Edits stay only until you close this view.",
                            )
                          : bt(
                              "기기 저장소에 연결하지 못했어요(다른 탭 사용 중 등). 지금 편집한 내용은 이 화면을 닫기 전까지만 유지돼요.",
                              "Could not connect to device storage (for example, open in another tab). Edits stay only until you close this view.",
                            )}
                      </span>
                      <button
                        type="button"
                        data-testid="export-book-hotspot-retry"
                        disabled={retryingHotspotStore}
                        onClick={() => void handleRetryHotspotStore()}
                        className={cx(BOOK_BTN_BASE, "border-line-strong bg-card text-fg hover:bg-raised disabled:opacity-50")}
                      >
                        {bt("다시 연결", "Reconnect")}
                      </button>
                    </div>
                  ) : hotspotCorrupt ? (
                    <p
                      data-testid="export-book-hotspot-corrupt-notice"
                      className="rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 text-xs text-fg [word-break:keep-all]"
                    >
                      {bt(
                        "저장된 핫스팟 구성을 읽지 못해 기본 구성으로 열었어요.",
                        "Saved hotspots could not be read, so the default setup was opened.",
                      )}
                    </p>
                  ) : null}
                  <Suspense fallback={<p className="py-2 text-xs text-fg-3 [word-break:keep-all]">핫스팟 편집기를 불러오고 있어요…</p>}>
                    <LazyPictureBookHotspotEditor
                      key={`${hotspotKey}:${currentHotspotEntry.revision}`}
                      trimPresetId={preset.id}
                      initialGraph={activeHotspotGraph}
                      onChangeGraph={handleHotspotGraphChange}
                      onClose={() => setHotspotEditorOpen(false)}
                    />
                  </Suspense>
                </div>
              ) : (
                <p className="py-2 text-xs text-fg-3 [word-break:keep-all]">저장된 핫스팟 구성을 불러오고 있어요…</p>
              )
            ) : null}
          </div>

          <fieldset className="border-t border-line pt-2" data-testid="export-book-binding-group">
            <legend className="text-xs font-semibold text-fg-3">{bt("책 구성", "Book contents")}</legend>
            <div className="flex flex-col gap-1">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-fg-2 [word-break:keep-all]">
                <input
                  type="checkbox"
                  data-testid="export-book-placement"
                  checked={bookLayoutSpec.placement === "inside-safe"}
                  onChange={(event) =>
                    setBookLayoutSpec((current) => ({
                      ...current,
                      placement: event.target.checked ? "inside-safe" : "full-bleed",
                    }))
                  }
                  className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]"
                />
                <span>
                  {bt(`여백 안에 맞추기 (바깥 ${mm1(insets.outside)} · 안쪽 ${mm1(insets.inside)} · 위아래 ${mm1(insets.top)})`, `Fit inside margins (outside ${mm1(insets.outside)} · inside ${mm1(insets.inside)} · top/bottom ${mm1(insets.top)})`)}
                </span>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-fg-2 [word-break:keep-all]">
                <input
                  type="checkbox"
                  data-testid="export-book-folio"
                  checked={Boolean(bookLayoutSpec.folio)}
                  onChange={(event) =>
                    setBookLayoutSpec((current) => ({ ...current, folio: event.target.checked }))
                  }
                  className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]"
                />
                <span>{bt("쪽 번호 (바깥쪽 아래, 표지 제외)", "Page numbers (outer bottom, not on the cover)")}</span>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-fg-2 [word-break:keep-all]">
                <input
                  type="checkbox"
                  data-testid="export-book-cover"
                  checked={Boolean(bookLayoutSpec.cover)}
                  onChange={(event) =>
                    setBookLayoutSpec((current) => ({ ...current, cover: event.target.checked }))
                  }
                  className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]"
                />
                <span>{bt("글자 표지 넣기 (작품 제목 + 지은이)", "Add a text cover (title + author)")}</span>
              </label>
              {bookLayoutSpec.cover ? (
                <label className="flex min-h-11 items-center gap-2 text-xs font-medium text-fg-3">
                  <span className="shrink-0">{bt("지은이", "Author")}</span>
                  <input
                    type="text"
                    data-testid="export-book-cover-author"
                    value={bookLayoutSpec.coverAuthor ?? ""}
                    maxLength={60}
                    onChange={(event) =>
                      setBookLayoutSpec((current) => ({
                        ...current,
                        coverAuthor: event.target.value,
                      }))
                    }
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </label>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
              {bt("여백 안에 맞추면 페이지를 비율을 지켜 안전 영역 안에 놓아 제본 여백을 보장하지만, 세로로 긴 원고는 쪽으로 나누지 않고 한 장에 작게 들어가요. 표지는 제목과 지은이만 놓은 글자 표지이고 일러스트는 첫 페이지로 직접 넣어야 해요. 쪽 번호는 숫자만 PDF 표준 글꼴로 찍어요. 여백 값은 일반적인 무선 제본 기본값이며 인쇄소 규격이 우선이에요.", "Fitting inside margins keeps each page in proportion within the safe area so the binding margin holds, but a tall page is not split and lands small on one sheet. The cover holds only the title and author; put cover art in as the first page. Page numbers are digits in a standard PDF font. Margins are common perfect-binding defaults; your printer's spec comes first.")}
            </p>
          </fieldset>

          <details
            data-testid="export-book-layout-advanced-details"
            className="group rounded-xl border border-line/80 bg-card/45"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-fg-2 select-none hover:bg-raised transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 truncate [word-break:keep-all]">
                {bt("인쇄 해상도(DPI)·바깥 여백(도련)·재단선 설정", "Print resolution (DPI), bleed and crop marks")}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold tabular-nums text-fg-3">
                <span>
                  {bookLayoutSpec.dpi}dpi · {bookLayoutSpec.cropMarks ? bt("재단선 켜짐", "Crop marks on") : bt("재단선 꺼짐", "Crop marks off")}
                </span>
                <ChevronDown
                  size={14}
                  aria-hidden
                  className="transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                />
              </span>
            </summary>
            <div className="space-y-2.5 border-t border-line/60 p-3">
              <dl
                className="grid grid-cols-1 gap-1 text-xs leading-relaxed text-fg-3 sm:grid-cols-2 sm:gap-x-3"
                data-testid="export-book-layout-boxes"
              >
                <div className="flex justify-between gap-2">
                  <dt>{bt("책 재단 크기", "Trim size")}</dt>
                  <dd className="tabular-nums">
                    {mm1(preset.spec.trimWidthMm)} × {mm1(preset.spec.trimHeightMm)} ·{" "}
                    {pt(boxes.trim.width)}×{pt(boxes.trim.height)}pt
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{bt("바깥 여백(도련) 포함", "With bleed")}</dt>
                  <dd className="tabular-nums">
                    {mm1(preset.spec.trimWidthMm + preset.spec.bleedMm * 2)} ×{" "}
                    {mm1(preset.spec.trimHeightMm + preset.spec.bleedMm * 2)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{bt("안전 영역", "Safe area")}</dt>
                  <dd className="tabular-nums">
                    {bt(`재단에서 ${mm1(preset.spec.safeMarginMm)} 안쪽 (제본 +${mm1(preset.spec.gutterMm)})`, `${mm1(preset.spec.safeMarginMm)} inside the trim (gutter +${mm1(preset.spec.gutterMm)})`)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{bt("렌더 크기", "Render size")}</dt>
                  <dd className="tabular-nums">
                    {pixels.width}×{pixels.height}px · {bookLayoutSpec.dpi}dpi
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-fg-3 [word-break:keep-all]">
                  <input
                    type="checkbox"
                    data-testid="export-book-layout-crop-marks"
                    checked={bookLayoutSpec.cropMarks}
                    onChange={(event) =>
                      setBookLayoutSpec((current) => ({
                        ...current,
                        cropMarks: event.target.checked,
                      }))
                    }
                    className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]"
                  />
                  <span>{bt("재단선 (재단 마크)", "Crop marks")}</span>
                </label>
                <div className="flex items-center gap-1.5" role="group" aria-label={bt("단행본 렌더 해상도", "Book render resolution")}>
                  {[150, 300].map((dpi) => (
                    <button
                      key={dpi}
                      type="button"
                      data-testid={`export-book-layout-dpi-${dpi}`}
                      aria-pressed={bookLayoutSpec.dpi === dpi}
                      onClick={() => setBookLayoutSpec((current) => ({ ...current, dpi }))}
                      className={cx(
                        BOOK_BTN_BASE,
                        bookLayoutSpec.dpi === dpi
                          ? "border-accent bg-accent-soft text-fg"
                          : "border-line bg-card text-fg-2 hover:bg-raised",
                      )}
                    >
                      {dpi}dpi
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                {bt("판형 박스(Media·Trim·Bleed)가 PDF에 그대로 기록돼요. 말풍선·대사처럼 중요한 요소가 안전 영역을 벗어나면 내보내기 결과에 경고가 표시돼요. 켜면 위쪽 인쇄 스펙보다 단행본 조판이 우선해요.", "Page boxes (Media, Trim, Bleed) are written into the PDF as is. If balloons, dialogue or other key elements leave the safe area, the export result warns you. When on, book layout takes priority over the print spec above.")}
              </p>
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
}
