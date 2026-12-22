import { ArrowRight, CalendarDays, Camera, Check, Compass, FileSpreadsheet, Headphones, Link2, MapPin, Play, Shield, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { CreatorEcosystemLayout } from "./CreatorEcosystemLayout";
import {
  buildFandomCosplayChecklistCsv,
  getFandomChecklistRules,
  parseFandomChecklistScope,
  type FandomChecklistScope,
} from "./fandom-credit-checklist-csv";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { copyText } from "@/shared/lib/copy-text";
import { FanCafePanel } from "@/domains/community/public/fan-cafe-panel";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SCOPE = "domains.creator-ecosystem.FandomCosplayPage";
const FANDOM_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["fandom-cosplay"];
const ECOSYSTEM_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (guide) => guide.id === "guide-ecosystem-research-fandom",
);
const HERO_AUDIO_BTN =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const GUIDE_ART = ["fandom-art-consent", "fandom-art-safety", "fandom-art-credit"] as const;

export function FandomCosplayPage() {
  const bt = useBilingual(SCOPE);
  const { pathname, hash } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const checklistScope: FandomChecklistScope = parseFandomChecklistScope(searchParams.get("scope"));
  const [workTag, setWorkTag] = useState(() => searchParams.get("tag") ?? "");
  const [copyFandomState, setCopyFandomState] = useState<"idle" | "copied" | "failed">("idle");
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const updateFandomScope = (nextScope: FandomChecklistScope, nextTag = workTag) => {
    setWorkTag(nextTag);
    const next = new URLSearchParams(searchParams);
    if (nextScope !== "cosplay") next.set("scope", nextScope);
    else next.delete("scope");
    if (nextTag.trim()) next.set("tag", nextTag);
    else next.delete("tag");
    setSearchParams(next, { replace: true });
  };

  const handleCopyFandomLink = async () => {
    const next = new URLSearchParams(searchParams);
    const qs = next.toString();
    const ok = await copyText(`${window.location.origin}${pathname}${qs ? `?${qs}` : ""}${hash}`);
    setCopyFandomState(ok ? "copied" : "failed");
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyFandomState("idle"), 2400);
  };

  const handleExportChecklistCsv = () => {
    const csv = buildFandomCosplayChecklistCsv(checklistScope, workTag);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-fandom-checklist-${checklistScope}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const guide = [
    {
      icon: Camera,
      art: GUIDE_ART[0],
      title: bt("촬영 동의 우선", "Consent first"),
      text: bt(
        "피사체·촬영자 동의와 공개 범위를 확인하고, 타인의 사진을 무단으로 재업로드하지 마세요.",
        "Confirm consent and publication scope with subjects and photographers — never re-upload someone else's photos without permission.",
      ),
    },
    {
      icon: Shield,
      art: GUIDE_ART[1],
      title: bt("개인정보 · 미성년자 보호", "Privacy · minor protection"),
      text: bt(
        "집이나 학교처럼 정확한 위치와 개인 연락처는 드러내지 말고, 미성년자가 나오는 콘텐츠는 보호자와 행사 규정을 먼저 따라 주세요.",
        "Keep exact locations and personal contacts private; for content involving minors, guardian and event rules come first.",
      ),
    },
    {
      icon: UsersRound,
      art: GUIDE_ART[2],
      title: bt("크레딧과 권리 표시", "Credits & rights"),
      text: bt(
        "코스플레이어, 사진가, 의상·소품 제작자와 원작을 구분해 크레딧하고 상업적 이용은 별도 허락을 확인하세요.",
        "Credit cosplayers, photographers, costume and prop makers, and the original work separately — confirm permission for commercial use.",
      ),
    },
  ] as const;

  return (
    <CreatorEcosystemLayout
      title={bt("팬덤 · 코스프레 허브", "Fandom · cosplay hub")}
      intro={bt(
        "팬아트 커뮤니티의 이미지 첨부, 댓글, 검색, 신고 기능을 그대로 써서 코스프레와 행사 정보를 작품 팬덤 안에서 나눠요.",
        "Uses the existing fan-art community's image, comment, search, and report features to connect cosplay and event info inside each fandom.",
      )}
    >
      <AtelierPageVisualHero
        testId="fandom-cosplay-atelier-hero"
        imageSrc={FANDOM_HERO.src}
        imageAlt={bt(FANDOM_HERO.altKo, FANDOM_HERO.altEn)}
        eyebrow={bt(FANDOM_HERO.eyebrowKo, FANDOM_HERO.eyebrowEn)}
        title={bt(FANDOM_HERO.titleKo, FANDOM_HERO.titleEn)}
        subtitle={bt(FANDOM_HERO.subtitleKo, FANDOM_HERO.subtitleEn)}
        chips={[
          {
            label: bt(FANDOM_HERO.chips[0].labelKo, FANDOM_HERO.chips[0].labelEn),
            value: bt(`보호 원칙 ${guide.length}가지`, `${guide.length} core norms`),
          },
          ...FANDOM_HERO.chips.slice(1).map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          })),
        ]}
        disclosureLabel={bt("태그·크레딧 안내 · 오디오 브리핑", "Tagging guide & audio briefing")}
        disclosureCount={2}
      >
        <p className="m-0">
          {bt(
            "코스프레 기본 필터에 캐릭터·작품·제작자·사진가·행사 태그를 달아 검색과 크레딧을 한눈에 정리해요.",
            "Tag character, work, maker, photographer, and event on cosplay posts for clear search and credits.",
          )}
        </p>
        {ECOSYSTEM_AUDIO_GUIDE ? (
          <div className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                </span>
                <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-accent">
                  {bt(ECOSYSTEM_AUDIO_GUIDE.badgeKo, ECOSYSTEM_AUDIO_GUIDE.badgeEn)}
                </span>
              </div>
              <button
                type="button"
                data-testid="fandom-hero-audio-toggle"
                aria-pressed={heroAudioOpen}
                onClick={() => setHeroAudioOpen((prev) => !prev)}
                className={`${HERO_AUDIO_BTN} ${heroAudioOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
              >
                {heroAudioOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                <span>{heroAudioOpen ? bt("오디오 닫기", "Close audio") : bt("오디오 브리핑 듣기", "Listen to briefing")}</span>
              </button>
            </div>
            {heroAudioOpen ? (
              <audio
                data-testid="fandom-hero-guide-audio"
                controls
                preload="none"
                src={ECOSYSTEM_AUDIO_GUIDE.src}
                aria-label={bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={ECOSYSTEM_AUDIO_GUIDE.captionsSrc}
                  srcLang="ko"
                  label={bt("한국어 자막", "Korean captions")}
                  default
                />
              </audio>
            ) : null}
          </div>
        ) : null}
      </AtelierPageVisualHero>

      <section id="fandom-feed" aria-labelledby="fandom-feed-title" className="rounded-2xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Compass size={20} className="text-accent" aria-hidden="true" />
            <h2 id="fandom-feed-title" className="break-keep text-xl font-bold">
              {bt("코스프레 피드", "Cosplay feed")}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="fandom-copy-link"
              onClick={() => { void handleCopyFandomLink(); }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-bold text-fg-2 hover:bg-raised"
            >
              {copyFandomState === "copied" ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {copyFandomState === "copied"
                ? bt("허브 주소 복사됨", "Hub link copied")
                : copyFandomState === "failed"
                  ? bt("주소창에서 복사해 주세요", "Copy URL from address bar")
                  : bt("허브 주소 복사", "Copy hub link")}
            </button>
            <button
              type="button"
              data-testid="fandom-export-checklist-csv"
              onClick={handleExportChecklistCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-bold text-fg-2 hover:bg-raised"
            >
              <FileSpreadsheet size={14} aria-hidden="true" />
              {bt("동의·크레딧 점검표 CSV", "Export consent CSV")}
            </button>
            <Link
              to="/community"
              className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-bold hover:bg-raised"
            >
              {bt("전체 팬 커뮤니티", "All fan communities")}
            </Link>
          </div>
        </div>
        <SurfaceTelemetryAudioHud
          testId="fandom-cosplay-telemetry-hud"
          audioButtonTestId="fandom-cosplay-audio-btn"
          locale={bt("ko", "en") === "en" ? "en" : "ko"}
          className="mt-4"
          title={bt("팬덤 동의·크레딧 기준 현황", "Fandom consent & credit baseline")}
          summaryBadge={workTag.trim() ? `#${workTag.trim()}` : bt("기본 범위", "Default scope")}
          segments={[
            { id: "rules", label: bt("점검 항목", "Checklist rules"), value: getFandomChecklistRules(checklistScope).length, tone: "good" },
            { id: "promises", label: bt("보호 원칙", "Core promises"), value: guide.length, tone: "accent" },
            { id: "tag", label: bt("지정 태그", "Active tag"), value: workTag.trim() ? 1 : 0, tone: "cool" },
          ]}
        />
      </section>

      <FanCafePanel
        scope="pencafe"
        targetId="creator-ecosystem-fandom"
        targetLabel={bt("코스프레 · 팬덤", "Cosplay · fandom")}
        initialKind="cosplay"
        emptyGuide={{
          icon: Camera,
          title: bt("아직 올라온 코스프레가 없어요", "No cosplay posts yet"),
          description: bt(
            "첫 코스프레 사진을 올려 팬덤을 깨워 보세요. 촬영 동의와 크레딧 표시만 잊지 마세요.",
            "Wake up the fandom with the first cosplay photo. Just remember consent and credits.",
          ),
          primary: {
            href: "/community",
            label: bt("팬 커뮤니티에서 글 쓰기", "Write in the fan community"),
          },
          secondary: {
            href: "#fandom-guide",
            label: bt("가이드 다시 보기", "Re-read the guide"),
          },
        }}
      />
      <SiteDisclosure id="fandom-guide" title={bt("참여 안내 · 촬영 동의 · 행사", "Participation, photo consent and events")} defaultOpen={hash === "#fandom-guide"} className="mt-5">
      <section id="fandom-guide-content" aria-labelledby="fandom-guide-title">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow text-accent">{bt("팬덤 이용 안내", "FANDOM GUIDE")}</p>
            <h2 id="fandom-guide-title" className="mt-2 text-xl font-bold">
              {bt("팬덤 문화를 지키는 세 가지 약속", "Three promises that keep fandom culture healthy")}
            </h2>
          </div>
          <p className="max-w-xl text-sm leading-6 text-fg-2">
            {bt(
              "코스프레 피드에 올리기 전에 한 번만 읽어 주세요. 서로 동의하고 크레딧을 밝혀야 팬덤이 오래가요.",
              "Read once before posting to the cosplay feed — consent and credit keep fandom going.",
            )}
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {guide.map(({ icon: Icon, art, title, text }) => (
            <article key={title} className="overflow-hidden rounded-2xl border border-line bg-panel">
              <div
                className={`fandom-guide-art ${art} relative flex h-28 items-center justify-center overflow-hidden`}
                aria-hidden="true"
              >
                <Icon size={44} strokeWidth={1.4} className="fandom-guide-art-icon" />
                <Compass size={18} className="fandom-guide-art-spark absolute right-4 top-4" aria-hidden="true" />
              </div>
              <div className="p-5">
                <h3 className="font-bold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-fg-2">{text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="fandom-event-title"
        className="relative overflow-hidden rounded-3xl border border-line bg-panel p-6 sm:p-8"
      >
        <div className="fandom-event-backdrop" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-accent">
              <CalendarDays size={20} aria-hidden="true" />
              <p className="eyebrow">{bt("행사 · 모임 찾기", "EVENT · MEETUP")}</p>
            </div>
            <h2 id="fandom-event-title" className="mt-3 text-2xl font-bold tracking-tight">
              {bt("코스프레 행사, 같이 갈 동료를 찾아보세요", "Going to a cosplay event? Find company")}
            </h2>
            <p className="mt-3 text-sm leading-7 text-fg-2">
              {bt(
                "행사명·날짜·장소 태그로 동행을 찾고, 오프라인 모임은 공개 장소에서 안전하게 만나세요.",
                "Tag event name, date, and venue to find company, and keep offline meetups in public venues.",
              )}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                to="/community"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-bold text-on-accent transition-colors hover:brightness-110"
              >
                <MapPin size={16} aria-hidden="true" />
                {bt("행사 글 모아보기", "Browse event posts")}
              </Link>
              <a
                href="#fandom-feed"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-5 text-sm font-bold hover:bg-raised"
              >
                {bt("피드로 이동", "Go to feed")} <ArrowRight size={16} aria-hidden="true" />
              </a>
            </div>
          </div>
          <div className="fandom-event-art" aria-hidden="true">
            <Camera size={56} strokeWidth={1.2} />
          </div>
        </div>
      </section>

      <section className="mt-5 rounded-2xl border border-line bg-panel p-5" aria-label={bt("유형별 크레딧·안전 점검표", "Credit & safety checklist by activity")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label={bt("활동 유형 선택", "Select activity scope")}>
            {([
              ["cosplay", bt("코스프레 업로드", "Cosplay post")],
              ["photoshoot", bt("스튜디오·야외 촬영", "Photoshoot")],
              ["event-meetup", bt("오프라인 행사 동행", "Event meetup")],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                data-testid={`fandom-scope-${key}`}
                aria-pressed={checklistScope === key}
                onClick={() => updateFandomScope(key)}
                className={
                  checklistScope === key
                    ? "inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-3.5 text-xs font-bold text-accent"
                    : "inline-flex min-h-11 items-center rounded-xl border border-line bg-canvas px-3.5 text-xs font-semibold text-fg-2 hover:bg-raised"
                }
              >
                {label}
              </button>
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-xs font-semibold text-fg-2">
            <span>{bt("작품·행사 태그", "Work or event tag")}</span>
            <input
              type="text"
              data-testid="fandom-work-tag-input"
              maxLength={60}
              value={workTag}
              onChange={(event) => updateFandomScope(checklistScope, event.target.value)}
              placeholder={bt("예: 서코_코스프레", "e.g. seoul_comic_world")}
              className="min-h-11 rounded-xl border border-line bg-canvas px-3 text-xs text-fg"
            />
          </label>
        </div>
        <ul className="mt-4 grid gap-2 sm:grid-cols-3">
          {getFandomChecklistRules(checklistScope).map((rule) => (
            <li key={rule.code} className="rounded-xl border border-line bg-canvas/60 p-3 text-xs leading-5 text-fg-2">
              {bt(rule.requirementKo, rule.requirementEn)}
            </li>
          ))}
        </ul>
      </section>
      </SiteDisclosure>
    </CreatorEcosystemLayout>
  );
}
