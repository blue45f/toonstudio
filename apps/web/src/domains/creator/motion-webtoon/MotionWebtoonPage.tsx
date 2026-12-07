/**
 * 모션 웹툰 페이지 (`/studio/motion-webtoon`).
 *
 * MotionWebtoonEditor를 호스팅하고 회차를 localStorage에 자동 저장한다.
 * 공유 링크(#motion-episode=<id>)로 들어오면 저장된 회차를 복원한다.
 */

import { Check, FileSpreadsheet, Link2 } from "lucide-react";
import type { JSX } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { MotionInteractiveDirectorPanel } from "./MotionInteractiveDirectorPanel";
import { MotionWebtoonAnimeToonWizard } from "./MotionWebtoonAnimeToonWizard";
import { MotionWebtoonEditor } from "./MotionWebtoonEditor";
import { MotionWebtoonSeriesManagerBar } from "./MotionWebtoonSeriesManagerBar";
import type { MotionAspectRatioId } from "./motion-webtoon-aspect-safezone";
import {
  buildMotionEpisodeCueSheetCsv,
  parseMotionAspectParam,
  parseMotionRigParams,
} from "./motion-webtoon-cuesheet-csv";
import { MOTION_WEBTOON_UI_LABELS } from "./motion-webtoon-labels";
import {
  createMotionId,
  type MotionEpisode,
} from "./motion-webtoon-model";
import {
  loadLastEpisodeId,
  loadMotionEpisode,
  parseShareHashId,
  saveMotionEpisode,
} from "./motion-webtoon-storage";
import "./motion-webtoon.css";

const L = MOTION_WEBTOON_UI_LABELS;

const SCROLL_RIGS = [
  { id: "zdepth-5layer-parallax", ko: "5레이어 Z-Depth 패럴랙스", en: "5-Layer Z-Depth Parallax" },
  { id: "spring-balloon-physics", ko: "스프링 말풍선 물리", en: "Spring Balloon Physics" },
  { id: "camera-shake-haptic", ko: "카메라 셰이크·햅틱 연출", en: "Camera Shake & Haptic Cue" },
] as const;

const SYNC_PACINGS = [
  { id: "scroll-velocity-1to1", ko: "스크롤 속도 1:1 동기화", en: "1:1 Scroll Velocity Sync" },
  { id: "viewport-dwell-trigger", ko: "뷰포트 체류 트리거", en: "Viewport Dwell Trigger" },
  { id: "reduced-motion-safe", ko: "모션 감소 안전 폴백", en: "Reduced-Motion Safe Fallback" },
] as const;

type PageNotice =
  | { readonly kind: "restored" }
  | { readonly kind: "share-not-found" }
  | { readonly kind: "resumed" }
  | null;

function createEmptyEpisode(): MotionEpisode {
  const characterId = createMotionId("char");
  return {
    id: createMotionId("episode"),
    titleKo: "새 회차",
    titleEn: "New episode",
    characters: [
      { id: characterId, nameKo: "주인공", nameEn: "Hero", presetId: "narrator" },
    ],
    cuts: [],
  };
}

interface InitialState {
  readonly episode: MotionEpisode;
  readonly notice: PageNotice;
  /** 공유 회차 복원 저장이 실패했으면 처음부터 저장 실패 안내를 띄운다. */
  readonly saveFailed: boolean;
}

/** 첫 렌더에서 한 번만 초기 상태를 계산한다 (해시 파싱·복원). */
function resolveInitialState(): InitialState {
  if (typeof window === "undefined") {
    return { episode: createEmptyEpisode(), notice: null, saveFailed: false };
  }
  const shareId = parseShareHashId(window.location.hash);
  if (shareId) {
    const shared = loadMotionEpisode(shareId);
    // 해시는 한 번 소비하고 지운다 — 새로고침해도 복원 공지가 반복되지 않는다.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (shared) {
      const saved = saveMotionEpisode(shared);
      return { episode: shared, notice: { kind: "restored" }, saveFailed: !saved };
    }
    const lastId = loadLastEpisodeId();
    const last = lastId ? loadMotionEpisode(lastId) : null;
    return { episode: last ?? createEmptyEpisode(), notice: { kind: "share-not-found" }, saveFailed: false };
  }
  const lastId = loadLastEpisodeId();
  const last = lastId ? loadMotionEpisode(lastId) : null;
  if (last) {
    return { episode: last, notice: { kind: "resumed" }, saveFailed: false };
  }
  return { episode: createEmptyEpisode(), notice: null, saveFailed: false };
}

