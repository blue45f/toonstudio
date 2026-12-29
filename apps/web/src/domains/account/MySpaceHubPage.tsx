import { ChevronDown, Compass, FileSpreadsheet, FolderInput, Headphones, Link2, Play, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import {
  creatorDestinationLabel,
  getCreatorContinuityServerSnapshot,
  getCreatorContinuitySnapshot,
  subscribeCreatorContinuity,
} from "@/shared/lib/creator-continuity";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { MySpaceFinder } from "./MySpaceFinder";
import { MySpaceRecords } from "./MySpaceRecords";
import { buildMySpaceDailyPulse } from "./my-space-daily-pulse";
import { ObjectArt } from "./ObjectArt";
import {
  MY_SPACE_DESTINATIONS,
  MY_SPACE_TILES,
  filterMySpaceDestinations,
  findMySpaceDestination,
} from "./my-space-destinations";
import type { MySpaceCategory } from "./my-space-destinations";
import { buildMySpaceSummaryCsv } from "./my-space-summary-csv";
import "./account-scene.css";

const MY_SPACE_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["my-space"];
const MY_SPACE_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (item) => item.id === "guide-automation-developer-api",
);
const AUDIO_TOGGLE_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

function visitTime(value: number, locale: "ko" | "en"): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-US", {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function downloadCsv(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 내 공간: 이어 하기 표지 하나, 그림 타일 여섯, 기록의 점과 막대.
 * 나머지 목적지·찾기·주소 복사·CSV는 모두 더보기에 있다.
 */
