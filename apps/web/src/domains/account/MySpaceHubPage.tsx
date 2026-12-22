import { Compass, FileSpreadsheet, FolderInput, Link2, Play, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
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
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { MySpaceFinder } from "./MySpaceFinder";
import { MySpaceRecords } from "./MySpaceRecords";
import { buildMySpaceDailyPulse } from "./my-space-daily-pulse";
import {
  MY_SPACE_DESTINATIONS,
  MY_SPACE_TILES,
  filterMySpaceDestinations,
  findMySpaceDestination,
} from "./my-space-destinations";
import type { MySpaceCategory } from "./my-space-destinations";
import { buildMySpaceSummaryCsv } from "./my-space-summary-csv";
import "./account-scene.css";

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
  const copyTimer = useRef<number | undefined>(undefined);
  const continuity = useSyncExternalStore(subscribeCreatorContinuity, getCreatorContinuitySnapshot, getCreatorContinuityServerSnapshot);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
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

  const when = recent ? visitTime(recent.visitedAt, locale) : null;
  const recentName = recent ? creatorDestinationLabel(recent.id, locale)?.trim() || bt("최근 화면", "Recent screen") : "";
  const creatorRecent = pulse.domains[1].count;

  return (
    <Container size="wide" className="py-3 sm:py-6">
      <div data-testid="my-space-hub-root" className="my-space">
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
              {when ? <span>{when}</span> : null}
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
            return <PictureTile key={tile.href} to={tile.href} scene={tile.scene} label={bt(entry.ko, entry.en)} />;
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
        <SurfaceTelemetryAudioHud
          className="mt-3"
          testId="my-space-telemetry-hud"
          audioButtonTestId="my-space-telemetry-audio-btn"
          locale={locale}
          title={bt("내 공간 활동 밸런스", "My Space activity balance")}
          summaryBadge={recent ? bt("최근 세션 활성", "Recent active") : bt("새 시작 대기", "Ready to start")}
          segments={[
            { id: "reads", label: bt("감상", "Reads"), value: counts.reads, tone: "accent" },
            { id: "ratings", label: bt("평가·모음", "Ratings & lists"), value: counts.ratings + counts.collections, tone: "cool" },
            { id: "work", label: bt("창작 동선", "Creator steps"), value: creatorRecent, tone: "good" },
          ]}
        />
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
