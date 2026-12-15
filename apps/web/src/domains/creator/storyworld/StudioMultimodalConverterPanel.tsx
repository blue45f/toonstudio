import { BookOpenText, Check, Clapperboard, Copy, Download, Film, Layers } from "lucide-react";
import { useMemo, useState } from "react";

import type { PendingMotionTimelineSeedPayload } from "../editorial-remix/storyboard/motion-timeline-bridge";
import type { PendingStudioScriptSeedPayload } from "../lettering/studio-pending-script-seed";
import {
  compileStoryToProductionFormats,
  compileWebtoonToWebNovelProse,
  parseStoryOrMarkupToBidirectionalPanels,
  stageStoryToCanvasScriptSeed,
  stageStoryToMotionSeed,
  type BidirectionalStoryPanel,
} from "./studio-bidirectional-story-bridge";

type ConverterTabId = "webnovel" | "production";

export interface StudioMultimodalConverterPanelProps {
  readonly workTitle: string;
  readonly initialSourceText?: string;
  readonly initialPanels?: readonly BidirectionalStoryPanel[];
  readonly onInsertCanvasCuts?: (seed: PendingStudioScriptSeedPayload) => void;
  readonly onOpenMotionWebtoon?: (seed: PendingMotionTimelineSeedPayload) => void;
}

const DEFAULT_MARKUP_INPUT = [
  "[장면] 비 오는 골목길 · 밤",
  "[컷 1 · WS] 빗물이 고인 아스팔트 위에 네온 간판 불빛이 흔들린다.",
  "서연: 사라진 원고의 마지막 페이지가 왜 이 서점에 있는 거죠?",
  "효과음: 쏴아아",
  "[컷 2 · MCU] 낡은 책상 뒤편에서 주인이 우산을 접으며 고개를 든다.",
  "서점 주인: 그 원고는 주인이 직접 찾으러 올 때까지 맡아 둔 겁니다.",
  "[컷 3 · CU] 서연이 빗방울이 맺힌 표지를 조심스럽게 펼쳐 든다.",
  "서연: 이건… 내가 아직 쓰지 않은 결말이야.",
].join("\n");

function downloadTextFile(filename: string, mimeType: string, content: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(href);
}

