/**
 * 로그인 없이 공개 링크(`/read/branching/:graphId`) 또는 작가 로컬 미리보기(`?preview=local`)로
 * 세로 스크롤 분기 웹툰과 2.5D 깊이 카드, 인터랙티브 핫스팟, 엔딩 도감을 체험하는 공개 독자 리더.
 */

import {
  computeBranchingNarrativeVersion,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts/branching-narrative-graph";
import { ArrowLeft, Link2, Lock, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactElement,
} from "react";
import { useParams, useSearchParams } from "react-router-dom";

import { copyText } from "@/shared/lib/copy-text";
import { cn } from "@/shared/lib/utils";
import {
  createBranchingCloudClient,
  type PublicBranchingSnapshot,
} from "../branching-cuttoon/branching-cloud-client";

import {
  computeEndingCodexSummary,
  createInitialBranchingReaderState,
  evaluateChoiceAvailability,
  getNodeHotspots,
  moodDisplayLabelKo,
  parseMoodTagDirectives,
  recordUnlockedEnding,
  restartBranchingReader,
  selectReaderChoice,
  stepBackOneChoice,
  triggerReaderHotspot,
  type BranchingReaderState,
} from "./branching-reader-engine";
import {
  loadBranchingReaderEndings,
  loadBranchingReaderProgress,
  loadLocalBranchingPreviewDraft,
  sanitizeReaderGraphId,
  saveBranchingReaderEndings,
  saveBranchingReaderProgress,
  type BranchingReaderStorage,
} from "./branching-reader-storage";
import { BranchingReaderEndingCodex } from "./BranchingReaderEndingCodex";
import { BranchingReaderSceneCard } from "./BranchingReaderSceneCard";

export interface PublicBranchingWebtoonReaderProps {
  /** 테스트·임베드용 사전 로드 스냅샷. */
  readonly initialSnapshot?: PublicBranchingSnapshot;
  /** 테스트용 fetch 주입. */
  readonly fetchImpl?: typeof fetch;
  /** 테스트·오프라인용 storage 주입. 미지정 시 window.localStorage를 사용한다. */
  readonly storage?: BranchingReaderStorage | null;
  /** 효과음·내레이션 오디오 자산 ID → 재생 가능한 URL 매핑. */
  readonly audioUrlById?: Readonly<Record<string, string>>;
}

type LoadStatus =
  | { readonly kind: "loading" }
  | { readonly kind: "not-found"; readonly previewLocal: boolean }
  | { readonly kind: "error"; readonly message: string }
  | {
      readonly kind: "ready";
      readonly graphId: string;
      readonly title: string;
      readonly previewLocal: boolean;
      readonly graph: BranchingNarrativeGraph;
    };

const ACTION_BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-sm font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

function resolveBrowserStorage(override?: BranchingReaderStorage | null): BranchingReaderStorage | null {
  if (override !== undefined) return override;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function PublicBranchingWebtoonReader({
  initialSnapshot,
  fetchImpl,
  storage,
  audioUrlById = {},
}: PublicBranchingWebtoonReaderProps): ReactElement {
  const { graphId: routeGraphId = "" } = useParams<{ graphId: string }>();
  const [searchParams] = useSearchParams();
  const isLocalPreview = searchParams.get("preview") === "local";
  const client = useMemo(() => createBranchingCloudClient(fetchImpl), [fetchImpl]);
  const effectiveStorage = useMemo(() => resolveBrowserStorage(storage), [storage]);

  const [loadState, setLoadState] = useState<LoadStatus>(() =>
    initialSnapshot
      ? {
          kind: "ready",
          graphId: initialSnapshot.graphId,
          title: initialSnapshot.title,
          previewLocal: false,
          graph: initialSnapshot.graph,
        }
      : { kind: "loading" },
  );
  const [readerState, setReaderState] = useState<BranchingReaderState | null>(() =>
    initialSnapshot ? createInitialBranchingReaderState(initialSnapshot.graph) : null,
  );
  const [unlockedEndings, setUnlockedEndings] = useState<readonly string[]>([]);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [muted, setMuted] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(readReducedMotion);
  const [depthOffset, setDepthOffset] = useState<{ readonly x: number; readonly y: number }>({ x: 0, y: 0 });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeCardRef = useRef<HTMLElement | null>(null);
  const shareCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
      if (event.matches) setDepthOffset({ x: 0, y: 0 });
    };
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    stopAudio();
    if (shareCopyTimerRef.current !== null) {
      clearTimeout(shareCopyTimerRef.current);
      shareCopyTimerRef.current = null;
    }
  }, [stopAudio]);

  const hydrateForGraph = useCallback(
    (resolvedId: string, graph: BranchingNarrativeGraph) => {
      const progressRes = loadBranchingReaderProgress(effectiveStorage, resolvedId, graph);
      const endingsRes = loadBranchingReaderEndings(effectiveStorage, resolvedId, graph);
      const initial = progressRes.state ?? createInitialBranchingReaderState(graph);
      const currentNode = graph.nodes.find((node) => node.id === initial.currentNodeId);
      const mergedEndings =
        currentNode?.kind === "ending"
          ? recordUnlockedEnding(graph, endingsRes.unlockedEndingIds, currentNode.id)
          : endingsRes.unlockedEndingIds;

      setReaderState(initial);
      setUnlockedEndings(mergedEndings);
      if (progressRes.status === "invalidated") {
        setStatusNotice("작품 분기 구성이 업데이트되어 처음 장면부터 새로 시작해요.");
      } else if (progressRes.status === "restored" && initial.trail.length > 1) {
        setStatusNotice("이전에 읽던 장면에서 이어서 불러왔어요.");
      } else {
        setStatusNotice(null);
      }
    },
    [effectiveStorage],
  );

  useEffect(() => {
    if (initialSnapshot) {
      hydrateForGraph(initialSnapshot.graphId, initialSnapshot.graph);
      return;
    }
    const cleanId = routeGraphId.trim();
    if (!cleanId) {
      setLoadState({ kind: "not-found", previewLocal: isLocalPreview });
      return;
    }
    if (isLocalPreview) {
      const draft = loadLocalBranchingPreviewDraft(effectiveStorage, cleanId);
      if (!draft) {
        setLoadState({ kind: "not-found", previewLocal: true });
        return;
      }
      hydrateForGraph(cleanId, draft);
      setLoadState({ kind: "ready", graphId: cleanId, title: draft.title || cleanId, previewLocal: true, graph: draft });
      return;
    }

    const controller = new AbortController();
    setLoadState({ kind: "loading" });
    void client.getPublicGraph(cleanId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        hydrateForGraph(result.data.graphId, result.data.graph);
        setLoadState({
          kind: "ready",
          graphId: result.data.graphId,
          title: result.data.title,
          previewLocal: false,
          graph: result.data.graph,
        });
      } else if (result.code === "not-found") {
        setLoadState({ kind: "not-found", previewLocal: false });
      } else {
        setLoadState({
          kind: "error",
          message: "분기 웹툰을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 열어 주세요.",
        });
      }
    });
    return () => controller.abort();
  }, [client, effectiveStorage, hydrateForGraph, initialSnapshot, isLocalPreview, routeGraphId]);

  const activeGraph = loadState.kind === "ready" ? loadState.graph : null;
  const activeGraphId = loadState.kind === "ready" ? loadState.graphId : sanitizeReaderGraphId(routeGraphId);

  const commitState = useCallback(
    (graph: BranchingNarrativeGraph, next: BranchingReaderState) => {
      setReaderState(next);
      saveBranchingReaderProgress(effectiveStorage, activeGraphId, next);
      const landed = graph.nodes.find((node) => node.id === next.currentNodeId);
      if (landed?.kind === "ending") {
        setUnlockedEndings((prev) => {
          const updated = recordUnlockedEnding(graph, prev, landed.id);
          saveBranchingReaderEndings(effectiveStorage, activeGraphId, computeBranchingNarrativeVersion(graph), updated);
          return updated;
        });
      }
    },
    [activeGraphId, effectiveStorage],
  );

  const playSfx = useCallback(
    (audioId: string | null) => {
      if (!audioId) return;
      if (muted) {
        setStatusNotice("음소거 중이에요. 자막 설명으로 내용을 확인해 주세요.");
        return;
      }
      const url = Object.prototype.hasOwnProperty.call(audioUrlById, audioId)
        ? audioUrlById[audioId]
        : undefined;
      if (!url) {
        setStatusNotice("연결된 효과음 파일이 없어 자막으로 대신 보여드려요.");
        return;
      }
      try {
        stopAudio();
        const audio = new Audio(url);
        audioRef.current = audio;
        void audio.play().catch(() => {
          setStatusNotice("효과음을 재생하지 못해 자막으로 대신 보여드려요.");
        });
      } catch {
        setStatusNotice("효과음을 재생하지 못해 자막으로 대신 보여드려요.");
      }
    },
    [audioUrlById, muted, stopAudio],
  );

  const handleChoose = useCallback(
    (choiceId: string) => {
      if (!activeGraph || !readerState) return;
      const next = selectReaderChoice(activeGraph, readerState, choiceId);
      if (next === readerState) return;
      stopAudio();
      setStatusNotice(null);
      commitState(activeGraph, next);
    },
    [activeGraph, commitState, readerState, stopAudio],
  );

  const handleHotspotPress = useCallback(
    (hotspotId: string) => {
      if (!activeGraph || !readerState) return;
      const outcome = triggerReaderHotspot(activeGraph, readerState, hotspotId);
      if (!outcome.unlocked) {
        if (outcome.reasonKo) setStatusNotice(outcome.reasonKo);
        return;
      }
      if (outcome.navigatedToNodeId) stopAudio();
      if (outcome.sfxAudioId) playSfx(outcome.sfxAudioId);
      else if (outcome.captionText) setStatusNotice(outcome.captionText);
      commitState(activeGraph, outcome.state);
    },
    [activeGraph, commitState, playSfx, readerState, stopAudio],
  );

  const handleStepBack = useCallback(() => {
    if (!activeGraph || !readerState || readerState.trail.length <= 1) return;
    stopAudio();
    setStatusNotice("한 단계 이전 장면으로 돌아왔어요.");
    commitState(activeGraph, stepBackOneChoice(activeGraph, readerState));
  }, [activeGraph, commitState, readerState, stopAudio]);

  const handleRestart = useCallback(() => {
    if (!activeGraph) return;
    stopAudio();
    setStatusNotice("처음 장면부터 다시 시작해요.");
    commitState(activeGraph, restartBranchingReader(activeGraph));
  }, [activeGraph, commitState, stopAudio]);

  const handleCopyShareLink = useCallback(async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const sharePath = `/read/branching/${encodeURIComponent(activeGraphId)}`;
    const copied = await copyText(`${origin}${sharePath}`);
    if (copied) {
      setShareCopied(true);
      setStatusNotice("공유 링크를 복사했어요.");
      if (shareCopyTimerRef.current !== null) {
        clearTimeout(shareCopyTimerRef.current);
      }
      shareCopyTimerRef.current = setTimeout(() => {
        shareCopyTimerRef.current = null;
        setShareCopied(false);
      }, 2400);
    } else {
      setStatusNotice(`링크 복사가 막혀 있어요. 주소(${sharePath})를 직접 복사해 주세요.`);
    }
  }, [activeGraphId]);

  const handleActiveCardPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (prefersReducedMotion) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
      setDepthOffset({ x: nx, y: ny });
    },
    [prefersReducedMotion],
  );

  const handleActiveCardPointerLeave = useCallback(() => setDepthOffset({ x: 0, y: 0 }), []);

  const cutById = useMemo(
    () => new Map((activeGraph?.cuts ?? []).map((cut) => [cut.id, cut.localeCaption?.ko ?? cut.caption])),
    [activeGraph?.cuts],
  );
  const nodeById = useMemo(
    () => new Map((activeGraph?.nodes ?? []).map((node) => [node.id, node])),
    [activeGraph?.nodes],
  );
  const codex = useMemo(
    () => (activeGraph ? computeEndingCodexSummary(activeGraph, unlockedEndings) : null),
    [activeGraph, unlockedEndings],
  );

  useEffect(() => {
    if (!readerState || readerState.trail.length <= 1) return;
    const el = activeCardRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth", block: "nearest" });
    }
  }, [prefersReducedMotion, readerState]);

  if (loadState.kind === "loading") {
    return (
      <main
        data-testid="public-branching-reader-loading"
        className="mx-auto flex min-h-[60vh] w-full max-w-xl items-center justify-center px-4 py-12 text-sm text-fg-2 [word-break:keep-all]"
      >
        분기 웹툰을 불러오고 있어요…
      </main>
    );
  }

  if (loadState.kind === "not-found") {
    return (
      <main
        data-testid="public-branching-reader-not-found"
        className="mx-auto w-full max-w-xl space-y-3 px-4 py-16 text-center [word-break:keep-all]"
      >
        <h1 className="text-xl font-bold text-fg">
          {loadState.previewLocal ? "로컬 미리보기 초안이 없어요" : "공개된 분기 웹툰을 찾지 못했어요"}
        </h1>
        <p className="text-sm leading-relaxed text-fg-2">
          {loadState.previewLocal
            ? "모션 웹툰 분기 탭이나 분기형 컷툰 편집기에서 먼저 초안을 저장한 뒤 미리보기를 열어 주세요."
            : "비공개 상태이거나 주소가 바뀌었을 수 있어요. 작가에게 공개 링크를 다시 확인해 주세요."}
        </p>
      </main>
    );
  }

  if (loadState.kind === "error" || !activeGraph || !readerState || !codex) {
    return (
      <main
        data-testid="public-branching-reader-error"
        className="mx-auto w-full max-w-xl space-y-3 px-4 py-16 text-center [word-break:keep-all]"
      >
        <h1 className="text-xl font-bold text-fg">분기 웹툰을 열 수 없어요</h1>
        <p className="text-sm text-fg-2">
          {loadState.kind === "error" ? loadState.message : "표시할 장면 데이터가 아직 없어요."}
        </p>
      </main>
    );
  }

  const currentNode = nodeById.get(readerState.currentNodeId) ?? activeGraph.nodes[0] ?? null;
  const hasAnyAudio = activeGraph.nodes.some(
    (node) =>
      Boolean(node.interactiveAudio?.assetId || node.pictureBook?.narrationAudioId)
      || getNodeHotspots(node).some((hs) => hs.action === "play-sfx"),
  );
  const hasAnyStats =
    readerState.stats.romance !== 0
    || readerState.stats.tension !== 0
    || readerState.stats.mystery !== 0;
  const bgParallaxTransform = prefersReducedMotion
    ? "translate3d(0px, 0px, 0px)"
    : `translate3d(${(depthOffset.x * -6).toFixed(2)}px, ${(depthOffset.y * -4).toFixed(2)}px, 0px)`;
  const fgParallaxTransform = prefersReducedMotion
    ? "translate3d(0px, 0px, 0px)"
    : `translate3d(${(depthOffset.x * 3).toFixed(2)}px, ${(depthOffset.y * 2).toFixed(2)}px, 0px)`;

  return (
    <main
      data-testid="public-branching-webtoon-reader"
      data-reduced-motion={prefersReducedMotion ? "true" : "false"}
      className="mx-auto w-full max-w-xl space-y-5 overflow-x-clip px-4 py-6 text-fg [word-break:keep-all]"
    >
      <header className="space-y-3 border-b border-line pb-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-medium text-fg-3 tabular-nums">
              {loadState.previewLocal ? "로컬 미리보기 · " : "공개 분기 웹툰 · "}
              {readerState.trail.length}번째 장면 · 엔딩 {codex.unlockedCount} / {codex.totalEndingCount}
            </p>
            <h1 className="text-xl font-bold leading-snug text-fg [text-wrap:balance]">{loadState.title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasAnyAudio ? (
              <button
                type="button"
                data-testid="branching-reader-mute-toggle"
                aria-pressed={muted}
                onClick={() => {
                  setMuted((prev) => {
                    const next = !prev;
                    if (next) stopAudio();
                    return next;
                  });
                }}
                className={ACTION_BTN_CLASS}
              >
                {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
                <span>{muted ? "음소거" : "소리 켬"}</span>
              </button>
            ) : null}
            <button
              type="button"
              data-testid="branching-reader-copy-share"
              onClick={() => void handleCopyShareLink()}
              className={cn(
                ACTION_BTN_CLASS,
                shareCopied ? "border-good bg-good-soft text-good" : "border-accent/50 bg-accent-soft text-fg",
              )}
            >
              <Link2 size={16} aria-hidden="true" />
              <span>{shareCopied ? "링크 복사됨" : "공유 링크 복사"}</span>
            </button>
          </div>
        </div>

        {hasAnyStats ? (
          <dl
            data-testid="branching-reader-stats"
            aria-label="현재 이야기 분위기 지표"
            className="flex flex-wrap gap-2 text-xs text-fg-2 tabular-nums"
          >
            {readerState.stats.romance !== 0 ? (
              <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1">
                <dt>설렘</dt>
                <dd className="font-semibold text-fg">{readerState.stats.romance}</dd>
              </div>
            ) : null}
            {readerState.stats.tension !== 0 ? (
              <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1">
                <dt>긴장감</dt>
                <dd className="font-semibold text-fg">{readerState.stats.tension}</dd>
              </div>
            ) : null}
            {readerState.stats.mystery !== 0 ? (
              <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1">
                <dt>미스터리</dt>
                <dd className="font-semibold text-fg">{readerState.stats.mystery}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </header>

      <ol aria-label="이야기 진행 기록" className="m-0 list-none space-y-4 p-0">
        {readerState.trail.map((step, index) => {
          const node = nodeById.get(step.nodeId);
          if (!node) return null;
          const isActive = index === readerState.trail.length - 1;
          return (
            <li key={`${step.nodeId}-${index}`}>
              <BranchingReaderSceneCard
                graph={activeGraph}
                state={readerState}
                node={node}
                index={index}
                isActive={isActive}
                nextStep={readerState.trail[index + 1]}
                cutById={cutById}
                bgParallaxTransform={bgParallaxTransform}
                fgParallaxTransform={fgParallaxTransform}
                activeCardRef={isActive ? activeCardRef : undefined}
                onPointerMove={isActive ? handleActiveCardPointerMove : undefined}
                onPointerLeave={isActive ? handleActiveCardPointerLeave : undefined}
                onHotspotPress={handleHotspotPress}
              />
            </li>
          );
        })}
      </ol>

      <div
        role="status"
        aria-live="polite"
        data-testid="branching-reader-status"
        className="min-h-6 text-xs leading-relaxed text-fg-2"
      >
        {statusNotice ?? readerState.activeCaption ?? ""}
      </div>

      {currentNode && currentNode.kind !== "ending" && currentNode.choices.length > 0 ? (
        <nav aria-label="다음 이야기 선택지" className="space-y-2.5">
          <p className="text-xs font-semibold text-fg-2">다음 선택을 골라 주세요</p>
          {currentNode.choices.map((choice) => {
            const availability = evaluateChoiceAvailability(activeGraph, readerState, choice);
            const moodLabel = moodDisplayLabelKo(parseMoodTagDirectives(choice.moodTag).displayMood);
            return (
              <div key={choice.id} className="space-y-1">
                <button
                  type="button"
                  data-testid={`branching-reader-choice-${choice.id}`}
                  disabled={!availability.unlocked}
                  onClick={() => handleChoose(choice.id)}
                  className={cn(
                    "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    availability.unlocked
                      ? "border-accent/55 bg-card text-fg hover:border-accent hover:bg-accent-soft enabled:active:scale-[0.99]"
                      : "cursor-not-allowed border-line bg-panel text-fg-3",
                  )}
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    {!availability.unlocked ? <Lock size={15} aria-hidden="true" className="shrink-0" /> : null}
                    <span className="min-w-0">{choice.localeLabel?.ko ?? choice.label}</span>
                  </span>
                  {moodLabel ? (
                    <span className="shrink-0 rounded-md border border-line bg-raised px-2 py-0.5 text-xs font-medium text-fg-2">
                      {moodLabel}
                    </span>
                  ) : null}
                </button>
                {!availability.unlocked && availability.reasonKo ? (
                  <p data-testid={`branching-reader-choice-lock-${choice.id}`} className="px-2 text-xs text-fg-3">
                    잠금 조건: {availability.reasonKo}
                  </p>
                ) : null}
              </div>
            );
          })}
        </nav>
      ) : currentNode?.kind === "ending" ? (
        <section
          data-testid="branching-reader-ending-banner"
          className="space-y-2 rounded-2xl border border-good/40 bg-good-soft p-4 text-sm text-fg"
        >
          <p className="font-bold text-good">엔딩에 도착했어요!</p>
          <p className="text-xs leading-relaxed text-fg-2">
            지금까지 {codex.totalEndingCount}개 중 {codex.unlockedCount}개의 엔딩을 발견했어요. 한 단계 뒤로 돌아가거나 처음부터 다시 읽어 다른 결말을 찾아보세요.
          </p>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <button
          type="button"
          data-testid="branching-reader-step-back"
          disabled={readerState.trail.length <= 1}
          onClick={handleStepBack}
          className={ACTION_BTN_CLASS}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>한 단계 뒤로</span>
        </button>
        <button
          type="button"
          data-testid="branching-reader-restart"
          onClick={handleRestart}
          className={ACTION_BTN_CLASS}
        >
          <RotateCcw size={16} aria-hidden="true" />
          <span>처음부터 다시 읽기</span>
        </button>
      </div>

      <BranchingReaderEndingCodex codex={codex} />
    </main>
  );
}

export default PublicBranchingWebtoonReader;
