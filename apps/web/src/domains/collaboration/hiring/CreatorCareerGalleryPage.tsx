import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, ExternalLink, FileSpreadsheet, RotateCcw, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { CareerGalleryHero } from "./CareerGalleryHero";
import { CareerCoverArt } from "./career-cover-art";
import { CareerPublicConfirmation } from "./career-confirmation-public";
import { useCareerPublicConfirmations } from "./use-career-public-confirmations";

import { CREATOR_HIRING_ROLES } from "../../../../../../packages/contracts/src/creator-hiring";

import type { CreatorCareerPublic, CreatorHiringRole } from "../../../../../../packages/contracts/src/creator-hiring";

import { CollabNotice, collabButton } from "../collaboration-ui";

import Link from "@/shared/navigation/router-link";
import { api, getApiErrorMessage } from "@/platform/api";
import { Container } from "@/shared/components/section";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { translateNow, useT } from "@/shared/lib/i18n";

import "../collaboration-account-status-i18n";

const root = "/collaborations/career";
const SCOPE = "domains.collaboration.hiring.CreatorCareerGalleryPage";

type RoleFilter = CreatorHiringRole | "all";

type CareerGalleryProofModeId =
  | "kitsu-cut-credit-hash"
  | "cara-c2pa-human-stroke"
  | "artstation-3d-lt-breakdown"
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