export function MySpaceHubPage() {
  const bt = useBilingual("MySpaceHubPage");
  const locale = useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en");
  const hydrated = useHydrated();
  const { status: sessionStatus } = useSession();
  const reads = useApp((state) => state.reads);
  const ratings = useApp((state) => state.ratings);
  const collections = useApp((state) => state.collections);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const role = searchParams.get("role")?.trim().toLowerCase() || "all";
  const query = searchParams.get("q") ?? "";
  const [finderOpen, setFinderOpen] = useState(() => Boolean(query) || (role !== "all" && role !== "choose"));
  const [finderFocus, setFinderFocus] = useState(false);
  const [copied, setCopied] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);
  const copyTimer = useRef<number | undefined>(undefined);
  const continuity = useSyncExternalStore(subscribeCreatorContinuity, getCreatorContinuitySnapshot, getCreatorContinuityServerSnapshot);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  useEffect(() => {
    setTelemetryOpen(isExpert);
  }, [isExpert]);
  useDocumentTitle(bt("내 공간", "My Space"));

  const counts = hydrated
    ? {
        reads: reads && typeof reads === "object" ? Object.keys(reads).length : 0,
        ratings: ratings && typeof ratings === "object" ? Object.keys(ratings).length : 0,
        collections: Array.isArray(collections) ? collections.length : 0,
      }
    : { reads: 0, ratings: 0, collections: 0 };
  const recentEntries = useMemo(() => (Array.isArray(continuity?.recent)
    ? continuity.recent.filter((entry) => Boolean(entry && typeof entry.href === "string" && entry.href.trim().startsWith("/")))
    : []), [continuity]);
  const recent = recentEntries.find((entry) => entry.id === "studio") ?? recentEntries[0] ?? null;
  const pulse = useMemo(() => buildMySpaceDailyPulse({
    hydrated, readsCount: counts.reads, ratingsCount: counts.ratings, collectionsCount: counts.collections,
    recentEntries, sessionStatus, activeCategory: role,
  }), [hydrated, counts.reads, counts.ratings, counts.collections, recentEntries, sessionStatus, role]);

  function writeParams(patch: Readonly<Record<string, string | null>>, replace = false) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    navigate({ pathname: location.pathname, search: next.toString(), hash: location.hash }, {
      replace, state: location.state, preventScrollReset: true,
    });
  }

  function closeFinder() {
    setFinderOpen(false);
    writeParams({ role: null, q: null });
  }

  async function copyLink() {
    const writeText = navigator.clipboard?.writeText;
    if (typeof writeText !== "function") return setCopied(false);
    try {
      await writeText.call(navigator.clipboard, `${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  function exportCsv() {
    const nowIso = new Date().toISOString();
    downloadCsv(buildMySpaceSummaryCsv({
      exportedAt: nowIso,
      roleFilter: role,
      searchQuery: query,
      readsCount: counts.reads,
      ratingsCount: counts.ratings,
      collectionsCount: counts.collections,
      recentEntries,
      destinations: filterMySpaceDestinations(role, query).map((entry) => [bt(entry.ko, entry.en), bt(entry.hintKo, entry.hintEn), entry.href, entry.group] as const),
    }), `toonstudio-my-space-${nowIso.slice(0, 10)}.csv`);
  }

  const tileHrefs = new Set(MY_SPACE_TILES.map((tile) => tile.href));
  const more: MoreItem[] = [
    { label: bt("찾기", "Find"), icon: Search, onSelect: () => { setFinderOpen(true); setFinderFocus(true); } },
    ...(recent ? [] : [
      { label: bt("파일 가져오기", "Import a file"), icon: FolderInput, to: "/studio/import" },
      { label: bt("샘플 보기", "Open the sample"), icon: Compass, to: "/production/projects/sample-project/overview" },
    ]),
    ...MY_SPACE_DESTINATIONS.filter((entry) => !tileHrefs.has(entry.href)).map((entry) => ({ label: bt(entry.ko, entry.en), to: entry.href })),
    { label: copied ? bt("복사됨", "Copied") : bt("주소 복사", "Copy link"), icon: Link2, onSelect: () => { void copyLink(); } },
    { label: bt("기록 CSV", "Records CSV"), icon: FileSpreadsheet, onSelect: exportCsv },
  ];

  const isKo = locale === "ko";
  const pick = (koText: string, enText: string) => (isKo ? koText : enText);
  const when = recent ? visitTime(recent.visitedAt, locale) : null;
  const recentName = recent ? creatorDestinationLabel(recent.id, locale)?.trim() || bt("최근 화면", "Recent screen") : "";
  const creatorRecent = pulse.domains[1].count;

  return (
    <Container size="wide" className="py-3 sm:py-6">
      <div data-testid="my-space-hub-root" data-ui-experience={experienceLevel} className="my-space">
        <SceneHead
          scene={recent ? "desk" : "courier"}
          title={bt("내 공간", "My Space")}
          action={recent
            ? { label: bt("이어 하기", "Continue"), icon: Play, to: recent.href }
            : { label: bt("작품 시작", "Start a work"), icon: Plus, to: "/create" }}
          more={more}
          moreLabel={bt("더보기", "More")}
        >
          {recent ? (
            <p className="my-space__recent" data-testid="my-space-recent">
              <strong data-testid="my-space-recent-title">{recentName}</strong>
              {when ? <span className="tabular-nums">{when}</span> : null}
            </p>
          ) : null}
        </SceneHead>

        {finderOpen ? (
          <MySpaceFinder
            role={role}
            query={query}
            focusOnOpen={finderFocus}
            onRole={(next: MySpaceCategory) => writeParams({ role: next })}
            onQuery={(next) => writeParams({ q: next || null }, true)}
            onReset={() => writeParams({ role: "all", q: null })}
            onClose={closeFinder}
          />
        ) : null}

        <PictureGrid min="9.5rem" label={bt("바로가기", "Shortcuts")} className="my-space__tiles">
          {MY_SPACE_TILES.map((tile) => {
            const entry = findMySpaceDestination(tile.href);
            return <PictureTile key={tile.href} to={tile.href} {...("art" in tile ? { art: <ObjectArt name={tile.art} /> } : { scene: tile.scene })} label={bt(entry.ko, entry.en)} />;
          })}
        </PictureGrid>
        <MySpaceRecords
          hydrated={hydrated}
          records={[
            { id: "reads", label: bt("읽음", "Read"), count: counts.reads },
            { id: "ratings", label: bt("평가", "Rated"), count: counts.ratings },
            { id: "collections", label: bt("모음", "Lists"), count: counts.collections },
            { id: "work", label: bt("작업", "Work"), count: creatorRecent },
          ]}
        />
        <details
          data-testid="my-space-telemetry-disclosure"
          className="group/myspace-telemetry mt-3 rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
          open={telemetryOpen}
          onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
            <span>{bt("내 공간 활동 분포 · 오디오 요약", "My Space activity balance & audio")}</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-fg-2 transition-transform duration-150 group-open/myspace-telemetry:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="pb-3 pt-1" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
            <SurfaceTelemetryAudioHud
              testId="my-space-telemetry-hud"
              audioButtonTestId="my-space-telemetry-audio-btn"
              active={telemetryOpen}
              locale={locale}
              title={bt("내 공간 활동 밸런스", "My Space activity balance")}
              summaryBadge={recent ? bt("최근 세션 활성", "Recent active") : bt("새 시작 대기", "Ready to start")}
              segments={[
                { id: "reads", label: bt("감상", "Reads"), value: counts.reads, tone: "accent" },
                { id: "ratings", label: bt("평가·모음", "Ratings & lists"), value: counts.ratings + counts.collections, tone: "cool" },
                { id: "work", label: bt("창작 동선", "Creator steps"), value: creatorRecent, tone: "good" },
              ]}
            />
          </div>
        </details>
        <div className="my-4">
          <AtelierPageVisualHero
            testId="my-space-atelier-visual-hero"
            imageSrc={MY_SPACE_HERO.src}
            imageAlt={pick(MY_SPACE_HERO.altKo, MY_SPACE_HERO.altEn)}
            eyebrow={pick(MY_SPACE_HERO.eyebrowKo, MY_SPACE_HERO.eyebrowEn)}
            title={pick(MY_SPACE_HERO.titleKo, MY_SPACE_HERO.titleEn)}
            subtitle={pick(MY_SPACE_HERO.subtitleKo, MY_SPACE_HERO.subtitleEn)}
            chips={MY_SPACE_HERO.chips.map((chip) => ({
              label: pick(chip.labelKo, chip.labelEn),
              value: pick(chip.valueKo, chip.valueEn),
            }))}
            disclosureLabel={pick("오디오 가이드 · 로컬 보관 안내", "Audio guide & local storage notes")}
            disclosureCount={2}
          >
            <p className="m-0 [word-break:keep-all]">
              {pick(
                "최근 작업 동선과 감상 기록은 기기에 먼저 보관되며, 더보기 메뉴에서 언제든 주소 복사나 CSV 백업을 실행할 수 있어요.",
                "Recent sessions and reading activity stay stored on this device first, with link copy and CSV backup available anytime in More.",
              )}
            </p>
            {MY_SPACE_AUDIO_GUIDE ? (
              <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-fg [word-break:keep-all]">
                    {pick(MY_SPACE_AUDIO_GUIDE.titleKo, MY_SPACE_AUDIO_GUIDE.titleEn)}
                  </span>
                  <button
                    type="button"
                    data-testid="my-space-guide-audio-toggle"
                    aria-pressed={audioOpen}
                    onClick={() => setAudioOpen((open) => !open)}
                    className={`${AUDIO_TOGGLE_BTN_CLASS} ${
                      audioOpen
                        ? "border-accent/60 bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    {audioOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                    <Headphones size={14} aria-hidden="true" />
                    <span>{audioOpen ? pick("오디오 닫기", "Close audio") : pick("오디오 가이드 듣기", "Listen to audio guide")}</span>
                  </button>
                </div>
                {audioOpen ? (
                  <audio
                    data-testid="my-space-guide-audio-player"
                    controls
                    preload="none"
                    src={MY_SPACE_AUDIO_GUIDE.src}
                    aria-label={pick(MY_SPACE_AUDIO_GUIDE.titleKo, MY_SPACE_AUDIO_GUIDE.titleEn)}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={MY_SPACE_AUDIO_GUIDE.captionsSrc}
                      srcLang={isKo ? "ko" : "en"}
                      label={pick("오디오 가이드 자막", "Audio guide captions")}
                      default
                    />
                  </audio>
                ) : null}
              </div>
            ) : null}
          </AtelierPageVisualHero>
        </div>
        {sessionStatus === "authenticated" ? null : (
          <p className="my-space__local" data-testid="my-space-local-note">
            {bt("이 기기에만 저장", "Saved on this device only")}
            <Link href="/auth/login?next=%2Fmy">{bt("로그인", "Sign in")}</Link>
          </p>
        )}

      </div>
    </Container>
  );
}
