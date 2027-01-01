import { SlidersHorizontal, TriangleAlert, X } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import {
  localSpatialImage, nextSpatialPanel, parseSpatialBook,
  SPATIAL_MAX_AUDIO_BYTES, SPATIAL_MAX_BOOK_BYTES, SPATIAL_MAX_PANELS,
  type SpatialBook, type SpatialPanel,
} from "./spatial-book";
import { spatialBookVtt } from "./spatial-book-captions";
import {
  parseSpatialReaderSearch, SPATIAL_CURVATURE_MODES, SPATIAL_GAZE_FOCUSES,
} from "./spatial-reader-csv";
import { fallbackPanelImage } from "./spatial-reader-fallback-panel-image";
import type { SpatialReaderRuntime } from "./spatial-reader-runtime";
import type { SpatialFocus, SpatialSurface } from "./spatial-reader-surface";
import { createSampleSpatialBook, type SpatialSampleCopy } from "./spatial-sample-book";
import { SpatialReaderAmbientStrip } from "./SpatialReaderAmbientStrip";
import { SpatialReaderEditPanel } from "./SpatialReaderEditPanel";
import { SpatialReaderIntro } from "./SpatialReaderIntro";
import { SpatialReaderViewer, type SpatialView, type XrMode, type XrSupport } from "./SpatialReaderViewer";
import { SpatialReaderViewSettingsBar } from "./SpatialReaderViewSettingsBar";
import { SpatialAutoAudioPulseBar } from "./SpatialReaderVisualGlyphs";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type SpatialReaderFactory = typeof import("./spatial-reader-runtime")["createSpatialReader"];

/** 여러 장을 한 번에 열 때 이미지 데이터 총량 상한(작품 파일 상한보다 여유를 둔다). */
const MAX_TOTAL_IMAGE_CHARS = 64_000_000;
const DEFAULT_PANEL_SECONDS = 6;
const MS_PER_SECOND = 1000;
const DEFAULT_AR_SCALE = 0.65;

function savedIndex(book: SpatialBook): number {
  try {
    return nextSpatialPanel(Number(localStorage.getItem(`toonstudio-spatial-progress:${book.id}`)) || 0, 0, book.panels.length);
  } catch {
    return 0;
  }
}