export function StudioMultimodalConverterPanel({
  workTitle,
  initialSourceText,
  initialPanels,
  onInsertCanvasCuts,
  onOpenMotionWebtoon,
}: StudioMultimodalConverterPanelProps) {
  const [activeTab, setActiveTab] = useState<ConverterTabId>("webnovel");
  const [genre, setGenre] = useState("미스터리 드라마");
  const [episodeNumber, setEpisodeNumber] = useState(1);
  const [markupInput, setMarkupInput] = useState(
    () => (initialSourceText && initialSourceText.trim().length > 0 ? initialSourceText : DEFAULT_MARKUP_INPUT),
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedKind, setCopiedKind] = useState<string | null>(null);

  const resolvedPanels = useMemo(
    () =>
      initialPanels && initialPanels.length > 0 && markupInput === initialSourceText
        ? initialPanels
        : parseStoryOrMarkupToBidirectionalPanels(markupInput),
    [initialPanels, initialSourceText, markupInput],
  );

  const webNovelOutput = useMemo(
    () =>
      compileWebtoonToWebNovelProse({
        title: workTitle,
        genre,
        episodeNumber,
        panels: resolvedPanels,
      }),
    [episodeNumber, genre, resolvedPanels, workTitle],
  );

  const productionOutput = useMemo(
    () =>
      compileStoryToProductionFormats({
        title: workTitle,
        genre,
        panels: resolvedPanels,
      }),
    [genre, resolvedPanels, workTitle],
  );

  const handleCopy = async (kind: string, content: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
      }
      setCopiedKind(kind);
      setStatusMessage(`${kind} 내용을 클립보드에 복사했어요.`);
      setTimeout(() => setCopiedKind(null), 1800);
    } catch {
      setStatusMessage("클립보드 복사를 사용할 수 없어 파일 저장을 이용해 주세요.");
    }
  };

  const handleStageCanvasCuts = () => {
    const seed = stageStoryToCanvasScriptSeed({ title: workTitle, panels: resolvedPanels });
    onInsertCanvasCuts?.(seed);
    setStatusMessage(`${seed.cutCount}컷 구성과 대사를 스튜디오 캔버스 대기열에 담았어요.`);
  };

  const handleOpenMotionWebtoon = () => {
    const staged = stageStoryToMotionSeed(productionOutput.motionSeed);
    onOpenMotionWebtoon?.(staged);
    setStatusMessage(
      `${staged.episode.cuts.length}컷 모션 웹툰 타임라인(${staged.totalDurationSeconds}초)을 준비했어요.`,
    );
  };

  const safeFileBase = (workTitle.trim() || "story").replace(/[^a-zA-Z0-9가-힣_-]+/gu, "_");

  return (
    <section
      aria-label="멀티모달 양방향 스토리 변환기"
      data-testid="multimodal-story-converter-panel"
      className="mt-4 space-y-4 rounded-2xl border border-line/80 bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent">
            <Film size={12} aria-hidden="true" />
            양방향 IP 멀티모달 브리지
          </span>
          <h4 className="mt-1.5 text-sm font-bold text-fg [word-break:keep-all]">
            웹소설 · 웹툰 · 드라마 · 영화 · 애니메이션 원소스 변환
          </h4>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            컷 구성과 대사를 웹소설 연재 원고, WriterRoom JSON, Fountain 대본, 샷리스트, 모션 웹툰 타임라인으로 즉시 전환합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="멀티모달 변환 출력 모드">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "webnovel"}
            data-testid="converter-tab-webnovel"
            onClick={() => setActiveTab("webnovel")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors [word-break:keep-all] ${
              activeTab === "webnovel"
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
            }`}
          >
            <BookOpenText size={14} aria-hidden="true" />
            웹툰 → 웹소설 역변환
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "production"}
            data-testid="converter-tab-production"
            onClick={() => setActiveTab("production")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors [word-break:keep-all] ${
              activeTab === "production"
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
            }`}
          >
            <Clapperboard size={14} aria-hidden="true" />
            드라마 · 영화 · 애니 변환
          </button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="space-y-2.5 rounded-xl border border-line/70 bg-panel/60 p-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="multimodal-genre" className="block text-[11px] font-semibold text-fg-2">
                작품 장르
              </label>
              <input
                id="multimodal-genre"
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg outline-none focus:border-accent"
              />
            </div>
            <div>
              <label htmlFor="multimodal-episode" className="block text-[11px] font-semibold text-fg-2">
                회차 번호
              </label>
              <input
                id="multimodal-episode"
                type="number"
                min={1}
                value={episodeNumber}
                onChange={(e) => setEpisodeNumber(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs tabular-nums text-fg outline-none focus:border-accent"
              />
            </div>
          </div>

          <div>
            <label htmlFor="multimodal-markup-input" className="block text-[11px] font-semibold text-fg-2">
              원고 · 컷 대본 입력 ([장면], [컷 N · 샷], 화자: 대사, 효과음: 지원)
            </label>
            <textarea
              id="multimodal-markup-input"
              data-testid="multimodal-markup-input"
              rows={7}
              value={markupInput}
              onChange={(e) => setMarkupInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-card p-2.5 font-mono text-xs leading-relaxed text-fg outline-none focus:border-accent"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              data-testid="converter-insert-canvas-btn"
              onClick={handleStageCanvasCuts}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent transition-opacity hover:opacity-95 [word-break:keep-all]"
            >
              <Layers size={14} aria-hidden="true" />
              캔버스 컷 넣기
            </button>
            <button
              type="button"
              data-testid="converter-stage-motion-btn"
              onClick={handleOpenMotionWebtoon}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-bold text-accent transition-colors hover:brightness-110 [word-break:keep-all]"
            >
              <Film size={14} aria-hidden="true" />
              모션 웹툰 시드 준비
            </button>
            <a
              href="/studio/motion-webtoon"
              data-testid="converter-open-motion-link"
              onClick={() => stageStoryToMotionSeed(productionOutput.motionSeed)}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised [word-break:keep-all]"
            >
              모션 웹툰 열기
            </a>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-line/70 bg-panel/60 p-3">
          {activeTab === "webnovel" ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-xs font-bold text-fg">{webNovelOutput.chapterHeading}</strong>
                <span
                  data-testid="converter-webnovel-stats"
                  className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-accent"
                >
                  {webNovelOutput.stats.beatPacingSummaryKo}
                </span>
              </div>

              <pre
                data-testid="converter-webnovel-preview"
                className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-card p-3 text-xs leading-6 text-fg"
              >
                {webNovelOutput.proseTxt}
              </pre>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopy("웹소설 원고", webNovelOutput.proseTxt)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  {copiedKind === "웹소설 원고" ? <Check size={13} /> : <Copy size={13} />}
                  TXT 복사
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile(`${safeFileBase}.txt`, "text/plain;charset=utf-8", webNovelOutput.proseTxt)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  <Download size={13} />
                  .txt 저장
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile(`${safeFileBase}.md`, "text/markdown;charset=utf-8", webNovelOutput.markdownText)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  <Download size={13} />
                  .md 저장
                </button>
                <button
                  type="button"
                  data-testid="converter-download-writerroom-json"
                  onClick={() => downloadTextFile(`${safeFileBase}-writerroom.json`, "application/json;charset=utf-8", webNovelOutput.writerRoomJson)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  <Download size={13} />
                  WriterRoom JSON
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-xs font-bold text-fg">
                  드라마 .fountain 대본 · 샷리스트 · 애니메틱
                </strong>
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-accent">
                  {productionOutput.shotlist.length}샷 · {productionOutput.motionSeed.totalDurationSeconds}초 애니메틱
                </span>
              </div>

              <pre
                data-testid="converter-fountain-preview"
                className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-card p-3 font-mono text-xs leading-relaxed text-fg"
              >
                {productionOutput.fountainScript}
              </pre>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopy("Fountain 대본", productionOutput.fountainScript)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  {copiedKind === "Fountain 대본" ? <Check size={13} /> : <Copy size={13} />}
                  Fountain 복사
                </button>
                <button
                  type="button"
                  data-testid="converter-download-fountain"
                  onClick={() => downloadTextFile(`${safeFileBase}.fountain`, "text/plain;charset=utf-8", productionOutput.fountainScript)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  <Download size={13} />
                  .fountain 저장
                </button>
                <button
                  type="button"
                  data-testid="converter-download-shotlist-csv"
                  onClick={() => downloadTextFile(`${safeFileBase}-shotlist.csv`, "text/csv;charset=utf-8", productionOutput.shotlistCsv)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  <Download size={13} />
                  샷리스트 CSV
                </button>
                <button
                  type="button"
                  data-testid="converter-download-shotlist-json"
                  onClick={() => downloadTextFile(`${safeFileBase}-shotlist.json`, "application/json;charset=utf-8", productionOutput.shotlistJson)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                >
                  <Download size={13} />
                  샷리스트 JSON
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {statusMessage ? (
        <p data-testid="converter-status-banner" role="status" className="text-xs font-semibold text-good [word-break:keep-all]">
          {statusMessage}
        </p>
      ) : null}
    </section>
  );
}

export default StudioMultimodalConverterPanel;
