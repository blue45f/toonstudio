import {
  Check, CheckCircle2, Columns2, Columns3, Copy, ExternalLink, Filter, Globe, Layers, Link2, MapPin, MessageSquarePlus, Palette, PenTool, ShieldCheck, Type, Users, X,
} from "lucide-react";
import { useCallback, useMemo, useState, type FormEvent, type MouseEvent } from "react";

import { readStudioProjectPlanning } from "../planning/studio-planning-store";
import { readStudioProjectDocuments } from "../project/project-document-reader";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual, type BilingualText } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export type EpisodeCompareStageId = "conti" | "lineart" | "coloring" | "lettering" | "localization";
export type EpisodeComparePinStatus = "open" | "resolved";
export type EpisodeComparePinFilter = "all" | "open";
export type GuestReviewPermissionMode = "view" | "pin-comment";

export interface EpisodeCompareEpisodeOption {
  readonly id: string;
  readonly episodeNumber: number;
  readonly title: string;
  readonly isLatest?: boolean;
}

export interface EpisodeComparePin {
  readonly id: string;
  readonly episodeId: string;
  readonly stageId: EpisodeCompareStageId;
  readonly xPercent: number;
  readonly yPercent: number;
  readonly author: string;
  readonly note: string;
  readonly status: EpisodeComparePinStatus;
  readonly createdAt: string;
}

export interface StudioEpisodeStageComparePanelProps {
  readonly projectId: string;
  readonly episodes?: readonly EpisodeCompareEpisodeOption[];
  readonly selectedEpisodeId?: string;
  readonly onSelectedEpisodeChange?: (episodeId: string) => void;
  readonly onClose?: () => void;
  readonly initialPins?: readonly EpisodeComparePin[];
}

interface CompareStageSpec {
  readonly id: EpisodeCompareStageId;
  readonly label: BilingualText;
  readonly summary: BilingualText;
  readonly pillClass: string;
}

const COMPARE_STAGE_SPECS: readonly CompareStageSpec[] = Object.freeze([
  { id: "conti", label: { ko: "콘티", en: "Storyboard" }, summary: { ko: "컷 분할 · 시선 동선 · 말풍선 배치", en: "Panel pacing · flow · balloon zones" }, pillClass: "border-accent/35 bg-accent-soft text-accent" },
  { id: "lineart", label: { ko: "선화", en: "Lineart" }, summary: { ko: "펜선 강약 · 외곽선 정리 · 배경 합성", en: "Ink weight · cleanup · background lock" }, pillClass: "border-cool/35 bg-cool/15 text-cool" },
  { id: "coloring", label: { ko: "채색", en: "Coloring" }, summary: { ko: "밑색 · 그림자 레이어 · 분위기 조명", en: "Flats · shadow pass · ambient lighting" }, pillClass: "border-warn/35 bg-warn/15 text-warn" },
  { id: "lettering", label: { ko: "식자", en: "Lettering" }, summary: { ko: "대사 조판 · 효과음 · 가독성 여백", en: "Dialogue type · SFX · safe margin" }, pillClass: "border-good/35 bg-good/15 text-good" },
  { id: "localization", label: { ko: "다국어", en: "Localization" }, summary: { ko: "영문·일문 말풍선 폭 · 문화권 검수", en: "EN/JP balloon fit · locale QA" }, pillClass: "border-accent/35 bg-accent-soft text-accent" },
]);

const STAGE_BY_ID = new Map(COMPARE_STAGE_SPECS.map((stage) => [stage.id, stage] as const));
const STAGE_ICONS: Readonly<Record<EpisodeCompareStageId, typeof Layers>> = {
  conti: Layers,
  lineart: PenTool,
  coloring: Palette,
  lettering: Type,
  localization: Globe,
};

function clampCoordinatePercent(raw: number): number {
  return Number.isFinite(raw) ? Math.round(Math.min(96, Math.max(4, raw))) : 50;
}

