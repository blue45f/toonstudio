import type { BranchingNarrativeHotspot } from "@toonstudio/contracts";
import { ArrowLeft, BookOpen, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { useParams } from "react-router-dom";

import {
  createBranchingCloudClient,
  type PublicBranchingSnapshot,
} from "../branching-cuttoon/branching-cloud-client";
import {
  PICTURE_BOOK_COMPATIBILITY_NOTICE,
  buildHotspotAccessibleLabel,
  extractNodePictureBook,
} from "./picture-book-interactive-contract";

import { cx } from "@/shared/lib/cx";

export interface InteractivePictureBookReaderProps {
  /** 테스트·임베드용 사전 로드 스냅샷. 미지정 시 graphId로 비인증 GET을 호출한다. */
  readonly initialSnapshot?: PublicBranchingSnapshot;
  /** 테스트용 fetch 주입. */
  readonly fetchImpl?: typeof fetch;
  /** 오디오 자산 ID → 안전한 오디오 URL 매핑. */
  readonly audioUrlById?: Readonly<Record<string, string>>;
}

type ReaderState =
  | { readonly kind: "loading" }
  | { readonly kind: "not-found" }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "ready"; readonly snapshot: PublicBranchingSnapshot };

const BTN_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-semibold [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export function InteractivePictureBookReader({
  initialSnapshot,
  fetchImpl,
  audioUrlById = {},
}: InteractivePictureBookReaderProps): ReactElement {
  const { graphId = "" } = useParams<{ graphId: string }>();
  const client = useMemo(() => createBranchingCloudClient(fetchImpl), [fetchImpl]);

  const [state, setState] = useState<ReaderState>(() =>
    initialSnapshot ? { kind: "ready", snapshot: initialSnapshot } : { kind: "loading" },
  );
  const [currentNodeId, setCurrentNodeId] = useState<string>(
    () => initialSnapshot?.graph.startNodeId ?? "",
  );
  const [history, setHistory] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<"single" | "spread">("spread");
  const [muted, setMuted] = useState<boolean>(false);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);
  const [activeCaption, setActiveCaption] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);

  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const movedNodeRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (initialSnapshot) return;
    const trimmed = graphId.trim();
    if (!trimmed) {
      setState({ kind: "not-found" });
      return;
    }
    const controller = new AbortController();
    setState({ kind: "loading" });
    void client.getPublicGraph(trimmed, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        const startNode = result.data.graph.nodes.find((node) => node.id === result.data.graph.startNodeId);
        setCurrentNodeId(result.data.graph.startNodeId);
        setHistory([]);
        setViewMode(startNode ? extractNodePictureBook(startNode).spreadMode : "spread");
        setState({ kind: "ready", snapshot: result.data });
      } else if (result.code === "not-found") {
        setState({ kind: "not-found" });
      } else {
        setState({ kind: "error", message: "그림책을 불러오지 못했어요. 잠시 후 다시 시도해 주세요." });
      }
    });
    return () => controller.abort();
  }, [client, graphId, initialSnapshot]);

  useEffect(() => {
    if (movedNodeRef.current && state.kind === "ready") {
      headingRef.current?.focus();
    }
  }, [currentNodeId, state.kind]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  const playAudioAsset = useCallback(
    (assetId: string | undefined, unlockedNow: boolean) => {
      if (!assetId) return;
      if (muted) {
        setAudioNotice("음소거 중이에요. 자막으로 내용을 확인해 주세요.");
        return;
      }
      if (!unlockedNow) {
        setAudioNotice("브라우저 정책상 첫 탭 이후에 소리가 재생돼요.");
        return;
      }
      const url = audioUrlById[assetId];
      if (!url) {
        setAudioNotice("연결된 오디오 파일이 없어 자막으로 대신 보여드려요.");
        return;
      }
      try {
        stopAudio();
        const audio = new Audio(url);
        audioRef.current = audio;
        setAudioNotice(null);
        void audio.play().catch(() => {
          setAudioNotice("소리를 자동 재생할 수 없어 자막으로 대신 보여드려요.");
        });
      } catch {
        setAudioNotice("오디오 재생에 실패해 자막으로 대신 보여드려요.");
      }
    },
    [audioUrlById, muted, stopAudio],
  );

  const unlockAndPlayNarration = useCallback(
    (narrationAudioId: string | undefined) => {
      setAudioUnlocked(true);
      if (narrationAudioId) playAudioAsset(narrationAudioId, true);
    },
    [playAudioAsset],
  );

  const snapshot = state.kind === "ready" ? state.snapshot : null;
  const graph = snapshot?.graph ?? null;
  const currentNode = graph?.nodes.find((node) => node.id === currentNodeId) ?? graph?.nodes[0] ?? null;
  const nodePb = currentNode ? extractNodePictureBook(currentNode) : null;
  const cutById = useMemo(
    () => new Map((graph?.cuts ?? []).map((cut) => [cut.id, cut])),
    [graph?.cuts],
  );
  const nodeTitleById = useMemo(
    () => new Map((graph?.nodes ?? []).map((node) => [node.id, node.title || node.id])),
    [graph?.nodes],
  );
  const currentNodeIndex = graph && currentNode ? graph.nodes.findIndex((node) => node.id === currentNode.id) : -1;

  const navigateToNode = useCallback(
    (targetNodeId: string, pushHistory = true) => {
      if (!graph) return;
      const target = graph.nodes.find((node) => node.id === targetNodeId);
      if (!target) return;
      setAudioUnlocked(true);
      movedNodeRef.current = true;
      if (pushHistory && currentNode) {
        setHistory((prev) => [...prev, currentNode.id]);
      }
      setCurrentNodeId(target.id);
      setActiveCaption(null);
      setAudioNotice(null);
      setViewMode(extractNodePictureBook(target).spreadMode);
      stopAudio();
    },
    [currentNode, graph, stopAudio],
  );

  const goBack = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previousId = prev[prev.length - 1]!;
      movedNodeRef.current = true;
      setCurrentNodeId(previousId);
      setActiveCaption(null);
      setAudioNotice(null);
      stopAudio();
      return prev.slice(0, -1);
    });
  }, [stopAudio]);

  const restart = useCallback(() => {
    if (!graph) return;
    movedNodeRef.current = true;
    setHistory([]);
    setCurrentNodeId(graph.startNodeId);
    setActiveCaption(null);
    setAudioNotice(null);
    stopAudio();
  }, [graph, stopAudio]);

  const handleHotspotPress = useCallback(
    (hotspot: BranchingNarrativeHotspot) => {
      setAudioUnlocked(true);
      const label = buildHotspotAccessibleLabel(hotspot, nodeTitleById);
      setActiveCaption(label);
      if (hotspot.action === "play-sfx") {
        playAudioAsset(hotspot.sfxAudioId, true);
      } else if (hotspot.action === "goto-node" && hotspot.targetNodeId) {
        navigateToNode(hotspot.targetNodeId, true);
      }
    },
    [navigateToNode, nodeTitleById, playAudioAsset],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (next) stopAudio();
      return next;
    });
  }, [stopAudio]);

  useEffect(() => {
    if (state.kind !== "ready" || !currentNode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "Escape") {
        setActiveCaption(null);
      } else if (event.key === "m" || event.key === "M") {
        toggleMute();
      } else if (event.key === "ArrowLeft") {
        goBack();
      } else if (event.key === "ArrowRight" && currentNode.choices.length === 1) {
        navigateToNode(currentNode.choices[0]!.targetNodeId, true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentNode, goBack, navigateToNode, state.kind, toggleMute]);

  if (state.kind === "loading") {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-4xl items-center justify-center px-4 py-12 text-sm text-fg-2 [word-break:keep-all]">
        그림책을 불러오고 있어요…
      </main>
    );
  }

  if (state.kind === "not-found") {
    return (
      <main className="mx-auto max-w-2xl space-y-3 px-4 py-16 text-center [word-break:keep-all]">
        <h1 className="text-xl font-bold text-fg">공개된 그림책을 찾지 못했어요</h1>
        <p className="text-sm text-fg-2">
          비공개 상태이거나 주소가 바뀌었을 수 있어요. 작가에게 공개 링크를 다시 확인해 주세요.
        </p>
      </main>
    );
  }

  if (state.kind === "error" || !snapshot || !graph || !currentNode || !nodePb) {
    return (
      <main className="mx-auto max-w-2xl space-y-3 px-4 py-16 text-center [word-break:keep-all]">
        <h1 className="text-xl font-bold text-fg">그림책을 열 수 없어요</h1>
        <p className="text-sm text-fg-2">
          {state.kind === "error" ? state.message : "표시할 페이지가 아직 없어요."}
        </p>
      </main>
    );
  }

  const pageCaptions = currentNode.cutIds
    .map((id) => cutById.get(id)?.caption?.trim() ?? "")
    .filter((text) => text.length > 0);
  const narrationAudioId = nodePb.narrationAudioId ?? currentNode.interactiveAudio?.assetId;

  return (
    <main
      data-testid="interactive-picture-book-reader"
      data-reduced-motion={prefersReducedMotion ? "true" : "false"}
      className="mx-auto max-w-5xl space-y-4 px-4 py-6 text-fg [word-break:keep-all]"
    >
      {/* 상단 리더 바 */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-fg-3">
            {snapshot.title} · {currentNodeIndex + 1} / {graph.nodes.length}
          </p>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-xl font-bold text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {currentNode.title || "제목 없는 페이지"}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="reader-view-mode-toggle"
            aria-pressed={viewMode === "spread"}
            onClick={() => {
              setAudioUnlocked(true);
              setViewMode((prev) => (prev === "spread" ? "single" : "spread"));
            }}
            className={cx(
              BTN_BASE,
              viewMode === "spread" ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            <BookOpen size={16} aria-hidden /> {viewMode === "spread" ? "펼침면" : "단면"}
          </button>
          <button
            type="button"
            data-testid="reader-mute-toggle"
            aria-pressed={muted}
            onClick={toggleMute}
            className={cx(
              BTN_BASE,
              muted ? "border-warn bg-card text-warn" : "border-line bg-card text-fg hover:bg-raised",
            )}
          >
            {muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
            {muted ? "음소거" : "소리 켬"}
          </button>
        </div>
      </header>

      {/* 내레이션 시작 안내 (자동 재생 차단 대응) */}
      {narrationAudioId && !audioUnlocked && !muted ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <p className="text-sm text-fg-2">
            첫 탭 이후에 소리가 재생돼요. 소리 없이도 아래 자막으로 끝까지 읽을 수 있어요.
          </p>
          <button
            type="button"
            data-testid="reader-unlock-audio"
            onClick={() => unlockAndPlayNarration(narrationAudioId)}
            className={cx(BTN_BASE, "border-accent bg-accent-soft text-fg hover:bg-raised")}
          >
            <Volume2 size={16} aria-hidden /> 소리 켜고 듣기
          </button>
        </div>
      ) : null}

      {/* 펼침면 / 단면 본문 영역 */}
      <section
        aria-label="그림책 페이지"
        data-view-mode={viewMode}
        className={cx(
          "relative mx-auto w-full overflow-hidden rounded-xl border border-line bg-card",
          viewMode === "spread" ? "aspect-[2/1]" : "max-w-xl aspect-square",
          prefersReducedMotion ? "" : "transition-[transform,opacity,background-color,border-color] duration-200",
        )}
      >
        <div
          className={cx(
            "flex h-full w-full items-center justify-center px-6 py-8 text-center",
            viewMode === "spread" ? "divide-x divide-line" : "",
          )}
        >
          {viewMode === "spread" ? (
            <>
              <div className="flex h-full w-1/2 flex-col items-center justify-center px-4">
                <p className="text-sm leading-relaxed text-fg">
                  {pageCaptions[0] ?? currentNode.summary ?? "이 페이지의 장면 설명을 확인해 보세요."}
                </p>
              </div>
              <div className="flex h-full w-1/2 flex-col items-center justify-center px-4">
                <p className="text-sm leading-relaxed text-fg-2">
                  {pageCaptions.slice(1).join(" ") || `핫스팟 ${nodePb.hotspots.length}개`}
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              {pageCaptions.length > 0 ? (
                pageCaptions.map((caption, index) => (
                  <p key={`${currentNode.id}-cap-${index}`} className="text-sm leading-relaxed text-fg">
                    {caption}
                  </p>
                ))
              ) : (
                <p className="text-sm text-fg-2">{currentNode.summary ?? "이 페이지의 장면이에요."}</p>
              )}
            </div>
          )}
        </div>

        {/* 인터랙티브 핫스팟 버튼 */}
        {nodePb.hotspots.map((hotspot) => {
          const label = buildHotspotAccessibleLabel(hotspot, nodeTitleById);
          return (
            <button
              key={hotspot.id}
              type="button"
              data-testid={`reader-hotspot-${hotspot.id}`}
              aria-label={label}
              onClick={() => handleHotspotPress(hotspot)}
              style={{
                left: `${hotspot.xPct}%`,
                top: `${hotspot.yPct}%`,
                width: `${hotspot.wPct}%`,
                height: `${hotspot.hPct}%`,
              }}
              className={cx(
                "absolute min-h-11 min-w-11 rounded-lg border-2 border-good bg-card/90 px-2 text-xs font-semibold text-good hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                prefersReducedMotion ? "" : "transition-colors duration-150",
              )}
            >
              <span className="line-clamp-2">{hotspot.action === "play-sfx" ? "소리 듣기" : hotspot.action === "goto-node" ? "이동" : "설명"}</span>
            </button>
          );
        })}
      </section>

      {/* 자막 / 대체 텍스트 및 오디오 상태 */}
      <div
        role="status"
        aria-live="polite"
        data-testid="reader-caption-bar"
        className="min-h-11 border-b border-line pb-3 text-sm text-fg-2"
      >
        {activeCaption ? (
          <p className="font-medium text-fg">{activeCaption}</p>
        ) : (
          <p>페이지 안의 표시 버튼을 누르면 자막 설명이나 효과음을 확인할 수 있어요.</p>
        )}
        {audioNotice ? <p className="mt-1 text-xs text-warn">{audioNotice}</p> : null}
      </div>

      {/* 분기 선택지 */}
      {currentNode.choices.length > 0 ? (
        <nav aria-label="다음 이야기 선택" className="divide-y divide-line">
          {currentNode.choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              onClick={() => navigateToNode(choice.targetNodeId, true)}
              className="flex min-h-11 w-full items-center justify-between px-2 py-2.5 text-left text-sm font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span>{choice.label}</span>
              <span aria-hidden className="text-fg-3">→</span>
            </button>
          ))}
        </nav>
      ) : (
        <p className="text-sm font-semibold text-fg-2">이야기의 마지막 페이지에 도착했어요.</p>
      )}

      {/* 하단 이동 & 정직한 호환 고지 */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={history.length === 0}
            onClick={goBack}
            className={cx(BTN_BASE, "border-line bg-card text-fg-2 hover:bg-raised")}
          >
            <ArrowLeft size={16} aria-hidden /> 이전 페이지
          </button>
          <button
            type="button"
            onClick={restart}
            className={cx(BTN_BASE, "border-line bg-card text-fg-2 hover:bg-raised")}
          >
            <RotateCcw size={16} aria-hidden /> 처음부터
          </button>
        </div>
        <p className="text-xs text-fg-3">{PICTURE_BOOK_COMPATIBILITY_NOTICE}</p>
      </footer>
    </main>
  );
}

export default InteractivePictureBookReader;