export function escapeCareerCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCareerGalleryCsv(
  items: readonly CreatorCareerPublic[],
  confirmedIds: ReadonlySet<string>,
): string {
  const rows: string[][] = [
    ["id", "displayName", "title", "role", "startMonth", "endMonth", "episodes", "peerConfirmed", "portfolioUrl"],
  ];
  for (const item of items) {
    const episodes = item.episodeFrom !== null ? `${item.episodeFrom}~${item.episodeTo ?? ""}` : "";
    rows.push([
      item.id,
      item.displayName,
      item.title,
      item.role,
      item.startMonth,
      item.endMonth ?? "ongoing",
      episodes,
      String(confirmedIds.has(item.id)),
      item.portfolioUrl,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeCareerCsvCell).join(",")).join("\r\n")}`;
}

export function CreatorCareerGalleryPage() {
  const t = useT();
  const bt = useBilingual(SCOPE);
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<CreatorCareerPublic[] | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>(() => parseRoleFilter(searchParams.get("role")));
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("q") ?? "");
  const [proofMode, setProofMode] = useState<CareerGalleryProofModeId>("kitsu-cut-credit-hash");
  const [verifyDepth, setVerifyDepth] = useState<CareerGalleryVerifyDepthId>("peer-confirmed");
  const confirmations = useCareerPublicConfirmations(items);

  const syncGalleryFilterParams = (patch: { role?: RoleFilter; q?: string }) => {
    const next = new URLSearchParams(searchParams);
    const nextRole = patch.role ?? roleFilter;
    const nextQ = patch.q ?? searchQuery;
    if (nextRole === "all") next.delete("role");
    else next.set("role", nextRole);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    setSearchParams(next, { replace: true });
  };

  const proofModeOptions: readonly {
    id: CareerGalleryProofModeId;
    label: string;
    summary: string;
  }[] = [
    {
      id: "kitsu-cut-credit-hash",
      label: bt("Kitsu 컷·샷 담당 해시", "Kitsu Cut & Shot Credit Hash"),
      summary: bt(
        "CGWire Kitsu 회차별 컷 할당 로그·타임코드 기여율 증빙",
        "CGWire Kitsu per-episode cut assignment log & timecode contribution proof",
      ),
    },
    {
      id: "cara-c2pa-human-stroke",
      label: bt("Cara·C2PA 필압 스트로크 증명", "Cara & C2PA Human Stroke Proof"),
      summary: bt(
        "Cara No-AI 기준 및 C2PA 드로잉 타임랩스·원본 브러시 스트로크 서명",
        "Cara No-AI standard & C2PA drawing timelapse/brush stroke provenance signature",
      ),
    },
    {
      id: "artstation-3d-lt-breakdown",
      label: bt("ArtStation·Behance 레이어 분해도", "ArtStation & Behance Layer Breakdown"),
      summary: bt(
        "ArtStation Pro·Behance 방식 러프→선화→명암→3D 배경 LT 단계별 분해 뷰",
        "ArtStation Pro & Behance rough → line → shade → 3D LT background breakdown",
      ),
    },
    {
      id: "kocca-standard-career-cert",
      label: bt("KOCCA 표준계약·경력 증명", "KOCCA Standard Contract & Career Cert"),
      summary: bt(
        "KOCCA 만화·웹툰 표준계약서 직무 범위 및 정식 크레딧 등재 이력 매칭",
        "KOCCA webtoon standard contract role scope & official episode credit matching",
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
    const q = searchQuery.trim().toLowerCase();
    return (items ?? []).filter((item) => {
      if (roleFilter !== "all" && item.role !== roleFilter) return false;
      if (!q) return true;
      return `${item.title} ${item.displayName} ${item.scope} ${item.contribution}`.toLowerCase().includes(q);
    });
  }, [items, roleFilter, searchQuery]);

  const handleExportCsv = () => {
    const source = visibleItems.length > 0 ? visibleItems : (items ?? []);
    if (source.length === 0) return;
    const confirmedSet = new Set(Object.keys(confirmations));
    const nowIso = new Date().toISOString();
    const csv = buildCareerGalleryCsv(source, confirmedSet);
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
    <Container size="wide" className="space-y-6 py-8">
      <Link className={`${collabButton} min-h-11`} href="/collaborate">구인·의뢰로 돌아가기</Link>
      <CareerGalleryHero items={items} failed={error !== ""} />
      <section
        data-testid="career-gallery-rea-proof-bar"
        aria-label={bt(
          "창작자 포트폴리오 크레딧 및 레이어 계보 검증 인스펙터",
          "Creator Portfolio Credit & Layer Provenance Inspector",
        )}
        className="rounded-2xl border border-line bg-panel p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-wider text-accent uppercase">
              {bt(
                "REA PORTFOLIO CREDIT & LAYER PROVENANCE · 커리어 증빙 인스펙터",
                "REA PORTFOLIO CREDIT & LAYER PROVENANCE · CAREER PROOF INSPECTOR",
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
            <span className="rounded-full border border-line bg-card px-3 py-1 text-[11px] font-semibold text-fg-2">
              ArtStation Pro · Behance · Cara · CGWire Kitsu · KOCCA
            </span>
            {items && items.length > 0 ? (
              <button
                type="button"
                data-testid="career-gallery-export-csv"
                onClick={handleExportCsv}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
              >
                <FileSpreadsheet size={14} aria-hidden="true" />
                {bt("커리어 명세 CSV", "Export career CSV")}
              </button>
            ) : null}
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
                  data-testid={`career-gallery-rea-mode-${item.id}`}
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
                  data-testid={`career-gallery-rea-depth-${item.id}`}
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
          data-testid="career-gallery-rea-proof-status"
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
              "벤치마크: ArtStation Pro, Behance, Cara, CGWire Kitsu, KOCCA",
              "Benchmarks: ArtStation Pro, Behance, Cara, CGWire Kitsu, KOCCA",
            )}
          </span>
          {")"}
        </div>
      </section>
      <details className="rounded-xl border border-line bg-panel px-4 py-2.5">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-fg-2 marker:text-accent">
          {translateCurrentStaticSourceText("domains.collaboration.hiring.CreatorCareerPanel", "ko", "면책 안내")}
        </summary>
        <p className="mt-2 pb-1 text-xs leading-6 text-fg-3">
          창작자가 공개 권리를 확인하고 올린 링크예요. 경력은 본인 작성이며 검증 배지가 아니에요. 커버 이미지는 창작자가 등록한 외부 주소를 그대로 불러와 보여 주며, 이곳에 복제·저장하지 않아요.
        </p>
      </details>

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
        <div role="status" aria-label={t("collaboration.careerGallery.loading", "전시를 불러오는 중")} className="grid gap-4 md:grid-cols-2" aria-hidden="true">
          <div className="skeleton h-40 rounded-xl" />
          <div className="skeleton h-40 rounded-xl" />
          <div className="skeleton h-40 rounded-xl" />
          <div className="skeleton h-40 rounded-xl" />
        </div>
      )}

      {items?.length === 0 && (
        <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
          <img src="/images/empty-library.webp" alt="" aria-hidden="true" loading="lazy" decoding="async" className="mx-auto mb-4 h-32 w-full max-w-sm rounded-xl border border-line/60 object-cover" />
          <p className="text-sm font-medium text-fg">{t("collaboration.careerGallery.empty", "공개된 포트폴리오가 아직 없어요.")}</p>
          <p className="mt-1 text-xs leading-6 text-fg-3">경력·포트폴리오 탭에서 경력을 작성하고 공개 전시를 켜면 이곳에 표시돼요.</p>
        </div>
      )}

      {items && items.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2" role="group" aria-label="역할로 거르기">
              <button
                type="button"
                aria-pressed={roleFilter === "all"}
                onClick={() => {
                  setRoleFilter("all");
                  syncGalleryFilterParams({ role: "all" });
                }}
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
                  onClick={() => {
                    setRoleFilter(role);
                    syncGalleryFilterParams({ role });
                  }}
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
              <input
                type="search"
                data-testid="career-gallery-search"
                aria-label="작품명·작가·담당 범위 검색"
                value={searchQuery}
                onChange={(event) => {
                  const next = event.target.value;
                  setSearchQuery(next);
                  syncGalleryFilterParams({ q: next });
                }}
                placeholder="작품명·작가·담당 범위 검색"
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {visibleItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
              <p className="text-sm font-medium text-fg">{t("collaboration.careerGallery.emptyForRole", "이 역할로 공개된 포트폴리오가 아직 없어요.")}</p>
              <p className="mt-1 text-xs leading-6 text-fg-3">다른 역할을 골라 보거나 전체 전시로 돌아가세요.</p>
              <button
                type="button"
                data-testid="career-gallery-filter-reset"
                className={`${collabButton} mt-4 min-h-11`}
                onClick={() => {
                  setRoleFilter("all");
                  setSearchQuery("");
                  syncGalleryFilterParams({ role: "all", q: "" });
                }}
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
                      <span className="absolute bottom-3 left-3 rounded-full border border-line/60 bg-canvas/85 px-2.5 py-1 text-[11px] font-bold text-fg backdrop-blur-sm">
                        {CREATOR_HIRING_ROLES[item.role]}
                      </span>
                      {summary ? (
                        <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full border border-line/60 bg-canvas/85 px-2.5 py-1 text-[11px] font-bold text-fg backdrop-blur-sm">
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
                      <p className="line-clamp-4 whitespace-pre-wrap text-sm text-fg-2">{item.contribution}</p>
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
    </Container>
  );
}