export function MotionWebtoonPage(): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const initialSearch = typeof window !== "undefined" ? window.location.search : "";
  const initialRigParams = parseMotionRigParams(initialSearch);
  const [scrollRig, setScrollRig] = useState<(typeof SCROLL_RIGS)[number]["id"]>(initialRigParams.scrollRig);
  const [syncPacing, setSyncPacing] = useState<(typeof SYNC_PACINGS)[number]["id"]>(initialRigParams.syncPacing);
  const [aspectRatio, setAspectRatio] = useState<MotionAspectRatioId>(() => parseMotionAspectParam(initialSearch));
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const activeRig = SCROLL_RIGS.find((item) => item.id === scrollRig) ?? SCROLL_RIGS[0];
  const activePacing = SYNC_PACINGS.find((item) => item.id === syncPacing) ?? SYNC_PACINGS[0];
  useDocumentTitle(t("모션 웹툰", "Motion webtoon"));
  const [initial] = useState<InitialState>(resolveInitialState);
  const [notice, setNotice] = useState<PageNotice>(initial.notice);
  // 애니툰 위저드·시즌 매니저가 연 회차 — 동일 회차 ID 재복원 시에도 에디터가 갱신되도록 시퀀스를 함께 키에 둔다.
  const [openedDraft, setOpenedDraft] = useState<MotionEpisode | null>(null);
  const [editorSessionSeq, setEditorSessionSeq] = useState(0);
  const [liveEpisode, setLiveEpisode] = useState<MotionEpisode>(initial.episode);
  // 자동 저장이 실패하면(저장 공간 부족·비공개 모드) 사라지지 않는 안내로 알린다.
  const [saveFailed, setSaveFailed] = useState(initial.saveFailed);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!notice) return;
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 8000);
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, [notice]);

  const latestEpisodeRef = useRef<MotionEpisode>(initial.episode);
  const pendingEpisodeRef = useRef<MotionEpisode | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const flushPendingSave = useCallback((): void => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingEpisodeRef.current;
    if (!pending) return;
    pendingEpisodeRef.current = null;
    setSaveFailed(!saveMotionEpisode(pending));
  }, []);

  // 탭을 닫거나 화면을 떠나면 대기 중인 자동 저장을 즉시 확정한다.
  useEffect(() => flushPendingSave, [flushPendingSave]);

  const handleChange = (episode: MotionEpisode): void => {
    // 키 입력마다 전체 회차를 직렬화해 동기 저장하면 긴 회차에서 입력이 버벅이고,
    // 저장 공간이 찬 뒤에는 입력마다 예외가 반복된다. 마지막 변경만 모아 저장한다.
    latestEpisodeRef.current = episode;
    pendingEpisodeRef.current = episode;
    setLiveEpisode(episode);
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(flushPendingSave, 600);
  };

  const syncRigQuery = (
    nextRig: (typeof SCROLL_RIGS)[number]["id"],
    nextPacing: (typeof SYNC_PACINGS)[number]["id"],
    nextAspect: MotionAspectRatioId = aspectRatio,
  ): void => {
    const params = new URLSearchParams(window.location.search);
    params.set("rig", nextRig);
    params.set("pacing", nextPacing);
    params.set("aspect", nextAspect);
    const qs = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  };

  const handleAspectRatioChange = (nextAspect: MotionAspectRatioId): void => {
    setAspectRatio(nextAspect);
    syncRigQuery(scrollRig, syncPacing, nextAspect);
  };

  const handleCueSheetSessionImport = (session: {
    readonly aspectRatio: MotionAspectRatioId | null;
    readonly scrollRig: (typeof SCROLL_RIGS)[number]["id"] | null;
    readonly syncPacing: (typeof SYNC_PACINGS)[number]["id"] | null;
  }): void => {
    const nextRig = session.scrollRig ?? scrollRig;
    const nextPacing = session.syncPacing ?? syncPacing;
    const nextAspect = session.aspectRatio ?? aspectRatio;
    setScrollRig(nextRig);
    setSyncPacing(nextPacing);
    setAspectRatio(nextAspect);
    syncRigQuery(nextRig, nextPacing, nextAspect);
  };

  const handleCopyMotionShareLink = async (): Promise<void> => {
    flushPendingSave();
    const ep = openedDraft ?? latestEpisodeRef.current;
    saveMotionEpisode(ep);
    const params = new URLSearchParams(window.location.search);
    params.set("rig", scrollRig);
    params.set("pacing", syncPacing);
    params.set("aspect", aspectRatio);
    const shareUrl = `${window.location.origin}${window.location.pathname}?${params.toString()}#motion-episode=${encodeURIComponent(ep.id)}`;
    const ok = await copyText(shareUrl);
    if (ok) {
      setCopiedShareLink(true);
      window.setTimeout(() => setCopiedShareLink(false), 2000);
    }
  };

  const handleExportCueSheetCsv = (): void => {
    const ep = openedDraft ?? latestEpisodeRef.current;
    const csv = buildMotionEpisodeCueSheetCsv(ep, scrollRig, syncPacing, { aspectRatio });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-motion-cuesheet-${ep.id}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const noticeText = (current: Exclude<PageNotice, null>): string => {
    switch (current.kind) {
      case "restored":
        return t(L.pageRestoredNotice.titleKo, L.pageRestoredNotice.titleEn);
      case "share-not-found":
        return t(L.pageShareNotFound.titleKo, L.pageShareNotFound.titleEn);
      case "resumed":
        return t(L.pageResumeNotice.titleKo, L.pageResumeNotice.titleEn);
    }
  };

  return (
    <div className="mw-page">
      {notice && (
        <p className="mw-page-notice" role="status">
          {noticeText(notice)}
        </p>
      )}
      {saveFailed && (
        <p className="mw-page-notice mw-page-notice-warn" role="alert">
          {t(
            "이 브라우저에 자동 저장하지 못했어요. 작업은 이 탭을 닫기 전까지만 유지돼요. 저장 공간이나 비공개 모드 설정을 확인해 주세요.",
            "Couldn't autosave in this browser. Your work stays only until this tab closes — check storage space or private-mode settings.",
          )}
        </p>
      )}
      <details className="mx-auto mt-3 max-w-[80rem] shrink-0 rounded-2xl border border-line bg-card px-4"><summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-fg">{pickLang("스크롤·깊이 고급 설정", "Advanced scroll and depth settings")}</summary><section
        data-testid="motion-webtoon-rea-parallax-bar"
        data-own-control-size=""
        aria-label={pickLang("모션 웹툰 패럴랙스 및 스크롤 리그 워크벤치", "Motion Webtoon Parallax & Scroll Rig Workbench")}
        className="pb-4 pt-1"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-xs font-semibold text-pigment-3d">
              {pickLang("모션 웹툰 · 스크롤 패럴랙스 리그", "Motion Webtoon · Scroll Parallax Rig")}
            </p>
            <p className="mt-2 text-xs font-semibold text-fg">
              {pickLang(
                "여러 겹의 Z-Depth 패럴랙스에 스크롤 속도와 머무는 시간에 맞춘 페이싱을 실시간으로 더해요.",
                "Compose multi-layer Z-depth parallax rigs with scroll velocity and viewport dwell pacing.",
              )}
            </p>
          </div>
          <span className="rounded-lg bg-raised/65 px-3 py-1.5 font-mono text-xs text-fg-2">
            Rive · Spine 2D · Live2D Cubism · Naver Smartoon/Effectoon
          </span>
        </div>
        <div
          role="group"
          aria-label={pickLang("스크롤 리그 프리셋", "Scroll Rig Presets")}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("스크롤 리그:", "Scroll Rig:")}
          </span>
          {SCROLL_RIGS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`motion-rea-rig-${item.id}`}
              aria-pressed={scrollRig === item.id}
              onClick={() => { setScrollRig(item.id); syncRigQuery(item.id, syncPacing); }}
              className={
                scrollRig === item.id
                  ? "min-h-11 min-w-11 rounded-xl bg-[var(--spectrum-pigment-3d-soft)] px-3.5 py-2 text-xs font-semibold text-pigment-3d ring-1 ring-inset ring-[var(--spectrum-pigment-3d-border)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "min-h-11 min-w-11 rounded-xl bg-raised/65 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {pickLang(item.ko, item.en)}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label={pickLang("동기화 페이싱 프리셋", "Sync Pacing Presets")}
          className="mt-2 flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("동기화 페이싱:", "Sync Pacing:")}
          </span>
          {SYNC_PACINGS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`motion-rea-pacing-${item.id}`}
              aria-pressed={syncPacing === item.id}
              onClick={() => { setSyncPacing(item.id); syncRigQuery(scrollRig, item.id); }}
              className={
                syncPacing === item.id
                  ? "min-h-11 min-w-11 rounded-xl bg-[var(--spectrum-pigment-draw-soft)] px-3.5 py-2 text-xs font-semibold text-pigment-draw ring-1 ring-inset ring-[var(--spectrum-pigment-draw-border)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "min-h-11 min-w-11 rounded-xl bg-raised/65 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {pickLang(item.ko, item.en)}
            </button>
          ))}
        </div>
        <p
          data-testid="motion-webtoon-rea-status"
          aria-live="polite"
          className="mt-3 rounded-xl bg-raised/65 px-3 py-1.5 font-mono text-xs text-fg-2"
        >
          {pickLang(
            `리그: ${activeRig.ko} (${scrollRig}) · 페이싱: ${activePacing.ko} (${syncPacing})`,
            `Rig: ${activeRig.en} (${scrollRig}) · Pacing: ${activePacing.en} (${syncPacing})`,
          )}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="motion-webtoon-copy-share-link"
            onClick={() => { void handleCopyMotionShareLink(); }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {copiedShareLink ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {pickLang(
              copiedShareLink ? "공유 링크 복사됨" : "회차 공유 링크 복사",
              copiedShareLink ? "Share Link Copied" : "Copy Episode Share Link",
            )}
          </button>
          <button
            type="button"
            data-testid="motion-webtoon-export-csv"
            onClick={handleExportCueSheetCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <FileSpreadsheet size={14} aria-hidden="true" />
            {pickLang("연출 큐시트 CSV", "Export Cue Sheet CSV")}
          </button>
        </div>
      </section></details>
      <MotionWebtoonAnimeToonWizard
        onOpenDraft={(draft) => {
          latestEpisodeRef.current = draft;
          setOpenedDraft(draft);
          setEditorSessionSeq((n) => n + 1);
          setLiveEpisode(draft);
          setNotice(null);
        }}
      />
      <MotionWebtoonSeriesManagerBar
        currentEpisode={liveEpisode}
        aspectRatio={aspectRatio}
        scrollRig={scrollRig}
        syncPacing={syncPacing}
        onFlushPendingSave={flushPendingSave}
        onOpenEpisode={(restored) => {
          latestEpisodeRef.current = restored.episode;
          setOpenedDraft(restored.episode);
          setEditorSessionSeq((n) => n + 1);
          setLiveEpisode(restored.episode);
          setNotice(null);
          if (restored.aspectRatio || restored.scrollRig || restored.syncPacing) {
            handleCueSheetSessionImport({
              aspectRatio: restored.aspectRatio ?? null,
              scrollRig: restored.scrollRig ?? null,
              syncPacing: restored.syncPacing ?? null,
            });
          }
        }}
      />
      <MotionWebtoonEditor
        aspectRatio={aspectRatio}
        onAspectRatioChange={handleAspectRatioChange}
        onCueSheetSessionImport={handleCueSheetSessionImport}
        key={`${openedDraft?.id ?? initial.episode.id}:${editorSessionSeq}`}
        initialEpisode={openedDraft ?? initial.episode}
        onChange={handleChange}
      />
      <MotionInteractiveDirectorPanel episode={liveEpisode} />
    </div>
  );
}
