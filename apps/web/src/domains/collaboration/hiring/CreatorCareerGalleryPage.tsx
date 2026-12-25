import { QueryInput } from "@/shared/components/QueryInput";
import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, ExternalLink, FileSpreadsheet, Headphones, Play, PlayCircle, RotateCcw, Search, X } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { CareerCoverArt } from "./career-cover-art";
import { CareerPublicConfirmation } from "./career-confirmation-public";
import { useCareerPublicConfirmations } from "./use-career-public-confirmations";

import { CREATOR_HIRING_ROLES } from "../../../../../../packages/contracts/src/creator-hiring";

import type { CreatorCareerPublic, CreatorHiringRole } from "../../../../../../packages/contracts/src/creator-hiring";

import { CollabNotice, collabButton } from "../collaboration-ui";

import { api, getApiErrorMessage } from "@/platform/api";
import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { translateNow, useT } from "@/shared/lib/i18n";

import "../collaboration-account-status-i18n";
import { buildCareerGalleryCsv } from "./career-gallery-csv";

import { CareerGalleryHero } from "./CareerGalleryHero";

import { SceneHead } from "@/shared/components/scene/SceneHead";


const root = "/collaborations/career";
const SCOPE = "domains.collaboration.hiring.CreatorCareerGalleryPage";
const CAREER_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["career-gallery"];
const CAREER_BGM = FLOW_ATELIER_BGM_6[5];
const CAREER_AUDIO_GUIDE = NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3[2];
const CAREER_REEL = FLOW_ATELIER_VIDEO_CLIPS_10[5];

type CareerHeroMediaId = "bgm" | "guide" | "reel";

function buildCareerCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 01:15.000\n${title} — ${note}\n`)}`;
}

type RoleFilter = CreatorHiringRole | "all";

type CareerGalleryProofModeId =
  | "episode-cut-credit-hash"
  | "stroke-provenance-proof"
  | "layer-stage-breakdown"
  | "kocca-standard-career-cert";

type CareerGalleryVerifyDepthId =
  | "peer-confirmed"
  | "psd-layer-sha256"
  | "episode-credits-linked";

function parseRoleFilter(raw: string | null): RoleFilter {
  if (!raw || raw === "all") return "all";
  return Object.prototype.hasOwnProperty.call(CREATOR_HIRING_ROLES, raw)
    ? (raw as CreatorHiringRole)
    : "all";
}

