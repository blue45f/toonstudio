import {
  Download,
  GraduationCap,
  HandHeart,
  Headphones,
  Lightbulb,
  Link2,
  PenLine,
  Search,
  Sprout,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";

import {
  CREATOR_SUPPORT_CATEGORIES,
  CREATOR_SUPPORT_OFFER_TYPES,
  validateCreatorSupportApplication,
  type CreatorSupportCategory,
  type CreatorSupportNeed,
  type CreatorSupportOfferType,
  type CreatorSupportProject,
} from "@toonstudio/contracts/creator-support";

import "./creator-support-i18n";
import "./legal-scene.css";
import {
  CreatorSupportApplicationSection,
  type CreatorSupportApplicationForm,
  type CreatorSupportSubmitStatus,
} from "./CreatorSupportApplicationSection";
import {
  getMyCreatorSupportApplication,
  listCreatorSupportProjects,
  listMyCreatorSupportOffers,
  submitCreatorSupportApplication,
  submitCreatorSupportOffer,
  type CreatorSupportApplicationSnapshot,
  type CreatorSupportReceivedOffer,
} from "./creator-support-api";
import {
  buildCreatorSupportProjectsCsv,
  downloadCreatorSupportCsv,
  parseCreatorSupportCategoryParam,
  parseCreatorSupportQueryParam,
} from "./creator-support-csv";
import { copyPageAddress } from "./copy-page-address";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { getApiErrorMessage } from "@/platform/api";
import {
  ATELIER_CLARITY_PAGE_HEROES_24,
  NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useI18n, useT } from "@/shared/lib/i18n";
import { MotionEmptyState } from "@/shared/motion-assets/motion-assets-empty";

const CATEGORY_ICONS: Record<CreatorSupportCategory, typeof GraduationCap> = {
  student: GraduationCap,
  amateur: Lightbulb,
  emerging: Sprout,
};

const CREATOR_SUPPORT_HERO = ATELIER_CLARITY_PAGE_HEROES_24["creator-care-concierge"];
const SUPPORT_AUDIO_GUIDE = NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4[3];
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** 프로젝트 카드 모양의 로딩 스켈레톤: 실제 카드 레이아웃과 같은 자리를 차지한다. */
function CreatorSupportProjectSkeleton() {
  const t = useT();
  return (
    <div className="grid gap-4 lg:grid-cols-2" role="status" aria-label={t("creatorSupport.projects.loading")}>
      {[0, 1, 2, 3].map((key) => (
        <div key={key} className="rounded-3xl border border-line bg-card p-6" aria-hidden="true">
          <div className="flex items-start justify-between gap-3">
            <div className="size-11 rounded-xl bg-panel" />
            <div className="h-6 w-20 rounded-full bg-panel" />
          </div>
          <div className="mt-4 h-6 w-2/3 rounded-lg bg-panel" />
          <div className="mt-2 h-4 w-1/3 rounded-lg bg-panel" />
          <div className="mt-3 space-y-2">
            <div className="h-4 rounded-lg bg-panel" />
            <div className="h-4 w-5/6 rounded-lg bg-panel" />
          </div>
          <div className="mt-4 flex gap-2">
            <div className="h-6 w-16 rounded-full bg-panel" />
            <div className="h-6 w-20 rounded-full bg-panel" />
          </div>
        </div>
      ))}
    </div>
  );
}

const NEED_KEY = (need: CreatorSupportNeed) => `creatorSupport.needs.${need}`;
const formatWon = (value: number) => `₩${value.toLocaleString("ko-KR")}`;

const INITIAL_APPLICATION: CreatorSupportApplicationForm = {
  category: "student",
  ageBand: "adult",
  applicantRole: "self",
  title: "",
  story: "",
  intendedUse: "",
  supportNeeds: ["mentorship"],
  portfolioUrl: "",
  estimatedBudgetWon: 0,
  guardianConfirmed: false,
  consentAccepted: false,
};

interface OfferForm {
  type: CreatorSupportOfferType;
  contactEmail: string;
  message: string;
  consentAccepted: boolean;
  website: string;
}

const INITIAL_OFFER: OfferForm = {
  type: "mentorship",
  contactEmail: "",
  message: "",
  consentAccepted: false,
  website: "",
};

type SubmitStatus = CreatorSupportSubmitStatus;

export function CreatorSupportPage() {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const { status: sessionStatus } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  useDocumentTitle(t("creatorSupport.documentTitle"));

  const [filter, setFilter] = useState<CreatorSupportCategory | "">(
    () => parseCreatorSupportCategoryParam(searchParams.get("category")),
  );
  const [searchQuery, setSearchQuery] = useState(() =>
    parseCreatorSupportQueryParam(searchParams.get("q")),
  );
  const [projects, setProjects] = useState<CreatorSupportProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<CreatorSupportProject | null>(null);
  const [offer, setOffer] = useState<OfferForm>(INITIAL_OFFER);
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerStatus, setOfferStatus] = useState<SubmitStatus>(null);
  const [application, setApplication] = useState<CreatorSupportApplicationForm>(INITIAL_APPLICATION);
  const [applicationBusy, setApplicationBusy] = useState(false);
  const [applicationStatus, setApplicationStatus] = useState<SubmitStatus>(null);
  const [myApplication, setMyApplication] =
    useState<CreatorSupportApplicationSnapshot | null>(null);
  const [receivedOffers, setReceivedOffers] =
    useState<CreatorSupportReceivedOffer[]>([]);
  const [privateLoading, setPrivateLoading] = useState(false);
  const [privateError, setPrivateError] = useState("");
  const [guideAudioOpen, setGuideAudioOpen] = useState(false);

  const syncUrlParams = (nextCategory: CreatorSupportCategory | "", nextQuery: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextCategory) next.set("category", nextCategory);
    else next.delete("category");
    if (nextQuery.trim()) next.set("q", nextQuery.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleSelectCategory = (nextCategory: CreatorSupportCategory | "") => {
    setFilter(nextCategory);
    syncUrlParams(nextCategory, searchQuery);
  };

  const handleSearchChange = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setSearchQuery(cleaned);
    syncUrlParams(filter, cleaned);
  };

  const visibleProjects = useMemo(() => {
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) return projects;
    return projects.filter((project) =>
      `${project.title} ${project.creatorName} ${project.story}`.toLowerCase().includes(trimmed),
    );
  }, [projects, searchQuery]);

  const handleCopySupportLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (filter) params.set("category", filter);
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    await copyPageAddress(shareUrl);
  };

  const handleExportProjectsCsv = () => {
    const csv = buildCreatorSupportProjectsCsv(visibleProjects, locale);
    downloadCreatorSupportCsv(`toonstudio-creator-support-${locale}.csv`, csv);
  };

  const load = useCallback(() => {
    setLoading(true);
    setLoadError("");
    listCreatorSupportProjects(filter)
      .then((data) => setProjects(data.items))
      .catch((error) =>
        void getApiErrorMessage(error, t("creatorSupport.error.load")).then(setLoadError),
      )
      .finally(() => setLoading(false));
  }, [filter, t]);

  useEffect(() => {
    load();
  }, [load]);

  const loadPrivate = useCallback(() => {
    if (sessionStatus !== "authenticated") {
      setMyApplication(null);
      setReceivedOffers([]);
      setPrivateError("");
      return;
    }
    setPrivateLoading(true);
    setPrivateError("");
    Promise.all([
      getMyCreatorSupportApplication(),
      listMyCreatorSupportOffers(),
    ])
      .then(([applicationResponse, offerResponse]) => {
        setMyApplication(applicationResponse.item);
        setReceivedOffers(offerResponse.items);
      })
      .catch((error) => {
        void getApiErrorMessage(error, t("creatorSupport.mine.loadError")).then(
          setPrivateError,
        );
      })
      .finally(() => setPrivateLoading(false));
  }, [sessionStatus, t]);

  useEffect(() => {
    loadPrivate();
  }, [loadPrivate]);

  const toggleNeed = (need: CreatorSupportNeed) => {
    setApplication((current) => ({
      ...current,
      supportNeeds: current.supportNeeds.includes(need)
        ? current.supportNeeds.filter((item) => item !== need)
        : [...current.supportNeeds, need],
    }));
  };

  const submitApplication = async (event: FormEvent) => {
    event.preventDefault();
    if (applicationBusy) return;
    const parsed = validateCreatorSupportApplication(application);
    if (!parsed.ok) {
      setApplicationStatus({ kind: "error", message: parsed.error });
      return;
    }
    setApplicationBusy(true);
    setApplicationStatus(null);
    try {
      await submitCreatorSupportApplication(parsed.value);
      setApplicationStatus({
        kind: "success",
        message: t("creatorSupport.apply.success"),
      });
      setApplication(INITIAL_APPLICATION);
      loadPrivate();
    } catch (error) {
      setApplicationStatus({
        kind: "error",
        message: await getApiErrorMessage(error, t("creatorSupport.error.submit")),
      });
    } finally {
      setApplicationBusy(false);
    }
  };

  const submitOffer = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || offerBusy) return;
    setOfferBusy(true);
    setOfferStatus(null);
    try {
      await submitCreatorSupportOffer(selected.id, offer);
      setOfferStatus({
        kind: "success",
        message: t("creatorSupport.offer.success"),
      });
      setOffer(INITIAL_OFFER);
    } catch (error) {
      setOfferStatus({
        kind: "error",
        message: await getApiErrorMessage(error, t("creatorSupport.error.submit")),
      });
    } finally {
      setOfferBusy(false);
    }
  };

  const filters = useMemo(
    () => [
      ["", t("creatorSupport.filters.all")],
      ...CREATOR_SUPPORT_CATEGORIES.map((value) => [
        value,
        t(`creatorSupport.filters.${value}`),
      ]),
    ] as const,
    [t],
  );

  const en = locale === "en";
  const more: MoreItem[] = [
    { id: "browse", label: t("creatorSupport.hero.browse"), href: "#creator-support-projects", icon: HandHeart },
    { id: "copy", label: en ? "Copy filter link" : "필터 주소 복사", icon: Link2, onSelect: () => void handleCopySupportLink() },
    { id: "csv", label: en ? "Export projects CSV" : "공개 프로젝트 CSV", icon: Download, onSelect: handleExportProjectsCsv },
  ];

  return (
    <Container size="wide" className="py-4 [word-break:keep-all] sm:py-6">
      <SceneHead
        scene="assist"
        size="hero"
        title={en ? "Creator aid" : "작가 지원"}
        titleId="creator-support-title"
        corner={<SiteContextualSubNav pathnameOverride="/community" />}
        action={{ label: en ? "Apply" : "신청", href: "#creator-support-apply", icon: PenLine }}
        more={more}
        moreLabel={en ? "More" : "더보기"}
      />

      <PictureGrid label={en ? "Support paths" : "지원 갈래"} flow="row" min="9rem">
        <PictureTile
          href="#creator-support-apply"
          scene="lesson"
          ratio="wide"
          label={en ? "Get help" : "지원받기"}
          description={t("creatorSupport.paths.receiveTitle")}
        />
        <PictureTile
          href="#creator-support-projects"
          scene="gallery"
          ratio="wide"
          label={en ? "Give help" : "지원하기"}
          description={t("creatorSupport.paths.giveTitle")}
        />
      </PictureGrid>

      <div className="mt-5">
        <AtelierPageVisualHero
          imageSrc={CREATOR_SUPPORT_HERO.src}
          imageAlt={t("creatorSupport.visual.imageAlt")}
          eyebrow={t("creatorSupport.visual.eyebrow")}
          title={t("creatorSupport.visual.title")}
          subtitle={t("creatorSupport.visual.subtitle")}
          chips={[
            { label: t("creatorSupport.visual.projectsChip"), value: `${visibleProjects.length}` },
            { label: t("creatorSupport.visual.filterChip"), value: filter ? t(`creatorSupport.filters.${filter}`) : t("creatorSupport.filters.all") },
            { label: t("creatorSupport.visual.payoutChip"), value: t("creatorSupport.visual.payoutStatus") },
          ]}
          disclosureLabel={t("creatorSupport.visual.guideLabel")}
          disclosureCount={3}
        >
          <p>{t("creatorSupport.visual.guideNote")}</p>
          <p>{t("creatorSupport.safety.money")}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              aria-pressed={guideAudioOpen}
              onClick={() => setGuideAudioOpen((open) => !open)}
              className={`${HERO_MEDIA_BTN_CLASS} ${guideAudioOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
            >
              <Headphones size={14} aria-hidden="true" />
              <span>{en ? SUPPORT_AUDIO_GUIDE.titleEn : SUPPORT_AUDIO_GUIDE.titleKo}</span>
            </button>
          </div>
          {guideAudioOpen ? (
            <div className="rounded-xl border border-line bg-card p-2.5">
              <audio controls preload="none" src={SUPPORT_AUDIO_GUIDE.src} aria-label={en ? SUPPORT_AUDIO_GUIDE.titleEn : SUPPORT_AUDIO_GUIDE.titleKo} className="w-full">
                <track kind="captions" src={SUPPORT_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={en ? "Korean captions" : "한국어 자막"} default />
              </audio>
            </div>
          ) : null}
        </AtelierPageVisualHero>
      </div>

      <section
        id="creator-support-projects"
        className="mt-6"
        aria-labelledby="creator-support-projects-title"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="creator-support-projects-title" className="text-xl font-bold text-fg">
            {t("creatorSupport.projects.title")}
          </h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("creatorSupport.projects.title")}>
            {filters.map(([value, label]) => (
              <button
                key={value || "all"}
                type="button"
                aria-pressed={filter === value}
                onClick={() => handleSelectCategory(value as CreatorSupportCategory | "")}
                className={`min-h-11 cursor-pointer rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                  filter === value
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-3"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <details className="legal-fold mt-3" open={searchQuery.trim() ? true : undefined}>
          <summary className="min-h-11">{en ? "Search" : "검색"}</summary>
          <div className="legal-doc-fold__body">
            <label className="legal-scene__search">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                data-testid="creator-support-search"
                value={searchQuery}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder={en ? "Title or creator" : "제목·창작자"}
                aria-label={en ? "Filter support projects" : "지원 프로젝트 검색"}
              />
            </label>
          </div>
        </details>

        {loading ? (
          <div className="mt-8">
            <CreatorSupportProjectSkeleton />
          </div>
        ) : loadError ? (
          <div className="mt-6">
            <MotionEmptyState
              kind="error"
              title={loadError}
              action={
                <button
                  type="button"
                  onClick={load}
                  className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2"
                >
                  {t("common.retry")}
                </button>
              }
            />
          </div>
        ) : visibleProjects.length === 0 ? (
          <div className="mt-6">
            <MotionEmptyState kind="empty" title={t("creatorSupport.projects.empty")} />
          </div>
        ) : (
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {visibleProjects.map((project) => {
              const Icon = CATEGORY_ICONS[project.category];
              return (
                <article key={project.id} className="rounded-3xl border border-line bg-card p-6">
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid size-11 place-items-center rounded-xl border border-line bg-panel text-accent">
                      <Icon size={21} aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs font-bold text-fg-3">
                      {t(`creatorSupport.filters.${project.category}`)}
                    </span>
                  </div>
                  <h3 className="mt-4 text-xl font-bold text-fg">{project.title}</h3>
                  <p className="mt-1 text-sm font-semibold text-accent">{project.creatorName}</p>
                  <details className="legal-fold mt-3">
                    <summary className="min-h-11">{t("creatorSupport.project.detailsSummary")}</summary>
                    <div className="legal-doc-fold__body space-y-3">
                      <p className="line-clamp-4 text-sm leading-7 text-fg-2">
                        {project.story}
                      </p>
                      <p className="rounded-xl border border-line bg-card/70 px-3 py-2 text-xs leading-5 text-fg-3">
                        {t(
                          project.monetarySupportEnabled
                            ? "creatorSupport.project.moneyReady"
                            : "creatorSupport.project.moneyPending",
                        )}
                      </p>
                    </div>
                  </details>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {project.supportNeeds.map((need) => (
                      <span key={need} className="rounded-full bg-panel px-3 py-1 text-xs text-fg-2">
                        {t(NEED_KEY(need))}
                      </span>
                    ))}
                  </div>
                  {project.estimatedBudgetWon > 0 ? (
                    <p className="mt-4 text-sm text-fg-3 tabular-nums">
                      {t("creatorSupport.project.budget")} ·{" "}
                      <strong className="text-fg">{formatWon(project.estimatedBudgetWon)}</strong>
                    </p>
                  ) : null}
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(project);
                        setOfferStatus(null);
                      }}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent"
                    >
                      <HandHeart size={15} aria-hidden="true" />
                      {t("creatorSupport.project.offer")}
                    </button>
                    {project.portfolioUrl ? (
                      <a
                        href={project.portfolioUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2"
                      >
                        {t("creatorSupport.project.portfolio")}
                      </a>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {selected ? (
        <section className="mt-6 rounded-3xl border border-accent/30 bg-card p-6 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="mt-1 text-xl font-bold text-fg">{t("creatorSupport.offer.title")}</h2>
              <p className="mt-2 text-sm text-fg-2">{selected.title} · {selected.creatorName}</p>
              <details className="legal-fold mt-2">
                <summary className="min-h-11">{t("creatorSupport.offer.guideSummary")}</summary>
                <p className="legal-doc-fold__body text-xs leading-5 text-fg-3">{t("creatorSupport.offer.description")}</p>
              </details>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="min-h-11 rounded-xl border border-line px-3 py-2 text-sm text-fg-2"
            >
              {t("creatorSupport.offer.close")}
            </button>
          </div>
          <form onSubmit={submitOffer} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-fg">
              {t("creatorSupport.offer.type")}
              <select
                value={offer.type}
                onChange={(event) =>
                  setOffer((current) => ({
                    ...current,
                    type: event.target.value as CreatorSupportOfferType,
                  }))
                }
                className="mt-2 min-h-11 w-full rounded-xl border border-line bg-panel px-3"
              >
                {CREATOR_SUPPORT_OFFER_TYPES.map((type) => (
                  <option key={type} value={type}>{t(NEED_KEY(type as CreatorSupportNeed))}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold text-fg">
              {t("creatorSupport.offer.email")}
              <input
                type="email"
                value={offer.contactEmail}
                onChange={(event) =>
                  setOffer((current) => ({ ...current, contactEmail: event.target.value }))
                }
                className="mt-2 min-h-11 w-full rounded-xl border border-line bg-panel px-3"
              />
            </label>
            <label className="sm:col-span-2 text-sm font-semibold text-fg">
              {t("creatorSupport.offer.message")}
              <textarea
                rows={4}
                maxLength={2000}
                value={offer.message}
                onChange={(event) =>
                  setOffer((current) => ({ ...current, message: event.target.value }))
                }
                className="mt-2 w-full rounded-xl border border-line bg-panel px-3 py-2"
              />
            </label>
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={offer.website}
              onChange={(event) =>
                setOffer((current) => ({ ...current, website: event.target.value }))
              }
              className="hidden"
            />
            <label className="sm:col-span-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-panel/60 p-3 text-sm text-fg-2 [word-break:keep-all]">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-accent"
                checked={offer.consentAccepted}
                onChange={(event) =>
                  setOffer((current) => ({ ...current, consentAccepted: event.target.checked }))
                }
              />
              <span>{t("creatorSupport.offer.consent")}</span>
            </label>
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={offerBusy}
                className="min-h-11 rounded-xl bg-accent px-5 text-sm font-bold text-on-accent disabled:opacity-60"
              >
                {t("creatorSupport.offer.submit")}
              </button>
              {offerStatus ? (
                <p
                  role={offerStatus.kind === "error" ? "alert" : "status"}
                  className="text-sm text-fg-2"
                >
                  {offerStatus.message}
                </p>
              ) : null}
            </div>
          </form>
        </section>
      ) : null}

      {sessionStatus === "authenticated" ? (
        <section
          className="mt-8 rounded-2xl border border-line bg-card p-6 sm:p-8"
          aria-labelledby="creator-support-my-title"
        >
          <h2 id="creator-support-my-title" className="text-2xl font-bold text-fg">
            {t("creatorSupport.mine.title")}
          </h2>
          <details className="legal-fold mt-2">
            <summary className="min-h-11">{t("creatorSupport.mine.guideSummary")}</summary>
            <p className="legal-doc-fold__body text-sm leading-7 text-fg-2">
              {t("creatorSupport.mine.description")}
            </p>
          </details>
          {privateLoading ? (
            <p className="mt-5 text-sm text-fg-3">{t("creatorSupport.mine.loading")}</p>
          ) : privateError ? (
            <div className="mt-5">
              <MotionEmptyState
                kind="error"
                title={privateError}
                action={
                  <button
                    type="button"
                    onClick={loadPrivate}
                    className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2"
                  >
                    {t("common.retry")}
                  </button>
                }
              />
            </div>
          ) : (
            <div className="mt-5 grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
              <article className="rounded-2xl border border-line bg-panel/55 p-5">
                <p className="text-xs font-bold text-fg-3">
                  {t("creatorSupport.mine.application")}
                </p>
                {myApplication ? (
                  <>
                    <h3 className="mt-2 font-bold text-fg">{myApplication.title}</h3>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full border border-line bg-card px-2.5 py-1 text-fg-2">
                        {myApplication.status}
                      </span>
                      <span className="rounded-full border border-line bg-card px-2.5 py-1 text-fg-2">
                        {myApplication.payoutStatus}
                      </span>
                    </div>
                    {myApplication.reviewNote ? (
                      <p className="mt-3 rounded-xl border border-line bg-card p-3 text-sm leading-6 text-fg-2">
                        {myApplication.reviewNote}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="mt-3 text-sm text-fg-3">
                    {t("creatorSupport.mine.noApplication")}
                  </p>
                )}
              </article>
              <article className="rounded-2xl border border-line bg-panel/55 p-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-bold text-fg-3">
                    {t("creatorSupport.mine.offers")}
                  </p>
                  <span className="text-xs tabular-nums text-fg-3">{receivedOffers.length}</span>
                </div>
                {receivedOffers.length ? (
                  <div className="mt-3 space-y-3">
                    {receivedOffers.map((received) => (
                      <div key={received.id} className="rounded-xl border border-line bg-card p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-bold text-fg">{received.type}</p>
                          <span className="text-xs font-semibold text-fg-3">
                            {received.status}
                          </span>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-fg-2">
                          {received.message}
                        </p>
                        <p className="mt-3 text-sm font-semibold text-accent">
                          {received.contactEmail}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-fg-3">{t("creatorSupport.mine.noOffers")}</p>
                )}
              </article>
            </div>
          )}
        </section>
      ) : (
        <section className="mt-8">
          <details className="legal-fold">
            <summary className="min-h-11">{t("creatorSupport.mine.title")}</summary>
            <p className="legal-doc-fold__body text-sm leading-6 text-fg-2">{t("creatorSupport.mine.signIn")}</p>
          </details>
        </section>
      )}

      <CreatorSupportApplicationSection
        sessionStatus={sessionStatus}
        application={application}
        setApplication={setApplication}
        toggleNeed={toggleNeed}
        submitApplication={submitApplication}
        applicationBusy={applicationBusy}
        applicationStatus={applicationStatus}
      />
    </Container>
  );
}