function resolveProjectEpisodes(
  projectId: string,
  overrideEpisodes?: readonly EpisodeCompareEpisodeOption[],
): readonly EpisodeCompareEpisodeOption[] {
  if (overrideEpisodes && overrideEpisodes.length > 0) {
    const sorted = [...overrideEpisodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
    const maxEp = sorted.at(-1)?.episodeNumber;
    return sorted.map((ep) => ({ ...ep, isLatest: ep.isLatest ?? ep.episodeNumber === maxEp }));
  }
  const byNumber = new Map<number, EpisodeCompareEpisodeOption>();
  if (typeof window !== "undefined") {
    try {
      const planning = readStudioProjectPlanning(window.localStorage, projectId);
      for (const plan of planning?.plans ?? []) {
        byNumber.set(plan.episodeNumber, { id: plan.episodeId, episodeNumber: plan.episodeNumber, title: plan.title.trim() || `${plan.episodeNumber}화` });
      }
      if (byNumber.size < 2) {
        readStudioProjectDocuments(window.localStorage, projectId).documents
          .filter((doc) => doc.status !== "trashed")
          .forEach((doc, idx) => {
            const epNum = idx + 1;
            if (!byNumber.has(epNum)) byNumber.set(epNum, { id: doc.id, episodeNumber: epNum, title: doc.title.trim() || `${epNum}화` });
          });
      }
    } catch {
      byNumber.clear();
    }
  }
  if (byNumber.size < 2) {
    for (const item of [
      { id: `${projectId}-ep-1`, episodeNumber: 1, title: "1화 · 도입" },
      { id: `${projectId}-ep-2`, episodeNumber: 2, title: "2화 · 전개" },
      { id: `${projectId}-ep-3`, episodeNumber: 3, title: "3화 · 절정" },
    ]) {
      if (!byNumber.has(item.episodeNumber)) byNumber.set(item.episodeNumber, item);
    }
  }
  const merged = [...byNumber.values()].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const lastEp = merged.at(-1)?.episodeNumber;
  return merged.map((ep) => ({ ...ep, isLatest: ep.episodeNumber === lastEp }));
}

function buildEpisodeCanvasHref(projectId: string, episodeId: string): string {
  return `/studio/canvas?${new URLSearchParams({ episode: episodeId, project: projectId }).toString()}`;
}

function buildGuestReviewShareUrl(input: {
  readonly projectId: string;
  readonly episodeId: string;
  readonly mode: GuestReviewPermissionMode;
  readonly origin?: string;
}): string {
  const origin = input.origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const safeToken = `guest-${input.projectId}-${input.episodeId}-${input.mode}`.replace(/[^A-Za-z0-9_-]/gu, "").slice(0, 48).padEnd(24, "0");
  const reviewId = `guest-${input.episodeId}`;
  const params = new URLSearchParams({ token: safeToken, episode: input.episodeId, mode: input.mode, seat: "guest-zero" });
  const path = `/production/review/${encodeURIComponent(input.projectId)}/${encodeURIComponent(reviewId)}?${params.toString()}`;
  return origin ? `${origin}${path}` : path;
}

function createSeedPins(episodes: readonly EpisodeCompareEpisodeOption[]): readonly EpisodeComparePin[] {
  const seeds: EpisodeComparePin[] = [];
  episodes.forEach((episode, idx) => {
    const epTag = `${episode.episodeNumber}화`;
    seeds.push(
      { id: `seed-${episode.id}-conti`, episodeId: episode.id, stageId: "conti", xPercent: clampCoordinatePercent(28 + idx * 8), yPercent: clampCoordinatePercent(32 + idx * 5), author: "편집 담당", note: `${epTag} 첫 컷 시선 흐름을 오른쪽으로 당겨 주세요.`, status: "open", createdAt: "2026-12-07T09:00:00.000Z" },
      { id: `seed-${episode.id}-lineart`, episodeId: episode.id, stageId: "lineart", xPercent: clampCoordinatePercent(64 - idx * 6), yPercent: 48, author: "선화 팀장", note: `${epTag} 인물 외곽선 두께 통일 확인했습니다.`, status: "resolved", createdAt: "2026-12-07T09:15:00.000Z" },
    );
    if (episode.isLatest) {
      seeds.push({ id: `seed-${episode.id}-localization`, episodeId: episode.id, stageId: "localization", xPercent: 52, yPercent: 68, author: "영문 검수", note: `${epTag} EN 말풍선 줄바꿈 여백을 8px 확보해 주세요.`, status: "open", createdAt: "2026-12-07T09:30:00.000Z" });
    }
  });
  return seeds;
}

function StagePreviewArtwork({ stageId, episodeNumber, stageLabel }: {
  readonly stageId: EpisodeCompareStageId;
  readonly episodeNumber: number;
  readonly stageLabel: string;
}) {
  return (
    <svg viewBox="0 0 320 220" className="h-full w-full select-none" aria-hidden="true">
      <rect x="10" y="10" width="300" height="200" rx="12" fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.5" />
      {stageId === "conti" ? (
        <g stroke="currentColor" fill="none">
          <rect x="24" y="24" width="128" height="84" rx="6" strokeOpacity="0.45" strokeDasharray="5 4" strokeWidth="1.5" />
          <rect x="166" y="24" width="130" height="84" rx="6" strokeOpacity="0.45" strokeDasharray="5 4" strokeWidth="1.5" />
          <rect x="24" y="122" width="272" height="74" rx="6" strokeOpacity="0.45" strokeDasharray="5 4" strokeWidth="1.5" />
          <circle cx="88" cy="60" r="16" strokeOpacity="0.55" strokeWidth="1.5" />
          <path d="M70 98 C74 80, 102 80, 106 98" strokeOpacity="0.55" strokeWidth="1.5" />
          <path d="M185 65 L276 65" strokeOpacity="0.35" strokeWidth="2" />
        </g>
      ) : null}
      {stageId === "lineart" ? (
        <g stroke="currentColor" fill="none">
          <rect x="24" y="24" width="272" height="172" rx="8" strokeOpacity="0.35" strokeWidth="1.5" />
          <circle cx="130" cy="84" r="26" strokeOpacity="0.85" strokeWidth="2.4" />
          <path d="M96 172 C102 128, 158 128, 164 172" strokeOpacity="0.85" strokeWidth="2.4" />
          <path d="M196 52 L274 52 M196 70 L264 70 M196 146 L278 146" strokeOpacity="0.45" strokeWidth="1.6" />
        </g>
      ) : null}
      {stageId === "coloring" ? (
        <g>
          <rect x="24" y="24" width="272" height="172" rx="8" fill="currentColor" fillOpacity="0.06" />
          <rect x="24" y="24" width="132" height="172" rx="8" fill="currentColor" fillOpacity="0.1" />
          <circle cx="132" cy="88" r="28" fill="currentColor" fillOpacity="0.18" />
          <path d="M96 176 C104 126, 160 126, 168 176" fill="currentColor" fillOpacity="0.16" />
          <circle cx="236" cy="64" r="18" fill="currentColor" fillOpacity="0.14" />
        </g>
      ) : null}
      {stageId === "lettering" ? (
        <g stroke="currentColor" fill="none">
          <rect x="24" y="24" width="272" height="172" rx="8" strokeOpacity="0.3" strokeWidth="1.5" />
          <rect x="44" y="42" width="136" height="58" rx="22" strokeOpacity="0.8" strokeWidth="2" />
          <path d="M108 100 L118 118 L130 100" strokeOpacity="0.8" strokeWidth="2" />
          <path d="M64 64 L160 64 M64 78 L142 78" strokeOpacity="0.65" strokeWidth="2" />
          <rect x="164" y="124" width="112" height="50" rx="16" strokeOpacity="0.55" strokeWidth="1.8" />
          <path d="M182 149 L258 149" strokeOpacity="0.55" strokeWidth="2" />
        </g>
      ) : null}
      {stageId === "localization" ? (
        <g stroke="currentColor" fill="none">
          <rect x="24" y="24" width="128" height="172" rx="8" strokeOpacity="0.4" strokeWidth="1.5" />
          <rect x="168" y="24" width="128" height="172" rx="8" strokeOpacity="0.65" strokeWidth="1.8" />
          <rect x="38" y="52" width="100" height="44" rx="16" strokeOpacity="0.5" strokeWidth="1.5" />
          <rect x="182" y="52" width="100" height="54" rx="16" strokeOpacity="0.85" strokeWidth="1.8" />
          <path d="M196 72 L268 72 M196 86 L252 86" strokeOpacity="0.7" strokeWidth="2" />
        </g>
      ) : null}
      <text x="24" y="202" fill="currentColor" fillOpacity="0.65" fontSize="12" fontWeight="600">
        EP.{episodeNumber} · {stageLabel}
      </text>
    </svg>
  );
}

export function StudioEpisodeStageComparePanel({
  projectId,
  episodes: overrideEpisodes,
  selectedEpisodeId: controlledEpisodeId,
  onSelectedEpisodeChange,
  onClose,
  initialPins,
}: StudioEpisodeStageComparePanelProps) {
  const bt = useBilingual("StudioEpisodeStageComparePanel");
  const episodeOptions = useMemo(() => resolveProjectEpisodes(projectId, overrideEpisodes), [overrideEpisodes, projectId]);
  const fallbackEpisode = useMemo<EpisodeCompareEpisodeOption>(
    () => episodeOptions[0] ?? { id: `${projectId}-ep-1`, episodeNumber: 1, title: "1화 · 도입", isLatest: true },
    [episodeOptions, projectId],
  );
  const [internalEpisodeId, setInternalEpisodeId] = useState<string>(
    () => controlledEpisodeId ?? episodeOptions.at(-1)?.id ?? fallbackEpisode.id,
  );
  const activeEpisodeId = controlledEpisodeId ?? internalEpisodeId;
  const activeEpisode = useMemo(
    () => episodeOptions.find((ep) => ep.id === activeEpisodeId) ?? fallbackEpisode,
    [activeEpisodeId, episodeOptions, fallbackEpisode],
  );
  const selectEpisode = useCallback((nextEpisodeId: string) => {
    setInternalEpisodeId(nextEpisodeId);
    onSelectedEpisodeChange?.(nextEpisodeId);
  }, [onSelectedEpisodeChange]);

  const [columnCount, setColumnCount] = useState<2 | 3>(2);
  const [selectedStages, setSelectedStages] = useState<readonly EpisodeCompareStageId[]>(["conti", "lineart", "coloring"]);
  const activeStages = useMemo(() => selectedStages.slice(0, columnCount), [columnCount, selectedStages]);

  const [pins, setPins] = useState<readonly EpisodeComparePin[]>(() => initialPins ?? createSeedPins(episodeOptions));
  const [pinFilter, setPinFilter] = useState<EpisodeComparePinFilter>("all");
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [draftPin, setDraftPin] = useState<{ readonly stageId: EpisodeCompareStageId; readonly xPercent: number; readonly yPercent: number } | null>(null);
  const [draftAuthor, setDraftAuthor] = useState("검수자");
  const [draftNote, setDraftNote] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [guestMode, setGuestMode] = useState<GuestReviewPermissionMode>("pin-comment");
  const [copiedGuestLink, setCopiedGuestLink] = useState(false);

  const episodePins = useMemo(() => pins.filter((pin) => pin.episodeId === activeEpisode.id), [activeEpisode.id, pins]);
  const openPinCount = useMemo(() => episodePins.filter((pin) => pin.status === "open").length, [episodePins]);
  const visiblePins = useMemo(
    () => (pinFilter === "open" ? episodePins.filter((pin) => pin.status === "open") : episodePins),
    [episodePins, pinFilter],
  );
  const numberedPins = useMemo(() => visiblePins.map((pin, idx) => ({ pin, number: idx + 1 })), [visiblePins]);
  const canvasHref = useMemo(() => buildEpisodeCanvasHref(projectId, activeEpisode.id), [activeEpisode.id, projectId]);
  const guestShareUrl = useMemo(
    () => buildGuestReviewShareUrl({ projectId, episodeId: activeEpisode.id, mode: guestMode }),
    [activeEpisode.id, guestMode, projectId],
  );

  const handleToggleStageChip = (stageId: EpisodeCompareStageId) => {
    setSelectedStages((current) => {
      const visible = current.slice(0, columnCount);
      if (visible.includes(stageId)) return current;
      const nextVisible = [...visible.slice(0, columnCount - 1), stageId];
      return [...nextVisible, ...current.filter((item) => !nextVisible.includes(item))];
    });
  };

  const handleAssignColumnStage = (columnIndex: number, stageId: EpisodeCompareStageId) => {
    setSelectedStages((current) => {
      const next = [...current];
      const existingIndex = next.indexOf(stageId);
      const displaced = next[columnIndex];
      next[columnIndex] = stageId;
      if (existingIndex >= 0 && existingIndex !== columnIndex && displaced) next[existingIndex] = displaced;
      return next;
    });
  };

  const handlePlaceDraftPin = (stageId: EpisodeCompareStageId, event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const xPercent = rect.width > 0 ? clampCoordinatePercent(((event.clientX - rect.left) / rect.width) * 100) : 42;
    const yPercent = rect.height > 0 ? clampCoordinatePercent(((event.clientY - rect.top) / rect.height) * 100) : 36;
    setDraftPin({ stageId, xPercent, yPercent });
    setPinError(null);
  };

  const handleSubmitDraftPin = (event: FormEvent) => {
    event.preventDefault();
    if (!draftPin) return;
    const cleanNote = draftNote.trim();
    if (!cleanNote) {
      setPinError(bt("핀 코멘트 내용을 입력해 주세요.", "Please enter a pin feedback note."));
      return;
    }
    const cleanAuthor = draftAuthor.trim() || bt("익명 검수자", "Guest reviewer");
    const newId = `pin-${activeEpisode.id}-${draftPin.stageId}-${Date.now()}`;
    const created: EpisodeComparePin = {
      id: newId,
      episodeId: activeEpisode.id,
      stageId: draftPin.stageId,
      xPercent: draftPin.xPercent,
      yPercent: draftPin.yPercent,
      author: cleanAuthor,
      note: cleanNote,
      status: "open",
      createdAt: new Date().toISOString(),
    };
    setPins((current) => [created, ...current]);
    setSelectedPinId(newId);
    setDraftPin(null);
    setDraftNote("");
    setPinError(null);
  };

  const handleTogglePinStatus = (pinId: string) => {
    setPins((current) => current.map((pin) => (pin.id === pinId ? { ...pin, status: pin.status === "open" ? "resolved" : "open" } : pin)));
  };

  const handleCopyGuestLink = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(guestShareUrl);
      }
      setCopiedGuestLink(true);
    } catch {
      setCopiedGuestLink(true);
    }
  };

  return (
    <section
      aria-label={bt("회차별 다단계 병렬 비교 · 무좌석 게스트 검수", "Episode stage compare & zero-seat guest review")}
      data-episode-stage-compare-panel="true"
      className="mt-4 space-y-4 rounded-[var(--atelier-radius-outer,14px)] border border-line-strong bg-card p-4 shadow-[var(--atelier-elevation-dock)] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent [word-break:keep-all]">{bt("회차 · 공정 병렬 검수", "Episode & Stage Compare")}</span>
            <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs font-semibold text-fg-2 tabular-nums [word-break:keep-all]">{bt(`미해결 핀 ${openPinCount}건`, `${openPinCount} open pins`)}</span>
          </div>
          <h2 className="mt-1.5 text-base font-semibold text-fg sm:text-lg [word-break:keep-all]">
            {bt(`${activeEpisode.title} · 공정 나란히 비교 & 핀 피드백`, `Episode ${activeEpisode.episodeNumber} · Parallel stage compare & pin feedback`)}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2">
            <span className="shrink-0 [word-break:keep-all]">{bt("회차 선택", "Episode")}</span>
            <select
              data-compare-episode-select="true"
              aria-label={bt("비교할 회차 선택", "Select episode to compare")}
              value={activeEpisode.id}
              onChange={(event) => selectEpisode(event.target.value)}
              className="min-h-11 bg-transparent text-sm font-semibold text-fg tabular-nums focus-visible:outline-none"
            >
              {episodeOptions.map((episode) => (
                <option key={episode.id} value={episode.id}>
                  {episode.isLatest ? bt(`${episode.title} (최신화)`, `Ep.${episode.episodeNumber} ${episode.title} (Latest)`) : bt(episode.title, `Ep.${episode.episodeNumber} ${episode.title}`)}
                </option>
              ))}
            </select>
          </label>
          <Link href={canvasHref} data-compare-canvas-deep-link="true" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 tabular-nums [word-break:keep-all]" })}>
            <ExternalLink size={15} aria-hidden="true" />
            {bt(`${activeEpisode.episodeNumber}화 캔버스 열기`, `Open Ep.${activeEpisode.episodeNumber} canvas`)}
          </Link>
          {onClose ? (
            <button type="button" onClick={onClose} aria-label={bt("비교 뷰어 닫기", "Close compare viewer")} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 min-w-11 px-2.5" })}>
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label={bt("회차 빠른 전환", "Quick episode switcher")} className="flex flex-wrap items-center gap-1.5">
          {episodeOptions.map((episode) => {
            const active = episode.id === activeEpisode.id;
            return (
              <button
                key={episode.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectEpisode(episode.id)}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold tabular-nums transition-colors [word-break:keep-all]", active ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg")}
              >
                <span>{bt(`${episode.episodeNumber}화`, `Ep.${episode.episodeNumber}`)}</span>
                {episode.isLatest ? (
                  <span className={cn("rounded-full px-1.5 py-0.5 text-xs font-semibold", active ? "bg-canvas/20 text-on-accent" : "bg-accent-soft text-accent")}>{bt("최신화", "Latest")}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={bt("나란히 비교 열 수", "Parallel compare columns")} className="inline-flex rounded-xl border border-line bg-panel p-1">
            <button type="button" aria-pressed={columnCount === 2} onClick={() => setColumnCount(2)} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold tabular-nums transition-colors [word-break:keep-all]", columnCount === 2 ? "bg-accent text-on-accent" : "text-fg-2 hover:text-fg")}>
              <Columns2 size={14} aria-hidden="true" />{bt("2열 비교", "2 columns")}
            </button>
            <button type="button" aria-pressed={columnCount === 3} onClick={() => setColumnCount(3)} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold tabular-nums transition-colors [word-break:keep-all]", columnCount === 3 ? "bg-accent text-on-accent" : "text-fg-2 hover:text-fg")}>
              <Columns3 size={14} aria-hidden="true" />{bt("3열 비교", "3 columns")}
            </button>
          </div>
          <div role="group" aria-label={bt("핀 상태 필터", "Pin status filter")} className="inline-flex rounded-xl border border-line bg-panel p-1">
            <button type="button" aria-pressed={pinFilter === "all"} onClick={() => setPinFilter("all")} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold tabular-nums transition-colors [word-break:keep-all]", pinFilter === "all" ? "bg-raised text-fg" : "text-fg-3 hover:text-fg")}>
              <Filter size={13} aria-hidden="true" />{bt(`전체 (${episodePins.length})`, `All (${episodePins.length})`)}
            </button>
            <button type="button" aria-pressed={pinFilter === "open"} onClick={() => setPinFilter("open")} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold tabular-nums transition-colors [word-break:keep-all]", pinFilter === "open" ? "bg-warn/15 text-warn" : "text-fg-3 hover:text-fg")}>
              {bt(`미해결만 (${openPinCount})`, `Open only (${openPinCount})`)}
            </button>
          </div>
        </div>
      </div>

      <div role="group" aria-label={bt("비교할 공정 단계 선택", "Choose production stages to compare")} className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-fg-3 [word-break:keep-all]">{bt("공정 선택:", "Stages:")}</span>
        {COMPARE_STAGE_SPECS.map((stage) => {
          const isVisible = activeStages.includes(stage.id);
          const StageIcon = STAGE_ICONS[stage.id];
          return (
            <button
              key={stage.id}
              type="button"
              aria-pressed={isVisible}
              onClick={() => handleToggleStageChip(stage.id)}
              className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors [word-break:keep-all]", isVisible ? stage.pillClass : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg")}
            >
              <StageIcon size={14} aria-hidden="true" />
              <span>{bt(stage.label.ko, stage.label.en)}</span>
            </button>
          );
        })}
      </div>

      <div data-compare-stage-grid={columnCount} className={cn("grid gap-3 grid-cols-1 md:grid-cols-2", columnCount === 3 ? "xl:grid-cols-3" : "xl:grid-cols-2")}>
        {activeStages.map((stageId, columnIndex) => {
          const stageSpec = STAGE_BY_ID.get(stageId) ?? COMPARE_STAGE_SPECS[0];
          if (!stageSpec) return null;
          const stagePins = numberedPins.filter((entry) => entry.pin.stageId === stageId);
          const stageOpenCount = stagePins.filter((entry) => entry.pin.status === "open").length;
          return (
            <article key={`${stageId}-${columnIndex}`} data-compare-stage-pane={stageId} className="flex flex-col rounded-2xl border border-line bg-panel p-3">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold [word-break:keep-all]", stageSpec.pillClass)}>{bt(stageSpec.label.ko, stageSpec.label.en)}</span>
                  <span className="text-xs font-medium text-fg-3 tabular-nums [word-break:keep-all]">{bt(`미해결 ${stageOpenCount}건`, `${stageOpenCount} open`)}</span>
                </div>
                <label className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs text-fg-2">
                  <span className="sr-only">{bt(`${columnIndex + 1}열 공정 변경`, `Change column ${columnIndex + 1} stage`)}</span>
                  <select aria-label={bt(`${columnIndex + 1}열 공정`, `Column ${columnIndex + 1} stage`)} value={stageId} onChange={(event) => handleAssignColumnStage(columnIndex, event.target.value as EpisodeCompareStageId)} className="min-h-11 bg-transparent text-xs font-semibold text-fg focus-visible:outline-none">
                    {COMPARE_STAGE_SPECS.map((option) => (
                      <option key={option.id} value={option.id}>{bt(option.label.ko, option.label.en)}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-line bg-card text-fg">
                <StagePreviewArtwork stageId={stageId} episodeNumber={activeEpisode.episodeNumber} stageLabel={bt(stageSpec.label.ko, stageSpec.label.en)} />
                <button
                  type="button"
                  data-stage-pin-surface={stageId}
                  onClick={(event) => handlePlaceDraftPin(stageId, event)}
                  aria-label={bt(`${stageSpec.label.ko} 스테이지 클릭해 핀 놓기`, `Click ${stageSpec.label.en} stage to place feedback pin`)}
                  className="absolute inset-0 z-10 cursor-crosshair bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                />
                {stagePins.map(({ pin, number }) => {
                  const selected = selectedPinId === pin.id;
                  return (
                    <button
                      key={pin.id}
                      type="button"
                      data-compare-pin-marker={pin.id}
                      aria-label={bt(`핀 ${number} · ${pin.author} · ${pin.xPercent}% ${pin.yPercent}% · ${pin.status === "open" ? "미해결" : "해결됨"}`, `Pin ${number} · ${pin.author} · ${pin.xPercent}% ${pin.yPercent}% · ${pin.status}`)}
                      aria-pressed={selected}
                      onClick={() => setSelectedPinId(pin.id)}
                      style={{ left: `${pin.xPercent}%`, top: `${pin.yPercent}%` }}
                      className="absolute z-20 grid min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <span className={cn("grid size-7 place-items-center rounded-full border-2 border-card text-xs font-bold tabular-nums shadow-sm transition-colors", pin.status === "open" ? "bg-warn text-on-accent" : "bg-good text-on-accent", selected ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : "")}>{number}</span>
                    </button>
                  );
                })}
                {draftPin && draftPin.stageId === stageId ? (
                  <span data-draft-pin-preview="true" style={{ left: `${draftPin.xPercent}%`, top: `${draftPin.yPercent}%` }} aria-hidden="true" className="pointer-events-none absolute z-20 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-dashed border-accent bg-accent-soft text-xs font-bold text-accent">+</span>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-fg-3 [word-break:keep-all]">{bt(stageSpec.summary.ko, stageSpec.summary.en)}</p>
            </article>
          );
        })}
      </div>

      {draftPin ? (
        <form onSubmit={handleSubmitDraftPin} data-draft-pin-form="true" className="rounded-2xl border border-accent/40 bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <MapPin size={16} className="text-accent" aria-hidden="true" />
              <strong className="text-sm font-semibold text-fg [word-break:keep-all]">{bt("새 좌표 핀 피드백", "New coordinate pin feedback")}</strong>
              <span className="rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent tabular-nums">
                {bt(STAGE_BY_ID.get(draftPin.stageId)?.label.ko ?? draftPin.stageId, STAGE_BY_ID.get(draftPin.stageId)?.label.en ?? draftPin.stageId)} · X {draftPin.xPercent}% · Y {draftPin.yPercent}%
              </span>
            </div>
            <button type="button" onClick={() => { setDraftPin(null); setPinError(null); }} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11" })}>
              {bt("취소", "Cancel")}
            </button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              <span>{bt("작성자", "Author")}</span>
              <input type="text" value={draftAuthor} onChange={(event) => setDraftAuthor(event.target.value)} className="min-h-11 rounded-xl border border-line bg-card px-3 text-sm text-fg" />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              <span>{bt("핀 코멘트", "Pin note")}</span>
              <input type="text" value={draftNote} onChange={(event) => { setDraftNote(event.target.value); setPinError(null); }} placeholder={bt("예: 말풍선 꼬리 위치를 오른쪽으로 10px 이동", "e.g. Shift balloon tail 10px right")} className="min-h-11 rounded-xl border border-line bg-card px-3 text-sm text-fg" />
            </label>
            <button type="submit" className={buttonClass({ size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}>
              <MessageSquarePlus size={15} aria-hidden="true" />{bt("핀 등록", "Add pin")}
            </button>
          </div>
          {pinError ? <p role="alert" className="mt-2 text-xs font-semibold text-bad">{pinError}</p> : null}
        </form>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-label={bt("좌표 고정 핀 피드백 목록", "Coordinate pin feedback list")} className="rounded-2xl border border-line bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-fg [word-break:keep-all]">
              <MapPin size={16} className="text-accent" aria-hidden="true" />{bt("좌표 고정 핀 피드백", "Coordinate-locked Pin Feedback")}
            </h3>
            <span className="text-xs text-fg-3 [word-break:keep-all]">{bt("위 스테이지를 클릭하면 새 핀이 놓여요", "Click any stage above to place a pin")}</span>
          </div>
          <div className="mt-3 space-y-2">
            {numberedPins.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line bg-card px-3 py-4 text-center text-xs text-fg-3 [word-break:keep-all]">
                {pinFilter === "open" ? bt("현재 회차에 미해결 핀이 없어요.", "No open pins in this episode.") : bt("등록된 핀이 없어요. 위 스테이지를 눌러 첫 핀을 남겨 보세요.", "No pins yet. Click a stage above to add one.")}
              </p>
            ) : numberedPins.map(({ pin, number }) => {
              const stage = STAGE_BY_ID.get(pin.stageId);
              return (
                <article key={pin.id} data-pin-list-item={pin.id} className={cn("rounded-xl border bg-card p-3 transition-colors", selectedPinId === pin.id ? "border-accent" : "border-line")}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn("grid size-6 place-items-center rounded-full text-xs font-bold tabular-nums", pin.status === "open" ? "bg-warn text-on-accent" : "bg-good text-on-accent")}>{number}</span>
                      <span className="text-xs font-semibold text-fg">{pin.author}</span>
                      <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 [word-break:keep-all]">{stage ? bt(stage.label.ko, stage.label.en) : pin.stageId}</span>
                      <span className="font-mono text-xs text-fg-3 tabular-nums">{pin.xPercent}% · {pin.yPercent}%</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold [word-break:keep-all]", pin.status === "open" ? "border-warn/35 bg-warn/10 text-warn" : "border-good/35 bg-good/10 text-good")}>
                        {pin.status === "open" ? bt("미해결", "Open") : bt("해결됨", "Resolved")}
                      </span>
                      <button type="button" onClick={() => handleTogglePinStatus(pin.id)} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 text-xs [word-break:keep-all]" })}>
                        <CheckCircle2 size={14} aria-hidden="true" />{pin.status === "open" ? bt("해결 완료", "Resolve") : bt("다시 열기", "Reopen")}
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{pin.note}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section aria-label={bt("무좌석 게스트 검수 링크 빌더", "Zero-seat guest review link builder")} data-guest-review-builder="true" className="rounded-2xl border border-line bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-fg [word-break:keep-all]">
              <Link2 size={16} className="text-accent" aria-hidden="true" />{bt("무좌석 게스트 검수 링크", "Zero-seat Guest Review Link")}
            </h3>
            <span data-guest-zero-seat-badge="true" className="inline-flex items-center gap-1 rounded-full border border-good/35 bg-good/10 px-2.5 py-0.5 text-xs font-semibold text-good tabular-nums [word-break:keep-all]">
              <ShieldCheck size={13} aria-hidden="true" />{bt("팀 좌석 0석 사용 · 로그인 불필요", "0 paid team seats · No sign-in")}
            </span>
          </div>
          <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {bt("편집·결제 권한이 포함된 유료 팀 좌석과 분리된 외부 검수 전용 링크예요. 게스트는 추가 좌석 과금 없이 열람 또는 핀 코멘트만 남길 수 있어요.", "Separated from paid team seats (manuscript editing & billing). Guests can inspect or leave pin comments at zero seat cost.")}
          </p>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={bt("게스트 링크 권한 범위", "Guest link permission")}>
            <button type="button" aria-pressed={guestMode === "view"} onClick={() => { setGuestMode("view"); setCopiedGuestLink(false); }} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors [word-break:keep-all]", guestMode === "view" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:text-fg")}>
              {bt("읽기 전용 · 무좌석", "Read-only · 0 seats")}
            </button>
            <button type="button" aria-pressed={guestMode === "pin-comment"} onClick={() => { setGuestMode("pin-comment"); setCopiedGuestLink(false); }} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors [word-break:keep-all]", guestMode === "pin-comment" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:text-fg")}>
              {bt("핀 코멘트 전용 · 무좌석", "Pin-comment only · 0 seats")}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-2">
            <Users size={14} className="shrink-0 text-fg-3" aria-hidden="true" />
            <span className="font-semibold text-fg [word-break:keep-all]">
              {guestMode === "view" ? bt("배지: 읽기 전용 게스트", "Badge: Read-only guest") : bt("배지: 읽기 · 핀 코멘트 전용 게스트", "Badge: Read & pin-comment guest")}
            </span>
            <span className="text-fg-3 tabular-nums [word-break:keep-all]">· {bt("유료 팀 좌석과 분리 (0석 차감)", "Separate from paid team seats (0 seats)")}</span>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input type="text" readOnly value={guestShareUrl} aria-label={bt("무좌석 게스트 검수 URL", "Zero-seat guest review URL")} onFocus={(event) => event.currentTarget.select()} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-card px-3 font-mono text-xs text-fg" />
            <button type="button" onClick={() => void handleCopyGuestLink()} className={buttonClass({ size: "sm", className: "min-h-11 shrink-0 gap-1.5 [word-break:keep-all]" })}>
              {copiedGuestLink ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copiedGuestLink ? bt("게스트 링크 복사됨", "Guest link copied") : bt("게스트 링크 복사", "Copy guest link")}
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <span role="status" className="text-xs font-medium text-good">
              {copiedGuestLink ? bt("클립보드에 무좌석 검수 링크를 복사했어요.", "Zero-seat review link copied.") : ""}
            </span>
            <Link href={guestShareUrl.replace(/^https?:\/\/[^/]+/u, "")} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 gap-1.5 text-xs [word-break:keep-all]" })}>
              <ExternalLink size={14} aria-hidden="true" />{bt("게스트 검수 화면 열기", "Open guest review view")}
            </Link>
          </div>
        </section>
      </div>
    </section>
  );
}