export function CreatorCareerGalleryPage() {
  const gt = useBilingual("domains.collaboration.hiring.CreatorCareerGalleryPage");
  const t = useT();
  const bt = useBilingual(SCOPE);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [items, setItems] = useState<CreatorCareerPublic[] | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const roleFilter = parseRoleFilter(searchParams.get("role"));
  const searchQuery = searchParams.get("q") ?? "";
  const ongoing = searchParams.get("ongoing") === "1";
  const [proofMode, setProofMode] = useState<CareerGalleryProofModeId>("episode-cut-credit-hash");
  const [verifyDepth, setVerifyDepth] = useState<CareerGalleryVerifyDepthId>("peer-confirmed");
  const [activeHeroMedia, setActiveHeroMedia] = useState<CareerHeroMediaId | null>(null);
  const confirmations = useCareerPublicConfirmations(items);

  const syncGalleryFilterParams = (patch: { role?: RoleFilter; q?: string; ongoing?: boolean }) => {
    const next = new URLSearchParams(searchParams);
    const nextRole = patch.role ?? roleFilter;
    const nextQ = patch.q ?? searchQuery;
    if (nextRole === "all") next.delete("role");
    else next.set("role", nextRole);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    if (patch.ongoing !== undefined) {
      if (patch.ongoing) next.set("ongoing", "1");
      else next.delete("ongoing");
    }
    navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true, state: location.state },
    );
  };

  const proofModeOptions: readonly {
    id: CareerGalleryProofModeId;
    label: string;
    summary: string;
  }[] = [
    {
      id: "episode-cut-credit-hash",
      label: bt("회차별 컷·샷 담당 해시", "Episode Cut & Shot Credit Hash"),
      summary: bt(
        "회차별 컷 할당 로그·타임코드 기여율 증빙",
        "Per-episode cut assignment log & timecode contribution proof",
      ),
    },
    {
      id: "stroke-provenance-proof",
      label: bt("직접 작화·필압 스트로크 증명", "Human Stroke & C2PA Provenance Proof"),
      summary: bt(
        "C2PA 드로잉 타임랩스·원본 브러시 스트로크 서명",
        "C2PA drawing timelapse & original brush stroke provenance signature",
      ),
    },
    {
      id: "layer-stage-breakdown",
      label: bt("단계별 레이어 분해도", "Stage-by-Stage Layer Breakdown"),
      summary: bt(
        "러프→선화→명암→3D 배경 LT 단계별 작업 과정 분해 뷰",
        "Rough → line → shade → 3D LT background stage breakdown view",
      ),
    },
    {
      id: "kocca-standard-career-cert",
      label: bt("표준계약·공식 크레딧 증명", "Standard Contract & Career Cert"),
      summary: bt(
        "웹툰 표준계약서 직무 범위 및 정식 연재 크레딧 등재 이력 매칭",
        "Webtoon standard contract role scope & official episode credit matching",
      ),
    },
  ];

  const verifyDepthOptions: readonly {
    id: CareerGalleryVerifyDepthId;
    label: string;
    detail: string;
  }[] = [
    {
      id: "peer-confirmed",
      label: bt("동료·메인 작가 교차 확인", "Peer & Lead Creator Confirmation"),
      detail: bt(
        "함께 연재한 메인 작가·PD의 양방향 협업 서명 검증",
        "Mutual collaboration signature verified by co-serialized lead creator or producer",
      ),
    },
    {
      id: "psd-layer-sha256",
      label: bt("CLIP·PSD 레이어 트리 SHA-256", "CLIP & PSD Layer Tree SHA-256"),
      detail: bt(
        "원본 작업 파일 레이어 구조 해시 대조 (원본 이미지 외부 유출 없음)",
        "Source workfile layer-tree hash verification without exposing raw artwork",
      ),
    },
    {
      id: "episode-credits-linked",
      label: bt("공개 회차 엔딩 크레딧 연동", "Published Episode Ending Credits Linked"),
      detail: bt(
        "실제 연재 회차 하단 스태프 크레딧 메타데이터와 자동 대조",
        "Cross-checked against published episode footer staff credit metadata",
      ),
    },
  ];

  const activeProofMode =
    proofModeOptions.find((item) => item.id === proofMode) ?? proofModeOptions[0]!;
  const activeVerifyDepth =
    verifyDepthOptions.find((item) => item.id === verifyDepth) ?? verifyDepthOptions[0]!;

  useEffect(() => {
    const controller = new AbortController();
    void api
      .get<CreatorCareerPublic[]>(`${root}/gallery`, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) {
          setItems(value);
          setError("");
        }
      })
      .catch(async (caught) => {
        const message = await getApiErrorMessage(caught, translateNow("collaboration.careerGallery.loadFailed", "전시를 불러오지 못했어요."));
        if (!controller.signal.aborted) setError(message);
      });
    return () => controller.abort();
  }, [refresh]);

  const roleCounts = useMemo(() => {
    const counts = new Map<CreatorHiringRole, number>();
    for (const item of items ?? []) counts.set(item.role, (counts.get(item.role) ?? 0) + 1);
    return counts;
  }, [items]);

  const visibleItems = useMemo(() => {
    const terms = searchQuery.normalize("NFKC").toLowerCase().trim().split(/\s+/u);
    return (items ?? []).filter((item) => {
      if (roleFilter !== "all" && item.role !== roleFilter) return false;
      if (ongoing && item.endMonth !== null) return false;
      const text = [item.title, item.displayName, item.scope, item.contribution, CREATOR_HIRING_ROLES[item.role], item.role]
        .join(" ").normalize("NFKC").toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  }, [items, ongoing, roleFilter, searchQuery]);

  const handleExportCsv = () => {
    if (!visibleItems.length) return;
    const confirmedSet = new Set(Object.keys(confirmations));
    const nowIso = new Date().toISOString();
    const csv = buildCareerGalleryCsv(visibleItems, confirmedSet);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-career-gallery-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Container size="wide" className="career-exhibit space-y-5 py-6 [word-break:keep-all]">
      <SceneHead scene="history" title={gt("작가 찾기", "Find artists")} titleId="career-gallery-title"
        action={{ label: gt("제안", "Offer"), to: "/collaborate/new" }}
        more={[{ label: gt("구인·의뢰", "Gigs"), to: "/collaborate" }]} moreLabel={gt("더보기", "More")} />
      <CareerGalleryHero items={items ? visibleItems : null} failed={error !== ""} />
      <details className="rounded-xl border border-line bg-panel px-4 py-2.5">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-fg-2 [word-break:keep-all] marker:text-accent">
          {translateCurrentStaticSourceText("domains.collaboration.hiring.CreatorCareerPanel", "ko", "면책 안내")}
        </summary>
        <p className="mt-2 pb-1 text-xs leading-6 text-fg-3">
          본인 작성 경력이며 외부 커버 링크만 참조해요(복제·저장 없음).
        </p>
      </details>

      <AtelierPageVisualHero
        testId="career-gallery-visual-hero"
        imageSrc={CAREER_HERO.src}
        imageAlt={bt(CAREER_HERO.altKo, CAREER_HERO.altEn)}
        eyebrow={bt(CAREER_HERO.eyebrowKo, CAREER_HERO.eyebrowEn)}
        title={bt(CAREER_HERO.titleKo, CAREER_HERO.titleEn)}
        subtitle={bt(CAREER_HERO.subtitleKo, CAREER_HERO.subtitleEn)}
        chips={CAREER_HERO.chips.map((chip) => ({
          label: bt(chip.labelKo, chip.labelEn),
          value: chip.valueKo === "상대방 확인" ? bt("협업자 확인", chip.valueEn) : bt(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bt("포트폴리오 오디오 · 모션 릴", "Portfolio audio & motion reel")}
        disclosureCount={3}
      >
        <p className="m-0">{bt("재생을 누른 항목만 가볍게 마운트해요.", "Each media player mounts only after you click play.")}</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {CAREER_BGM ? (
            <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
                <span className="inline-flex items-center gap-1 font-semibold text-accent">
                  <Headphones size={13} aria-hidden="true" />
                  {bt(CAREER_BGM.moodKo, CAREER_BGM.moodEn)}
                </span>
                <span className="font-mono tabular-nums">{CAREER_BGM.durationLabel}</span>
              </div>
              <strong className="text-xs font-semibold text-fg">{bt(CAREER_BGM.titleKo, CAREER_BGM.titleEn)}</strong>
              <button
                type="button"
                aria-pressed={activeHeroMedia === "bgm"}
                onClick={() => setActiveHeroMedia((prev) => (prev === "bgm" ? null : "bgm"))}
                className="mt-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {activeHeroMedia === "bgm" ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                <span>{activeHeroMedia === "bgm" ? bt("닫기", "Close") : bt("청음", "Listen")}</span>
              </button>
              {activeHeroMedia === "bgm" ? (
                <audio controls preload="none" src={CAREER_BGM.src} aria-label={bt(CAREER_BGM.titleKo, CAREER_BGM.titleEn)} className="w-full">
                  <track
                    kind="captions"
                    src={buildCareerCaptionVtt(bt(CAREER_BGM.titleKo, CAREER_BGM.titleEn), bt(CAREER_BGM.moodKo, CAREER_BGM.moodEn))}
                    srcLang={bt("ko", "en")}
                    label={bt("자막", "Captions")}
                  />
                </audio>
              ) : null}
            </article>
          ) : null}
          {CAREER_AUDIO_GUIDE ? (
            <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
                <span className="inline-flex items-center gap-1 font-semibold text-accent">
                  <Headphones size={13} aria-hidden="true" />
                  {bt(CAREER_AUDIO_GUIDE.badgeKo, CAREER_AUDIO_GUIDE.badgeEn)}
                </span>
                <span className="font-mono tabular-nums">2:00</span>
              </div>
              <strong className="text-xs font-semibold text-fg">{bt(CAREER_AUDIO_GUIDE.titleKo, CAREER_AUDIO_GUIDE.titleEn)}</strong>
              <button
                type="button"
                aria-pressed={activeHeroMedia === "guide"}
                onClick={() => setActiveHeroMedia((prev) => (prev === "guide" ? null : "guide"))}
                className="mt-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {activeHeroMedia === "guide" ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                <span>{activeHeroMedia === "guide" ? bt("닫기", "Close") : bt("청음", "Listen")}</span>
              </button>
              {activeHeroMedia === "guide" ? (
                <audio controls preload="none" src={CAREER_AUDIO_GUIDE.src} aria-label={bt(CAREER_AUDIO_GUIDE.titleKo, CAREER_AUDIO_GUIDE.titleEn)} className="w-full">
                  <track
                    kind="captions"
                    src={CAREER_AUDIO_GUIDE.captionsSrc}
                    srcLang="ko"
                    label={bt("한국어 자막", "Korean captions")}
                    default
                  />
                </audio>
              ) : null}
            </article>
          ) : null}
          {CAREER_REEL ? (
            <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
                <span className="inline-flex items-center gap-1 font-semibold text-accent">
                  <PlayCircle size={13} aria-hidden="true" />
                  {bt(CAREER_REEL.badgeKo, CAREER_REEL.badgeEn)}
                </span>
                <span className="font-mono tabular-nums">{CAREER_REEL.durationLabel}</span>
              </div>
              <strong className="text-xs font-semibold text-fg">{bt(CAREER_REEL.titleKo, CAREER_REEL.titleEn)}</strong>
              <button
                type="button"
                aria-pressed={activeHeroMedia === "reel"}
                onClick={() => setActiveHeroMedia((prev) => (prev === "reel" ? null : "reel"))}
                className="mt-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {activeHeroMedia === "reel" ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                <span>{activeHeroMedia === "reel" ? bt("닫기", "Close") : bt("릴 재생", "Play reel")}</span>
              </button>
              {activeHeroMedia === "reel" ? (
                <video
                  controls
                  preload="none"
                  playsInline
                  poster={CAREER_REEL.posterSrc}
                  src={CAREER_REEL.videoSrc}
                  aria-label={bt(CAREER_REEL.titleKo, CAREER_REEL.titleEn)}
                  className="aspect-video w-full rounded-lg object-cover"
                >
                  <track
                    kind="captions"
                    src={buildCareerCaptionVtt(bt(CAREER_REEL.titleKo, CAREER_REEL.titleEn), bt(CAREER_REEL.badgeKo, CAREER_REEL.badgeEn))}
                    srcLang={bt("ko", "en")}
                    label={bt("자막", "Captions")}
                  />
                </video>
              ) : null}
            </article>
          ) : null}
        </div>
      </AtelierPageVisualHero>

      {error && (
        <div className="space-y-3">
          <CollabNotice error>{error}</CollabNotice>
          <button
            type="button"
            className={`${collabButton} min-h-11`}
            onClick={() => {
              setError("");
              setItems(null);
              setRefresh((value) => value + 1);
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            {t("collaboration.careerGallery.reload", "다시 불러오기")}
          </button>
        </div>
      )}

      {items === null && !error && (
        <div role="status" aria-label={t("collaboration.careerGallery.loading", "전시를 불러오는 중")} className="grid gap-4 md:grid-cols-2">
          <div className="skeleton h-40 rounded-xl" />
          <div className="skeleton h-40 rounded-xl" />
          <div className="skeleton h-40 rounded-xl" />
          <div className="skeleton h-40 rounded-xl" />
        </div>
      )}

      {items?.length === 0 && (
        <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
          <img src="/brand/ink-tide/states/shelf.webp" alt="" aria-hidden="true" width={560} height={560} loading="lazy" decoding="async" className="mx-auto mb-4 size-36 rounded-2xl border border-line object-cover" />
          <p className="text-sm font-medium text-fg">{t("collaboration.careerGallery.empty", "공개된 포트폴리오가 아직 없어요.")}</p>
          <p className="mt-1 text-xs leading-6 text-fg-3">경력을 쓰고 공개 전시를 켜면 여기에 걸려요.</p>
        </div>
      )}

      {items && items.length > 0 && (
        <>
          <div className="career-exhibit-filters">
            <div className="flex flex-wrap gap-2" role="group" aria-label="역할로 거르기">
              <button
                type="button"
                aria-pressed={roleFilter === "all"}
                onClick={() => syncGalleryFilterParams({ role: "all" })}
                className={cn(
                  "fx-press min-h-11 rounded-full border px-3.5 text-xs font-bold transition-colors",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  roleFilter === "all"
                    ? "border-accent bg-accent-soft/50 text-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong",
                )}
              >
                전체 {items.length}
              </button>
              {[...roleCounts.entries()].map(([role, count]) => (
                <button
                  key={role}
                  type="button"
                  aria-pressed={roleFilter === role}
                  onClick={() => syncGalleryFilterParams({ role })}
                  className={cn(
                    "fx-press min-h-11 rounded-full border px-3.5 text-xs font-bold transition-colors",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    roleFilter === role
                      ? "border-accent bg-accent-soft/50 text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-line-strong",
                  )}
                >
                  {CREATOR_HIRING_ROLES[role]} {count}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
              <QueryInput
                type="search"
                data-testid="career-gallery-search"
                aria-label="작품명·작가·담당 범위 검색"
                value={searchQuery}
                onChange={(event) => syncGalleryFilterParams({ q: event.currentTarget.value })}
                placeholder="작품명·작가·담당 범위 검색"
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
              />
            </div>
          </div>
          <div className="career-result-tools">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg [word-break:keep-all]">
              <input
                type="checkbox"
                checked={ongoing}
                onChange={(event) => syncGalleryFilterParams({ ongoing: event.currentTarget.checked })}
                className="size-4 shrink-0 rounded border-line accent-accent focus:ring-accent"
              />
              <span>{bt("진행 중인 작업만", "Ongoing projects only")}</span>
            </label>
            <p role="status" className="tabular-nums">{bt(`공개 작업 ${visibleItems.length}개`, `${visibleItems.length} public projects`)}</p>
            <button
              type="button"
              data-testid="career-gallery-export-csv"
              onClick={handleExportCsv}
              disabled={!visibleItems.length}
              className="min-h-11"
            >
              <FileSpreadsheet size={16} aria-hidden="true" />
              {bt("커리어 명세 CSV", "Export career CSV")}
            </button>
          </div>
          <SurfaceTelemetryAudioHud
            testId="career-gallery-telemetry-hud"
            audioButtonTestId="career-gallery-audio-btn"
            locale={bt("ko", "en") === "en" ? "en" : "ko"}
            title={bt("공개 커리어 검증·진행 분포", "Career verification & status split")}
            summaryBadge={bt(`${visibleItems.length}건 표시`, `${visibleItems.length} shown`)}
            segments={[
              { id: "ongoing", label: bt("진행 중", "Ongoing"), value: visibleItems.filter((i) => i.endMonth === null).length, tone: "accent" },
              { id: "done", label: bt("완결·종료", "Completed"), value: visibleItems.filter((i) => i.endMonth !== null).length, tone: "cool" },
              { id: "verified", label: bt("교차 확인", "Peer confirmed"), value: visibleItems.filter((i) => Boolean(confirmations[i.id])).length, tone: "good" },
            ]}
          />

          {visibleItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
              <p className="text-sm font-medium text-fg">{t("collaboration.careerGallery.emptyForRole", "이 역할로 공개된 포트폴리오가 아직 없어요.")}</p>
              <p className="mt-1 text-xs leading-6 text-fg-3">다른 역할을 골라 보거나 전체 전시로 돌아가세요.</p>
              <button
                type="button"
                data-testid="career-gallery-filter-reset"
                className={`${collabButton} mt-4 min-h-11`}
                onClick={() => syncGalleryFilterParams({ role: "all", q: "", ongoing: false })}
              >
                전체 전시 보기
              </button>
            </div>
          ) : (
            <StaggerReveal className="grid gap-4 md:grid-cols-2" itemClassName="h-full">
              {visibleItems.map((item) => {
                const summary = confirmations[item.id];
                return (
                  <article
                    key={item.id}
                    id={`career-card-${item.id}`}
                    className="flex h-full scroll-mt-24 flex-col overflow-hidden rounded-2xl border border-line bg-panel"
                  >
                    <div className="relative">
                      <CareerCoverArt item={item} className="aspect-[16/8] w-full" />
                      <span className="absolute bottom-3 left-3 rounded-full border border-line bg-canvas/95 px-2.5 py-1 text-xs font-bold text-fg shadow-sm">
                        {CREATOR_HIRING_ROLES[item.role]}
                      </span>
                      {summary ? (
                        <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full border border-line bg-canvas/95 px-2.5 py-1 text-xs font-bold text-fg shadow-sm">
                          <BadgeCheck size={12} className="text-good" aria-hidden="true" />
                          상대방 확인
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-1 flex-col gap-2.5 p-5">
                      <h2 className="text-xl font-bold">{item.title}</h2>
                      <p className="text-sm font-semibold text-fg">
                        {item.displayName} · {CREATOR_HIRING_ROLES[item.role]} · 본인 작성
                      </p>
                      <p className="text-sm text-fg-2">
                        {item.startMonth}~{item.endMonth ?? "진행 중"}
                        {item.episodeFrom !== null ? ` · ${item.episodeFrom}~${item.episodeTo}화` : ""}
                      </p>
                      <p className="whitespace-pre-wrap text-sm">{item.scope}</p>
                      <p className="whitespace-pre-wrap text-sm text-fg-2">{item.contribution}</p>
                      <CareerPublicConfirmation summary={summary} />
                      <div className="mt-auto pt-1">
                        <a className={`${collabButton} min-h-11`} href={item.portfolioUrl} target="_blank" rel="noopener noreferrer nofollow">
                          외부 포트폴리오 보기
                          <ExternalLink size={14} aria-hidden="true" />
                          <span className="sr-only">(새 탭에서 열림)</span>
                        </a>
                      </div>
                    </div>
                  </article>
                );
              })}
            </StaggerReveal>
          )}
        </>
      )}
      <details className="career-proof-details">
        <summary className="flex min-h-11 cursor-pointer items-center [word-break:keep-all]">{bt("작업 기여도 확인 방법 살펴보기", "Explore ways to check credits")}</summary>
        <p>{bt("아래 선택은 확인 방법을 설명하는 예시예요. 실제 기록은 각 작품의 상대방 확인 표시를 참고하세요.", "These options illustrate review methods. Check each work for a confirmation from a collaborator.")}</p>
        <section
          data-testid="career-gallery-proof-bar"
          aria-label={bt(
            "창작자 포트폴리오 크레딧 및 레이어 계보 검증 인스펙터",
            "Creator Portfolio Credit & Layer Provenance Inspector",
          )}
          className="rounded-2xl border border-line bg-panel p-4 sm:p-5 [word-break:keep-all]"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold tracking-wider text-accent uppercase">
                {bt(
                  "포트폴리오 크레딧 · 레이어 이력 검증",
                  "PORTFOLIO CREDIT & LAYER PROVENANCE INSPECTOR",
                )}
              </p>
              <h2 className="mt-1 text-sm font-bold text-fg sm:text-base">
                {bt(
                  "포트폴리오 기여 증빙 모드 & 검증 깊이 시뮬레이터",
                  "Portfolio Credit Proof Mode & Verification Depth Simulator",
                )}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-line bg-card px-3 py-1 text-xs font-semibold text-fg-2">
                {bt("컷 기여도 · C2PA · 레이어 해시 · 표준계약", "Cut Credit · C2PA · Layer Hash · Contract")}
              </span>
            </div>
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-fg-2">
                {bt("포트폴리오 기여 증빙 모드", "Portfolio Credit Proof Mode")}
              </p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("포트폴리오 기여 증빙 모드", "Portfolio Credit Proof Mode")}>
                {proofModeOptions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`career-gallery-proof-mode-${item.id}`}
                    aria-pressed={proofMode === item.id}
                    onClick={() => setProofMode(item.id)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-semibold transition-colors",
                      proofMode === item.id
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-fg-2">
                {bt("검증 깊이 수준", "Verification Depth Level")}
              </p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("검증 깊이 수준", "Verification Depth Level")}>
                {verifyDepthOptions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`career-gallery-proof-depth-${item.id}`}
                    aria-pressed={verifyDepth === item.id}
                    onClick={() => setVerifyDepth(item.id)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-semibold transition-colors",
                      verifyDepth === item.id
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            data-testid="career-gallery-proof-status"
            className="mt-3 rounded-xl border border-line bg-card px-3.5 py-2.5 text-xs leading-relaxed text-fg-2"
          >
            <span className="font-bold text-fg">{activeProofMode.label}</span>
            {" · "}
            <span>{activeProofMode.summary}</span>
            {" | "}
            <span className="font-semibold text-accent">{activeVerifyDepth.label}</span>
            {" — "}
            <span>{activeVerifyDepth.detail}</span>
            {" ("}
            <span>
              {bt(
                "검증 기준: 회차 크레딧 · C2PA 작화 서명 · 레이어 해시 · 표준계약",
                "Standards: Episode Credit, C2PA Provenance, Layer Hash, Standard Contract",
              )}
            </span>
            {")"}
          </div>
        </section>
      </details>
    </Container>
  );
}