function downloadBook(book: SpatialBook): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(parseSpatialBook(book))], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "toonstudio-spatial-book.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export function StudioSpatialReaderPage() {
  const bt = useBilingual("StudioSpatialReader");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const initialSearch = useMemo(
    () => parseSpatialReaderSearch(typeof window === "undefined" ? "" : window.location.search),
    [],
  );
  const [curvatureMode, setCurvatureMode] = useState<SpatialSurface>(initialSearch.curve);
  const [gazeFocus, setGazeFocus] = useState<SpatialFocus>(initialSearch.gaze);
  const [copiedPresetLink, setCopiedPresetLink] = useState(false);
  const activeCurvature = SPATIAL_CURVATURE_MODES.find((item) => item.id === curvatureMode) ?? SPATIAL_CURVATURE_MODES[0];
  const activeGaze = SPATIAL_GAZE_FOCUSES.find((item) => item.id === gazeFocus) ?? SPATIAL_GAZE_FOCUSES[0];
  const [book, setBook] = useState<SpatialBook | null>(null);
  const [index, setIndex] = useState(0);
  const [view, setView] = useState<SpatialView>("2d");
  const [auto, setAuto] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scale, setScale] = useState(DEFAULT_AR_SCALE);
  const [runtimeReady, setRuntimeReady] = useState(false);
  const [xr, setXr] = useState<XrSupport>({ vr: null, ar: null });
  const [captionUrl, setCaptionUrl] = useState("");
  const [openedBookVersion, setOpenedBookVersion] = useState(0);
  const [brokenPanelIds, setBrokenPanelIds] = useState<string[]>([]);
  const [panelFilter, setPanelFilter] = useState("");
  const [panelFilterOpen, setPanelFilterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const runtime = useRef<SpatialReaderRuntime | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const viewerHeading = useRef<HTMLHeadingElement>(null);
  const panelFilterInputRef = useRef<HTMLInputElement>(null);
  const curveChipRefs = useRef<Record<SpatialSurface, HTMLButtonElement | null>>({
    "cylinder-90deg-canopy": null,
    "dome-120deg-cinema": null,
    "floating-panel-stack": null,
  });
  const gazeChipRefs = useRef<Record<SpatialFocus, HTMLButtonElement | null>>({
    "pointed-panel": null,
    "all-panels": null,
    "current-panel": null,
  });
  const loadGeneration = useRef(0);
  const committedOpenVersion = useRef(0);
  const bookRef = useRef<SpatialBook | null>(book);
  const panel = book?.panels[index];
  const openedBookId = book?.id ?? null;

  useEffect(() => {
    if (committedOpenVersion.current === openedBookVersion) bookRef.current = book;
  }, [book, openedBookVersion]);

  useEffect(() => {
    setPanelFilter("");
    setPanelFilterOpen(false);
    const heading = viewerHeading.current;
    if (!openedBookId || !heading) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    heading.scrollIntoView?.({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    heading.focus({ preventScroll: true });
  }, [openedBookId, openedBookVersion]);

  useEffect(() => {
    if (!book?.audio) {
      setCaptionUrl("");
      return;
    }
    const url = URL.createObjectURL(new Blob([spatialBookVtt(book)], { type: "text/vtt" }));
    setCaptionUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [book]);

  const createRuntime = useEffectEvent((factory: SpatialReaderFactory, element: HTMLElement, target: SpatialBook) => {
    const created = factory(element, target, index, setIndex, setStatus, (message) => {
      setError(message);
      setView("2d");
    });
    created.setScale(scale);
    created.setPresentation(curvatureMode, gazeFocus);
    return created;
  });

  useEffect(() => {
    const element = host.current;
    if (!book || view !== "spatial" || !element) return;
    let disposed = false;
    let current: SpatialReaderRuntime | null = null;
    setRuntimeReady(false);
    void import("./spatial-reader-runtime")
      .then(({ createSpatialReader }) => {
        if (disposed) return;
        current = createRuntime(createSpatialReader, element, book);
        runtime.current = current;
        setRuntimeReady(true);
      })
      .catch((cause: unknown) => {
        if (disposed) return;
        setError(errorText(cause, bt("공간 화면을 준비하지 못했어요. 일반 보기로 전환했어요.", "Couldn't prepare the spatial view. Switched to the flat view.")));
        setView("2d");
      });
    return () => {
      disposed = true;
      current?.destroy();
      if (runtime.current === current) runtime.current = null;
    };
  }, [book, bt, view]);

  useEffect(() => {
    runtime.current?.setPresentation(curvatureMode, gazeFocus);
  }, [curvatureMode, gazeFocus]);

  useEffect(() => {
    if (book) {
      try {
        localStorage.setItem(`toonstudio-spatial-progress:${book.id}`, String(index));
      } catch { /* Reading never depends on browser storage. */ }
    }
  }, [book, index]);

  useEffect(() => {
    if (!book || !auto) return;
    const seconds = book.panels[index]?.seconds ?? DEFAULT_PANEL_SECONDS;
    const timer = setTimeout(() => {
      if (document.hidden || index >= book.panels.length - 1) {
        setAuto(false);
        audio.current?.pause();
        return;
      }
      const next = index + 1;
      runtime.current?.focus(next);
      setIndex(next);
    }, seconds * MS_PER_SECOND);
    return () => clearTimeout(timer);
  }, [auto, book, index]);

  function dismissError() {
    setError("");
    queueMicrotask(() => {
      if (bookRef.current && viewerHeading.current) {
        viewerHeading.current.focus({ preventScroll: true });
        return;
      }
      // 접힌 설정 안의 단추는 초점을 받지 못하므로 접기 제목으로 보낸다.
      const chip = curveChipRefs.current[curvatureMode];
      const folded = chip?.closest("details:not([open])");
      (folded?.querySelector("summary") ?? chip)?.focus();
    });
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "Escape") {
      if (error) {
        event.preventDefault();
        dismissError();
        return;
      }
      if (panelFilter || panelFilterOpen) {
        event.preventDefault();
        setPanelFilter("");
        setPanelFilterOpen(false);
        viewerHeading.current?.focus({ preventScroll: true });
        return;
      }
    }
    if (!book) return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement
      || target instanceof HTMLTextAreaElement
      || target instanceof HTMLSelectElement
      || target instanceof HTMLAudioElement
      || (target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('[data-testid="spatial-reader-rea-webxr-fov-bar"]'))))
    ) {
      return;
    }
    if (event.key === "/") {
      event.preventDefault();
      event.stopImmediatePropagation();
      setPanelFilterOpen(true);
      queueMicrotask(() => panelFilterInputRef.current?.focus());
      return;
    }
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home"
      ? 0
      : event.key === "End"
        ? book.panels.length - 1
        : nextSpatialPanel(index, event.key === "ArrowRight" ? 1 : -1, book.panels.length);
    runtime.current?.focus(next);
    setIndex(next);
    setAuto(false);
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onKeyDown(event);
    const onVisibility = () => {
      if (document.hidden) {
        setAuto(false);
        audio.current?.pause();
      }
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const system = typeof navigator === "undefined" ? undefined : navigator.xr;
    if (!window.isSecureContext || !system) {
      setXr({ vr: false, ar: false });
      return;
    }
    void Promise.all([
      system.isSessionSupported("immersive-vr").catch(() => false),
      system.isSessionSupported("immersive-ar").catch(() => false),
    ]).then(([vr, ar]) => {
      if (!cancelled) setXr({ vr, ar });
    });
    return () => { cancelled = true; };
  }, []);

  async function openWith(load: () => Promise<{ book: SpatialBook; index: number; message: string } | null>, fallback: string) {
    const version = ++loadGeneration.current;
    setBusy(true);
    setError("");
    setStatus("");
    setAuto(false);
    try {
      const result = await load();
      if (!result || version !== loadGeneration.current) return;
      // 첫 이미지 오류가 커밋 직후 발생해도 원본 검증과 오류 기록을 잃지 않는다.
      committedOpenVersion.current = version;
      bookRef.current = result.book;
      setOpenedBookVersion(version);
      setBrokenPanelIds([]);
      setBook(result.book);
      setIndex(result.index);
      setStatus(result.message);
    } catch (cause) {
      if (version === loadGeneration.current) setError(errorText(cause, fallback));
    } finally {
      if (version === loadGeneration.current) setBusy(false);
    }
  }

  function openImages(files: File[]) {
    const version = loadGeneration.current + 1;
    void openWith(async () => {
      if (!files.length || files.length > SPATIAL_MAX_PANELS) throw new Error(bt("1~32컷을 선택해 주세요.", "Choose 1–32 panels."));
      const panels: SpatialPanel[] = [];
      let total = 0;
      for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }))) {
        const src = await localSpatialImage(file);
        if (version !== loadGeneration.current) return null;
        total += src.length;
        if (total > MAX_TOTAL_IMAGE_CHARS) throw new Error(bt("이미지 총량이 너무 커요. 작품을 나누어 주세요.", "The images are too large in total. Split the work."));
        panels.push({
          id: crypto.randomUUID(),
          title: file.name.replace(/\.[^.]+$/u, "").slice(0, 120),
          caption: "",
          alt: file.name.slice(0, 120),
          src,
          seconds: DEFAULT_PANEL_SECONDS,
          layers: [],
        });
      }
      const next = parseSpatialBook({ format: "toonstudio-spatial-book", version: 1, id: crypto.randomUUID(), title: bt("나의 공간 웹툰", "My spatial webtoon"), panels });
      return { book: next, index: 0, message: "" };
    }, bt("이미지를 열지 못했어요.", "Couldn't open the images."));
  }

  function openBook(file: File) {
    void openWith(async () => {
      if (file.size > SPATIAL_MAX_BOOK_BYTES) throw new Error(bt("공간 웹툰 파일은 80MB 이하여야 해요.", "Spatial webtoon files must be 80MB or smaller."));
      const rawText = (await file.text()).trim();
      if (!rawText) {
        throw new Error(bt("비어 있는 파일이에요. 1~32컷의 공간 웹툰 파일을 사용해 주세요.", "The file is empty. Please use a 1–32 panel spatial webtoon file."));
      }
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        throw new Error(bt("손상된 JSON 파일이에요. 1~32컷의 공간 웹툰 파일을 사용해 주세요.", "The JSON file is corrupted. Please use a 1–32 panel spatial webtoon file."));
      }
      const next = parseSpatialBook(parsedJson);
      return { book: next, index: savedIndex(next), message: "" };
    }, bt("공간 웹툰을 열지 못했어요.", "Couldn't open the spatial webtoon."));
  }

  function openSample() {
    const copy: SpatialSampleCopy = {
      bookTitle: bt("샘플 공간 웹툰 · 예시", "Sample spatial webtoon · example"),
      panels: [
        { title: bt("고백", "Confession"), caption: bt("두근거려… 오늘은 고백하는 날이야.", "My heart is pounding… today I confess."), alt: bt("비 오는 날 우체통에 편지를 넣는 작가", "Posting a letter in the rain") },
        { title: bt("위기", "Danger"), caption: bt("조심해! 뒤에 뭔가 있어!", "Watch out! Something is behind you!"), alt: bt("빗속 부두를 걷는 작가와 뒤따라오는 갈매기", "Walking a rainy pier with a seagull right behind") },
        { title: bt("축하", "Celebration"), caption: bt("정말 행복해! 우리가 해냈어!", "I'm so happy! We did it!"), alt: bt("햇살 아래 답장을 읽으며 웃는 작가", "Smiling over a reply in the sunshine") },
      ],
    };
    void openWith(async () => {
      const next = await createSampleSpatialBook(copy);
      return { book: next, index: 0, message: "" };
    }, bt("샘플 작품을 만들지 못했어요.", "Couldn't build the sample work."));
  }

  function focus(next: number) {
    if (!book) return;
    const clamped = nextSpatialPanel(next, 0, book.panels.length);
    runtime.current?.focus(clamped);
    setIndex(clamped);
    setAuto(false);
  }

  function updatePanel(update: Partial<SpatialPanel>) {
    setBook((current) => current ? { ...current, panels: current.panels.map((item, i) => (i === index ? { ...item, ...update } : item)) } : null);
  }

  function toggleAuto() {
    if (auto) {
      setAuto(false);
      audio.current?.pause();
      return;
    }
    setAuto(true);
    if (audio.current) void audio.current.play().catch(() => setStatus(bt("음악은 재생 버튼을 눌러 시작해 주세요.", "Press play to start the music.")));
  }

  async function enter(mode: XrMode) {
    setError("");
    setAuto(false);
    try {
      if (!runtime.current) throw new Error(bt("먼저 공간 보기를 켠 뒤 AR/VR 버튼을 눌러주세요.", "Turn on the spatial view before pressing AR/VR."));
      await runtime.current.enter(mode);
    } catch (cause) {
      setError(errorText(cause, bt("이 기기에서 공간 세션을 열지 못했어요. 일반 감상은 사용할 수 있어요.", "Couldn't start an immersive session on this device. Flat reading still works.")));
    }
  }

  function addLayer(file: File) {
    if (!panel) return;
    const id = panel.id;
    void localSpatialImage(file)
      .then((src) => {
        const current = bookRef.current;
        if (!current || !current.panels.some((item) => item.id === id)) return;
        setBook(parseSpatialBook({
          ...current,
          panels: current.panels.map((item) => (item.id === id ? { ...item, layers: [...item.layers, { src, depth: 0.12 }] } : item)),
        }));
      })
      .catch((cause: unknown) => setError(errorText(cause, bt("레이어를 추가하지 못했어요.", "Couldn't add the layer."))));
  }

  function attachAudio(file: File) {
    if (!book) return;
    if (file.size > SPATIAL_MAX_AUDIO_BYTES) {
      setError(bt("오디오는 10MB 이하여야 해요.", "Audio must be 10MB or smaller."));
      return;
    }
    const id = book.id;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const current = bookRef.current;
        if (current?.id !== id) return;
        setBook(parseSpatialBook({ ...current, audio: reader.result }));
      } catch (cause) {
        setError(errorText(cause, bt("오디오를 넣지 못했어요.", "Couldn't embed the audio.")));
      }
    };
    reader.onerror = () => setError(bt("오디오를 읽지 못했어요.", "Couldn't read the audio."));
    reader.readAsDataURL(file);
  }

  const viewerBook: SpatialBook | null = book
    ? {
        ...book,
        title: book.title.trim() || bt("제목 없는 공간 웹툰", "Untitled spatial webtoon"),
        panels: book.panels.map((item, i) => {
          const fallbackTitle = item.title.trim() || (isKo ? `${i + 1}번째 컷` : `Panel ${i + 1}`);
          const baseAlt = item.alt.trim() || fallbackTitle;
          const isBroken = brokenPanelIds.includes(item.id);
          return {
            ...item,
            title: fallbackTitle,
            alt: isBroken
              ? `${bt("[이미지 로드 실패 대체 표시] ", "[Broken image fallback] ")}${baseAlt}`
              : baseAlt,
            src: isBroken ? fallbackPanelImage(isKo) : item.src,
          };
        }),
      }
    : null;
  const viewerPanel = viewerBook?.panels[index];
  const normalizedPanelFilter = panelFilter.trim().toLowerCase();
  const showPanelFilter = Boolean(viewerBook && (viewerBook.panels.length > 6 || panelFilterOpen || normalizedPanelFilter.length > 0));
  const matchingPanels = viewerBook
    ? viewerBook.panels
        .map((item, panelIndex) => ({ item, panelIndex }))
        .filter(({ item, panelIndex }) => (
          !normalizedPanelFilter
          || String(panelIndex + 1) === normalizedPanelFilter
          || item.title.toLowerCase().includes(normalizedPanelFilter)
          || item.caption.toLowerCase().includes(normalizedPanelFilter)
          || item.alt.toLowerCase().includes(normalizedPanelFilter)
        ))
    : [];

  return (
    <div className="mx-auto flex w-full max-w-[1400px] min-w-0 flex-col gap-4 px-4 py-4 [overflow-wrap:anywhere] sm:px-6">
      <SpatialReaderIntro busy={busy} onOpenImages={openImages} onOpenBook={openBook} onOpenSample={openSample} />

      <SpatialReaderAmbientStrip
        curvatureLabel={pickLang(activeCurvature.ko, activeCurvature.en)}
        gazeLabel={pickLang(activeGaze.ko, activeGaze.en)}
        panelCount={book?.panels.length ?? 0}
      />

      {error ? (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-bad/40 bg-bad/10 p-4">
          <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-bad" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-fg">{bt("문제가 생겼어요", "Something went wrong")}</p>
            <p className="mt-1 break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-fg-2">{error}</p>
          </div>
          <button
            type="button"
            onClick={dismissError}
            aria-label={bt("안내 닫기", "Dismiss")}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      ) : null}

      {busy || status ? (
        <p role="status" className="text-sm text-fg-2">
          {busy ? bt("작품을 읽는 중…", "Reading the work…") : status}
        </p>
      ) : null}

      {busy && !book ? (
        <div aria-hidden className="grid gap-3">
          <span className="skeleton block h-[min(60dvh,520px)] rounded-3xl" />
          <span className="skeleton block h-16 rounded-2xl" />
        </div>
      ) : null}

      {book && panel && viewerBook && viewerPanel ? (
        <>
          {showPanelFilter ? (
            <div
              data-testid="spatial-reader-panel-filter-bar"
              className="flex flex-col gap-3 rounded-2xl border border-line bg-card/70 p-4"
            >
              <input
                ref={panelFilterInputRef}
                type="search"
                value={panelFilter}
                onChange={(event) => setPanelFilter(event.target.value)}
                aria-label={bt("컷 제목·대사 필터", "Filter panels by title or dialogue")}
                placeholder={bt("컷 번호·제목·대사로 찾기", "Filter by panel number, title, or dialogue")}
                data-testid="spatial-reader-panel-filter-input"
                className="min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg placeholder:text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />

              {normalizedPanelFilter ? (
                matchingPanels.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2" role="group" aria-label={bt("필터된 컷 바로가기", "Filtered panels")}>
                    {matchingPanels.map(({ item, panelIndex }) => (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`spatial-reader-filtered-panel-${panelIndex + 1}`}
                        aria-pressed={panelIndex === index}
                        onClick={() => focus(panelIndex)}
                        className="inline-flex min-h-11 min-w-11 [min-block-size:2.75rem]! [min-inline-size:2.75rem]! items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <span className="numeral text-accent">#{panelIndex + 1}</span>
                        <span className="break-words [overflow-wrap:anywhere]">{item.title}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="spatial-reader-filter-empty"
                    className="flex flex-col items-start justify-between gap-2 rounded-xl border border-dashed border-line bg-panel/60 p-3 sm:flex-row sm:items-center"
                  >
                    <p className="text-xs text-fg-2">
                      {bt(
                        "조건에 맞는 컷이 없어요 (0건). 현재 감상 중인 컷 위치는 그대로 유지돼요.",
                        "No panels match the filter (0 results). Your current panel position is preserved.",
                      )}
                    </p>
                    <button
                      type="button"
                      data-testid="spatial-reader-filter-reset"
                      onClick={() => {
                        setPanelFilter("");
                        setPanelFilterOpen(false);
                        viewerHeading.current?.focus({ preventScroll: true });
                      }}
                      className="inline-flex min-h-11 min-w-11 [min-block-size:2.75rem]! [min-inline-size:2.75rem]! shrink-0 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      {bt("필터 초기화", "Reset filter")}
                    </button>
                  </div>
                )
              ) : null}
            </div>
          ) : null}

          {brokenPanelIds.length > 0 ? (
            <div
              role="status"
              aria-live="polite"
              data-testid="spatial-reader-broken-image-notice"
              className="flex flex-col items-start justify-between gap-2 rounded-2xl border border-line bg-panel/70 p-4 sm:flex-row sm:items-center"
            >
              <p className="text-xs leading-relaxed text-fg-2">
                {bt(
                  "일부 컷 이미지를 불러오지 못해 원본 작품이 아닌 ‘이미지 로드 실패 대체 표시’로 보여 주고 있어요. 원본 작품 데이터는 변경되지 않았어요.",
                  "Some panel images failed to load and are shown with an explicit fallback placeholder instead of the original artwork. Your original work data is unchanged.",
                )}
              </p>
              <button
                type="button"
                data-testid="spatial-reader-broken-image-recover"
                onClick={() => setBrokenPanelIds([])}
                className="inline-flex min-h-11 min-w-11 [min-block-size:2.75rem]! [min-inline-size:2.75rem]! shrink-0 items-center justify-center rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {bt("원본 이미지 다시 불러오기", "Retry original image")}
              </button>
            </div>
          ) : null}

          <SpatialAutoAudioPulseBar
            panelIndex={index}
            panelCount={viewerBook.panels.length}
            auto={auto}
            hasAudio={Boolean(book.audio)}
            isKo={isKo}
          />
          <div
            data-testid="spatial-reader-viewer-stage"
            className="[&_#spatial-reader-book-title]:whitespace-normal [&_#spatial-reader-book-title]:break-words [&_#spatial-reader-book-title]:[overflow-wrap:anywhere] [&_#spatial-reader-book-title]:text-clip"
          >
            <SpatialReaderViewer
              key={openedBookVersion}
              book={viewerBook}
              index={index}
              view={view}
              auto={auto}
              runtimeReady={runtimeReady}
              xr={xr}
              hostRef={host}
              audioRef={audio}
              headingRef={viewerHeading}
              captionUrl={captionUrl}
              onPanelImageError={(panelId, src) => {
                // 원본 컷의 오류만 기록한다. 같은 이미지 주소를 공유하는 다른 컷이나 대체 이미지는 바꾸지 않는다.
                if (committedOpenVersion.current !== openedBookVersion) return;
                if (!bookRef.current?.panels.some((item) => item.id === panelId && item.src === src)) return;
                setBrokenPanelIds((prev) => prev.includes(panelId) ? prev : [...prev, panelId]);
              }}
              onView={(next) => {
                setView(next);
                if (next === "2d") setAuto(false);
              }}
              onFocus={focus}
              onToggleAuto={toggleAuto}
              onEnter={(mode) => void enter(mode)}
              onExit={() => void runtime.current?.exit().catch((cause: unknown) => setError(errorText(cause, bt("AR/VR을 종료하지 못했어요.", "Couldn't exit AR/VR."))))}
              onExport={() => {
                try {
                  downloadBook(book);
                } catch (cause) {
                  setError(errorText(cause, bt("작품 파일을 만들지 못했어요.", "Couldn't create the work file.")));
                }
              }}
            />
          </div>
          <SpatialReaderEditPanel
            book={book}
            panel={panel}
            index={index}
            scale={scale}
            onBookTitle={(title) => setBook({ ...book, title })}
            onPanel={updatePanel}
            onScale={(next) => {
              setScale(next);
              runtime.current?.setScale(next);
            }}
            onAddLayer={addLayer}
            onRemoveLayer={(layerIndex) => updatePanel({ layers: panel.layers.filter((_, j) => j !== layerIndex) })}
            onAudio={attachAudio}
          />
        </>
      ) : !busy ? (
        <p className="m-0 text-center text-sm text-fg-2">{bt("작품을 열면 이곳에서 감상해요", "Your work will appear here")}</p>
      ) : null}

      <SiteDisclosure
        title={bt("보기 설정", "View settings")}
        icon={SlidersHorizontal}
        open={settingsOpen}
        onToggle={setSettingsOpen}
      >
        <SpatialReaderViewSettingsBar
          curvatureMode={curvatureMode}
          gazeFocus={gazeFocus}
          copiedPresetLink={copiedPresetLink}
          viewerBook={viewerBook}
          isKo={isKo}
          curveChipRefs={curveChipRefs}
          gazeChipRefs={gazeChipRefs}
          onSelectCurvature={setCurvatureMode}
          onSelectGaze={setGazeFocus}
          onCopiedPresetLink={() => setCopiedPresetLink(true)}
        />
      </SiteDisclosure>
    </div>
  );
}
