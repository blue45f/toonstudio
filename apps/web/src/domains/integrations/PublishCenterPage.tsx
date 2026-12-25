import { ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, ChevronDown, Circle, Download, FileCheck2, Headphones, ListChecks, Rss } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { getApiErrorMessage } from "@/platform/api";
import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";
import {
  ATELIER_CLARITY_PAGE_HEROES_24,
  NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { Container } from "@/shared/components/container";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PublishSurfaceGuide } from "@/shared/components/publish-surface-guide";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { EpisodeStageStepper } from "@/shared/components/episode-stage-stepper";
import { representativeEpisodeStage, type RepresentativeEpisodeStage } from "@/domains/creator/public/episode-stage";
import { getProductionProject } from "@/domains/creator/public/production-projects";

import { IntegrationSceneHead } from "./IntegrationSceneHead";
import { IntegrationError, IntegrationLoading } from "./IntegrationUi";
import { INTEGRATION_PROVIDER_STATUS_LABELS } from "./integration-platform-copy";
import { integrationPlatformClient } from "./integration-platform-client";
import type { IntegrationProviderStatus, PublishPackageResponse } from "./integration-platform-types";
import { PublishSurfaceCrossBridge } from "./PublishSurfaceCrossBridge";
import { SerialCenterOverview } from "./SerialCenterOverview";
import { integrationsStatusText } from "./integrations-status-i18n";
import { useIntegrationCatalog } from "./use-integration-catalog";
import { PublishPreparedFiles } from "./PublishPreparedFiles";
import { PublishReadinessVisualHud } from "./PublishReadinessVisualHud";
import { downloadPreparedPublication, downloadPreparedRss, type PublishFeedResult } from "./publish-prepared-file-downloads";

import "./publish-center.css";

type PreparationStep = "project" | "details" | "files";
const STEPS: readonly PreparationStep[] = ["project", "details", "files"];
const PUBLISH_AUDIO_GUIDE = NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4[2];
const HERO_MEDIA_BTN_CLASS = "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const fieldClass = "mt-2 min-h-12 w-full scroll-mb-40 scroll-mt-24 rounded-xl border border-line bg-canvas px-3 py-2.5 text-base text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";
const quietButton = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-fg [word-break:keep-all] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent";
const primaryButton = "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 text-base font-bold text-on-accent [word-break:keep-all] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-cool sm:flex-none";

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function PublishCenterPage() {
  const [searchParams] = useSearchParams();
  const userId = useApp((state) => state.userId);
  return <PublishCenterSession key={JSON.stringify([userId, searchParams.get("projectId")?.trim() ?? ""])} />;
}

function PublishCenterSession() {
  const ko = useI18n((state) => state.lang).startsWith("ko");
  const userId = useApp((state) => state.userId);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { catalog, error, loading, refresh } = useIntegrationCatalog();
  const publishingProviders = useMemo(() => catalog?.providers.filter((provider) => provider.category === "publishing") ?? [], [catalog]);
  const initialProjectId = searchParams.get("projectId")?.trim() ?? "";
  const projectId = initialProjectId;
  const [projectTitle, setProjectTitle] = useState("");
  const [verifiedProjectId, setVerifiedProjectId] = useState<string | null>(null);
  const [projectChecking, setProjectChecking] = useState(false);
  const [projectError, setProjectError] = useState(false);
  const [projectReload, setProjectReload] = useState(0);
  const [stage, setStage] = useState<RepresentativeEpisodeStage | null>(null);
  const [title, setTitle] = useState(() => searchParams.get("title")?.trim() ?? "");
  const [description, setDescription] = useState("");
  const [canonicalUrl, setCanonicalUrl] = useState(() => searchParams.get("canonicalUrl")?.trim() ?? "");
  const [scheduledAt, setScheduledAt] = useState("");
  const [tags, setTags] = useState("");
  const [channels, setChannels] = useState<readonly string[]>(["external-webtoon-platforms", "rss-json-feed"]);
  const [result, setResult] = useState<PublishPackageResponse | null>(null);
  const [feedResult, setFeedResult] = useState<PublishFeedResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [validationField, setValidationField] = useState<string | null>(null);
  const [optionalOpen, setOptionalOpen] = useState(false);
  const [guideAudioOpen, setGuideAudioOpen] = useState(false);
  const [projectChoicesOpen, setProjectChoicesOpen] = useState(!initialProjectId || !userId);
  const [focusNonce, setFocusNonce] = useState(0);
  const pendingFocus = useRef<{ readonly id: string; readonly search: string } | null>(null);
  const alive = useRef(true);
  const currentLocationKey = useRef(location.key);
  currentLocationKey.current = location.key;
  const projectVerified = Boolean(userId && projectId && verifiedProjectId === projectId);
  const hasFiles = Boolean(result || feedResult);
  const requestedStep = searchParams.get("step");
  const step: PreparationStep = requestedStep === "project" ? "project" : requestedStep === "files" && hasFiles ? "files" : requestedStep === "details" || projectId ? "details" : "project";
  const stepIndex = STEPS.indexOf(step);
  const stepNames = ko ? ["작품", "게시 정보", "준비 파일"] : ["Work", "Details", "File"];

  const readinessItems = useMemo(() => [
    {
      id: "project",
      done: projectVerified,
      step: "project" as PreparationStep,
      targetId: "publish-project-choice",
      label: ko ? "제작 프로젝트 확인" : "Production project verified",
    },
    {
      id: "title",
      done: Boolean(title.trim()),
      step: "details" as PreparationStep,
      targetId: "publish-title",
      label: ko ? "작품 제목 입력" : "Work title entered",
    },
    {
      id: "url",
      done: isValidHttpUrl(canonicalUrl),
      step: "details" as PreparationStep,
      targetId: "publish-canonical-url",
      label: ko ? "대표 주소(http/https) 확인" : "Valid main URL (http/https)",
    },
    {
      id: "channels",
      done: channels.length > 0,
      step: "details" as PreparationStep,
      targetId: "publish-channel-list",
      label: ko ? "포함할 채널 1개 이상 선택" : "At least 1 channel selected",
    },
  ], [canonicalUrl, channels.length, ko, projectVerified, title]);
  const completedReadinessCount = readinessItems.filter((item) => item.done).length;
  const firstIncompleteItem = readinessItems.find((item) => !item.done) ?? null;

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    setStage(null); setVerifiedProjectId(null); setProjectError(false);
    if (!userId || !projectId) { setProjectChecking(false); return; }
    let active = true;
    setProjectChecking(true);
    void getProductionProject(projectId).then((record) => {
      if (!active) return;
      if (record.aggregate.projectId !== projectId) { setProjectError(true); return; }
      setStage(representativeEpisodeStage(record.aggregate));
      setVerifiedProjectId(projectId); setProjectTitle(record.aggregate.title);
      setTitle((current) => current.trim() ? current : record.aggregate.title);
    }).catch(() => { if (active) setProjectError(true); })
      .finally(() => { if (active) setProjectChecking(false); });
    return () => { active = false; };
  }, [userId, projectId, projectReload]);

  useEffect(() => {
    if (!focusNonce && !searchParams.has("step")) return;
    if (pendingFocus.current && pendingFocus.current.search !== location.search) return;
    const target = document.getElementById(pendingFocus.current?.id ?? `publish-step-heading-${step}`);
    if (!target || target.closest("[hidden]")) return;
    pendingFocus.current = null;
    target.focus(); target.scrollIntoView?.({ block: "nearest", behavior: "auto" });
  }, [step, location.key, location.search, focusNonce, searchParams]);

  const setPreparationSearch = (params: URLSearchParams, replace = false) => {
    navigate({ pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash }, { replace, state: location.state });
  };
  const goToStep = (next: PreparationStep, targetId?: string) => {
    const nextParams = new URLSearchParams(searchParams); nextParams.set("step", next);
    pendingFocus.current = { id: targetId ?? `publish-step-heading-${next}`, search: `?${nextParams.toString()}` };
    setFocusNonce((current) => current + 1);
    if (nextParams.toString() !== searchParams.toString()) setPreparationSearch(nextParams);
  };
  const clearPreparedFiles = () => { setResult(null); setFeedResult(null); setValidationField(null); };
  const toggleChannel = (id: string) => {
    if (busy) return;
    clearPreparedFiles(); setChannels((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };
  const validateDetails = (needsChannel: boolean) => {
    let field: string | null = null;
    if (!projectVerified) field = "publish-project-choice";
    else if (!title.trim()) field = "publish-title";
    else if (!canonicalUrl.trim() || !document.getElementById("publish-canonical-url")?.matches(":valid")) field = "publish-canonical-url";
    else if (needsChannel && channels.length === 0) field = "publish-channel-list";
    else if (scheduledAt && !Number.isFinite(new Date(scheduledAt).getTime())) field = "publish-planned-at";
    setValidationField(field);
    if (!field) return true;
    if (field === "publish-planned-at") setOptionalOpen(true);
    goToStep(field === "publish-project-choice" ? "project" : "details", field);
    return false;
  };

  const buildPackage = async () => {
    if (busy || !validateDetails(true)) return;
    const requestedLocationKey = location.key;
    setBusy(true); setMessage(null); setResult(null);
    try {
      const response = await integrationPlatformClient.buildPublishPackage({
        projectId: projectId.trim(), title: title.trim(), description, canonicalUrl: canonicalUrl.trim(),
        ...(scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}),
        channels, tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      });
      if (!alive.current) return;
      setResult(response);
      if (currentLocationKey.current === requestedLocationKey) goToStep("files");
    } catch (reason) {
      const failure = await getApiErrorMessage(reason, integrationsStatusText("integrations.status.publish.packageFailed", "게시 정보 파일을 만들지 못했어요."));
      if (alive.current) {
        setMessage(failure);
        if (currentLocationKey.current === requestedLocationKey) { pendingFocus.current = { id: "publish-preparation-error", search: location.search }; setFocusNonce((current) => current + 1); }
      }
    } finally { if (alive.current) setBusy(false); }
  };
  const buildFeeds = async () => {
    if (busy || !validateDetails(false)) return;
    const requestedLocationKey = location.key;
    setBusy(true); setFeedResult(null); setMessage(null);
    try {
      const publishedAt = scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString();
      const response = await integrationPlatformClient.buildFeedPreview({
        title: `${title || "ToonStudio"} feed`, homePageUrl: canonicalUrl,
        feedUrl: `${canonicalUrl.replace(/\/$/u, "")}/feed.xml`, description,
        items: [{ id: `${projectId}:${publishedAt}`, url: canonicalUrl, title: title || "Untitled release", summary: description, datePublished: publishedAt }],
      });
      if (!alive.current) return;
      setFeedResult(response);
      if (currentLocationKey.current === requestedLocationKey) goToStep("files");
    } catch (reason) {
      const failure = await getApiErrorMessage(reason, integrationsStatusText("integrations.status.publish.feedPreviewFailed", "피드 미리보기를 만들지 못했어요."));
      if (alive.current) {
        setMessage(failure);
        if (currentLocationKey.current === requestedLocationKey) { pendingFocus.current = { id: "publish-preparation-error", search: location.search }; setFocusNonce((current) => current + 1); }
      }
    } finally { if (alive.current) setBusy(false); }
  };
  const stageCurrent = stage?.states.find((state) => state.status === "current") ?? null;
  const fieldError = validationField ? (ko ? "필수 정보를 확인해 주세요. 입력한 내용은 유지돼요." : "Check the required information. Your input is retained.") : null;

  return <Container size="standard" className="publish-center py-6 sm:py-8 [word-break:keep-all]" style={{ maxWidth: "74rem" }}>
    <IntegrationSceneHead scene="paste" size="strip" title={ko ? "게시 준비" : "Publication prep"} />

    <div data-route-ready="publish-center">
      <AtelierPageVisualHero
        imageSrc={ATELIER_CLARITY_PAGE_HEROES_24["multi-channel-publish"].src}
        imageAlt={ko ? "햇빛이 비치는 창가 작업대에 리본으로 묶은 원고와 봉인 도장이 놓인 출고 준비 일러스트" : "Illustration of ribbon-tied manuscript bundles, wax seals, and comic pages on a sunlit window desk"}
        eyebrow={ko ? "게시 준비" : "Publish prep"}
        title={ko ? "연재처 전달용 JSON 준비" : "JSON handoff for release channels"}
        subtitle={ko ? "제목·주소·채널 정보를 JSON 파일로 정리해요." : "Pack your title, URL, and channels into JSON."}
        chips={[
          { label: ko ? "단계" : "Step", value: `${stepIndex + 1} / 3` },
          { label: ko ? "준비 완료" : "Ready", value: `${completedReadinessCount} / 4` },
          { label: ko ? "채널" : "Channels", value: `${channels.length}` },
        ]}
        disclosureLabel={ko ? "준비 절차 안내" : "Preparation notes"}
      >
        <p className="m-0">
          {ko ? "실제 게시·업로드·예약은 선택한 연재처에서 직접 진행해요." : "Actual upload, publishing, and scheduling happen in each destination channel."}
        </p>
        <p className="m-0">
          {ko ? "이전 단계로 돌아가도 입력한 내용과 채널 선택은 유지돼요." : "Your details and channel selections stay when returning to a previous step."}
        </p>
        <p className="m-0">
          {ko ? "작품을 먼저 고르면 게시 정보 입력과 파일 준비를 이어갈 수 있어요." : "Choose a production project first to enter details and prepare files."}
        </p>
        <div className="grid gap-2 pt-1">
          <button
            type="button"
            aria-pressed={guideAudioOpen}
            onClick={() => setGuideAudioOpen((open) => !open)}
            className={`${HERO_MEDIA_BTN_CLASS} ${guideAudioOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
          >
            <Headphones size={14} aria-hidden="true" />
            <span>{ko ? PUBLISH_AUDIO_GUIDE.titleKo : PUBLISH_AUDIO_GUIDE.titleEn}</span>
          </button>
          {guideAudioOpen ? (
            <audio
              controls
              preload="none"
              src={PUBLISH_AUDIO_GUIDE.src}
              aria-label={ko ? PUBLISH_AUDIO_GUIDE.titleKo : PUBLISH_AUDIO_GUIDE.titleEn}
              className="w-full"
            >
              <track
                kind="captions"
                src={PUBLISH_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={ko ? "한국어 자막" : "Korean captions"}
                default
              />
            </audio>
          ) : null}
        </div>
      </AtelierPageVisualHero>
    </div>

    <nav aria-label={ko ? "게시 정보 준비 단계" : "Publication preparation steps"} className="publish-center__steps mb-5 mt-5">
      {STEPS.map((item, index) => {
        const stepDisabledReason = busy
          ? (ko ? "작업을 처리하는 중이에요." : "Processing your request.")
          : item === "files" && !hasFiles
            ? (ko ? "정보와 채널 확인 단계에서 파일을 먼저 준비하면 열 수 있어요." : "Prepare files in the details step first to open this step.")
            : undefined;
        return <button key={item} type="button" disabled={Boolean(stepDisabledReason)} title={stepDisabledReason} data-unavailable-reason={stepDisabledReason} aria-label={`${index + 1}. ${stepNames[index]}`} aria-current={step === item ? "step" : undefined} onClick={() => goToStep(item)} className="publish-center__step min-h-11 [word-break:keep-all] text-fg-2 focus-visible:outline-2 focus-visible:outline-cool disabled:cursor-not-allowed">
          <span className="publish-center__step-number tabular-nums" aria-hidden>{index + 1}</span>{" "}<span className="min-w-0 truncate">{stepNames[index]}</span>
        </button>;
      })}
    </nav>
    {projectChecking ? <p className="mb-4 text-sm text-fg-2" role="status">{ko ? "선택한 제작 프로젝트를 확인하고 있어요." : "Checking the selected production project."}</p> : null}
    {projectError ? <div role="alert" className="mb-4 rounded-xl border border-warn/30 bg-panel p-4 text-sm text-fg-2"><p>{ko ? "제작 프로젝트를 확인하지 못했어요. 입력은 유지돼요. 다시 확인하거나 작품 선택 단계에서 프로젝트를 고르세요." : "Could not verify this production project. Your input is retained. Retry or choose a project in the first step."}</p><button type="button" disabled={busy || projectChecking} onClick={() => setProjectReload((current) => current + 1)} className={`${quietButton} mt-3`}>{ko ? "프로젝트 다시 확인" : "Retry project check"}</button></div> : null}
    {message ? <p id="publish-preparation-error" tabIndex={-1} className="mb-4 rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger" role="alert">{message}</p> : null}
    {fieldError ? <p className="mb-4 text-sm text-danger" role="alert">{fieldError}</p> : null}
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.85fr)]">
      <div className="publish-center__body min-w-0 rounded-2xl border border-line bg-panel p-4 sm:p-5">
        <section hidden={step !== "project"} aria-labelledby="publish-step-heading-project">
          <h2 id="publish-step-heading-project" tabIndex={-1} className="sr-only">{ko ? "어떤 작품의 정보를 준비할까요?" : "Which work should the file describe?"}</h2>
          {projectVerified ? <div className="mt-4 flex items-center gap-3 rounded-xl border border-line bg-card p-4"><CheckCircle2 size={20} aria-hidden className="shrink-0 text-cool" /><div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2"><strong className="break-words font-bold text-fg">{projectTitle}</strong><span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-accent">{ko ? "확인됨" : "Verified"}</span></div></div> : null}
          <details
            id="publish-project-selection"
            open={projectChoicesOpen || !projectVerified}
            onToggle={(event) => {
              if (!projectVerified && event.currentTarget.open) return;
              setProjectChoicesOpen(event.currentTarget.open);
            }}
            className="mt-4 rounded-xl border border-line px-3"
          >
            <summary className="flex min-h-12 cursor-pointer items-center text-base font-semibold text-fg-2">{projectVerified ? (ko ? "다른 제작 프로젝트 선택" : "Choose another production project") : (ko ? "제작 프로젝트" : "Production project")}</summary>
            <div id="publish-project-choice" tabIndex={-1} className="rounded-xl pb-3 focus-visible:outline-2 focus-visible:outline-accent"><SerialCenterOverview ko={ko} selectionMode selectionDisabled={busy} onSelectProject={(project) => {
              if (busy) return;
              setProjectChoicesOpen(false);
              if (project.projectId === projectId) { goToStep("details"); return; }
              const projectParams = new URLSearchParams(searchParams);
              projectParams.set("projectId", project.projectId); projectParams.set("step", "project");
              projectParams.delete("title"); projectParams.delete("canonicalUrl");
              setPreparationSearch(projectParams, true);
              const detailsParams = new URLSearchParams(projectParams); detailsParams.set("step", "details");
              setPreparationSearch(detailsParams);
            }} /></div></details>
        </section>
        <section hidden={step !== "details"} aria-labelledby="publish-step-heading-details">
          <h2 id="publish-step-heading-details" tabIndex={-1} className="sr-only">{ko ? "정보와 채널 확인" : "Check details and channels"}</h2>
          {projectTitle ? (
            <span className="mt-2 inline-flex rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2">{projectTitle}</span>
          ) : (
            <details className="mt-2 rounded-xl border border-line bg-card/70 px-3">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2">{ko ? "프로젝트 미선택 안내" : "No project selected"}<ChevronDown size={14} aria-hidden /></summary>
              <p className="pb-3 text-xs leading-5 text-fg-2">{ko ? "작품 선택 단계에서 제작 프로젝트를 고르세요." : "Choose a production project in the first step."}</p>
            </details>
          )}
          <label htmlFor="publish-title" className="mt-5 block text-sm font-semibold text-fg">{ko ? "제목" : "Title"}</label>
          <input id="publish-title" required maxLength={200} disabled={busy} aria-invalid={validationField === "publish-title" || undefined} value={title} onChange={(event) => { setTitle(event.currentTarget.value); clearPreparedFiles(); }} className={fieldClass} />
          <label htmlFor="publish-canonical-url" className="mt-4 block text-sm font-semibold text-fg">{ko ? "작품 대표 주소" : "Work's main URL"}</label>
          <input id="publish-canonical-url" required type="url" maxLength={2048} aria-describedby="publish-canonical-help" aria-invalid={validationField === "publish-canonical-url" || undefined} disabled={busy} value={canonicalUrl} onChange={(event) => { setCanonicalUrl(event.currentTarget.value); clearPreparedFiles(); }} className={fieldClass} />
          <details className="mt-2 rounded-xl border border-line bg-card/70 px-3">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2">{ko ? "대표 주소 안내" : "Main URL help"}<ChevronDown size={14} aria-hidden /></summary>
            <p id="publish-canonical-help" className="pb-3 text-xs leading-5 text-fg-2">{ko ? "독자가 실제로 작품을 볼 수 있는 주소를 입력하세요." : "Enter the actual address where readers can view this work."}</p>
          </details>
          {loading ? <div className="mt-5"><IntegrationLoading /></div> : null}
          {error ? <div className="mt-5"><IntegrationError message={error} onRetry={refresh} /></div> : null}
          <fieldset id="publish-channel-list" tabIndex={-1} aria-describedby="publish-channel-help" aria-invalid={validationField === "publish-channel-list" || undefined} className="mt-5 space-y-2 rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
            <legend className="mb-2 text-sm font-bold text-fg">{ko ? "파일에 넣을 채널" : "Channels to include"}</legend>
            <p id="publish-channel-help" className="pb-1 text-sm leading-6 text-fg-2">{ko ? "선택한 채널 정보를 JSON 파일에 담아요. 업로드·예약은 해당 채널에서 진행해 주세요." : "Selected channel information goes into a JSON file. Upload and schedule in the destination channel."}</p>
            {publishingProviders.map((provider) => <ChannelCard key={provider.id} provider={provider} selected={channels.includes(provider.id)} ko={ko} onToggle={() => toggleChannel(provider.id)} disabled={busy} />)}
            {!loading && !error && publishingProviders.length === 0 ? <div className="rounded-xl border border-line p-3"><p role="status" className="text-sm leading-6 text-fg-2">{ko ? "현재 선택할 수 있는 게시 채널이 없어요." : "No publication channels are available to choose."}</p><button type="button" disabled={busy} onClick={() => void refresh()} className={`${quietButton} mt-2`}>{ko ? "채널 다시 불러오기" : "Reload channels"}</button></div> : null}
          </fieldset>
          {publishingProviders.length > 0 ? <details className="mt-2 border-b border-line" aria-label={ko ? "채널별 지원 범위" : "Channel capabilities"}>
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-fg-2">{ko ? "채널별 지원 범위" : "Channel capabilities"}<ChevronDown size={15} aria-hidden /></summary>
            <dl className="space-y-3 pb-3 text-sm leading-6 text-fg-2">{publishingProviders.map((provider) => <div key={provider.id}><dt className="font-semibold text-fg">{provider.name} · {ko ? "지원 안내" : "capabilities"}</dt><dd>{provider.summary}</dd><dd>{provider.statusReason}</dd></div>)}</dl>
          </details> : null}
          <details open={optionalOpen} onToggle={(event) => setOptionalOpen(event.currentTarget.open)} className="mt-4 rounded-xl border border-line px-3">
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-fg-2">{ko ? "선택 입력 · 일정·태그·설명" : "Optional · planned time, tags and description"}<ChevronDown size={15} aria-hidden /></summary>
            <div className="space-y-4 border-t border-line pb-4 pt-3">
              <div><label htmlFor="publish-planned-at" className="text-sm font-semibold text-fg">{ko ? "게시 희망 시각 · 계획 기록" : "Planned publication time · record only"}</label><input id="publish-planned-at" aria-describedby="publish-planned-help" type="datetime-local" disabled={busy} value={scheduledAt} onChange={(event) => { setScheduledAt(event.currentTarget.value); clearPreparedFiles(); }} className={fieldClass} /><p id="publish-planned-help" className="mt-2 text-xs leading-5 text-fg-2">{ko ? "JSON과 피드 미리보기에 날짜를 기록해요. 외부 플랫폼의 예약을 등록하지 않아요." : "Records a date in the JSON and feed preview. It does not book a release in an external platform."}</p></div>
              <div><label htmlFor="publish-tags" className="text-sm font-semibold text-fg">{ko ? "태그(쉼표 구분)" : "Tags (comma separated)"}</label><input id="publish-tags" disabled={busy} value={tags} onChange={(event) => { setTags(event.currentTarget.value); clearPreparedFiles(); }} className={fieldClass} /></div>
              <div><label htmlFor="publish-description" className="text-sm font-semibold text-fg">{ko ? "설명" : "Description"}</label><textarea id="publish-description" disabled={busy} value={description} maxLength={5000} onChange={(event) => { setDescription(event.currentTarget.value); clearPreparedFiles(); }} rows={3} className={fieldClass} /></div>
            </div>
          </details>
        </section>
        <section hidden={step !== "files"} aria-labelledby="publish-step-heading-files">
          <h2 id="publish-step-heading-files" tabIndex={-1} className="sr-only">{ko ? "파일 결과를 확인하세요" : "Check the prepared files"}</h2>
          <PublishPreparedFiles ko={ko} result={result} feedResult={feedResult} />
        </section>
      </div>
      <aside className="min-w-0 space-y-4" aria-label={ko ? "준비 중인 내용" : "Preparation summary"}>
        <SiteDisclosure
          title={ko ? "준비" : "Ready"}
          icon={ListChecks}
          badge={<span data-testid="publish-readiness-progress" className="tabular-nums">{completedReadinessCount} / 4</span>}
        >
        <div data-testid="publish-readiness-checklist">
          <PublishReadinessVisualHud
            gates={[
              { id: "project", shortKo: "작품", shortEn: "Work", done: projectVerified },
              { id: "title", shortKo: "제목", shortEn: "Title", done: Boolean(title.trim()) },
              { id: "url", shortKo: "주소", shortEn: "URL", done: isValidHttpUrl(canonicalUrl) },
              { id: "channels", shortKo: "채널", shortEn: "Channels", done: channels.length > 0 },
            ]}
          />
          <PageExtra>
            <dl className="m-0 grid gap-2.5 text-sm">
              <div><dt className="text-fg-2">{ko ? "제작 프로젝트" : "Production project"}</dt><dd className="mt-0.5 break-words font-bold text-fg">{projectTitle || (ko ? "작품 선택 필요" : "Choose a work")}</dd></div>
              <div><dt className="text-fg-2">{ko ? "파일 형식" : "File format"}</dt><dd className="mt-0.5 text-fg">JSON · {ko ? "게시 정보" : "publication information"}</dd></div>
            </dl>
          </PageExtra>
          <ul className="mt-3 space-y-2 text-xs sm:text-sm" aria-label={ko ? "필수 준비 체크리스트" : "Required readiness checklist"}>
            {readinessItems.map((item) => (
              <li key={item.id} data-testid={`publish-readiness-item-${item.id}`} data-ready={item.done ? "true" : "false"} className="flex items-center gap-2 break-keep text-fg-2">
                {item.done ? <CheckCircle2 size={16} aria-hidden className="shrink-0 text-cool" /> : <Circle size={16} aria-hidden className="shrink-0 text-fg-3" />}
                <span className={item.done ? "font-semibold text-fg" : "text-fg-2"}>{item.label}</span>
              </li>
            ))}
          </ul>
          {firstIncompleteItem ? (
            <button
              type="button"
              data-testid="publish-jump-incomplete"
              disabled={busy}
              onClick={() => goToStep(firstIncompleteItem.step, firstIncompleteItem.targetId)}
              className={`${quietButton} mt-3 w-full break-keep`}
            >
              {ko ? `미완료 항목 입력: ${firstIncompleteItem.label}` : `Complete next: ${firstIncompleteItem.label}`}
              <ArrowRight size={15} aria-hidden />
            </button>
          ) : null}
        </div>
        </SiteDisclosure>
        {step !== "project" ? <details className="rounded-xl border border-line bg-panel px-4"><summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-fg-2">{ko ? "다른 전달 형식 · 피드 파일" : "Other handoff formats · feed files"}<ChevronDown size={15} aria-hidden /></summary><div className="space-y-3 border-t border-line pb-4 pt-3"><p className="text-sm leading-6 text-fg-2">{ko ? "RSS · JSON Feed · ActivityPub 파일 내용을 준비해요. 구독 주소의 게시·호스팅은 별도로 진행하세요." : "Prepare RSS, JSON Feed and ActivityPub file contents. Publish and host the subscription address separately."}</p><button type="button" disabled={busy || !projectVerified} onClick={() => void buildFeeds()} className={quietButton}><Rss size={15} aria-hidden />{ko ? "피드 파일 미리보기" : "Preview feed files"}</button></div></details> : null}
        <Link to={projectVerified ? `/production/projects/${encodeURIComponent(projectId)}/overview` : "/production/projects"} className="inline-flex min-h-12 items-center gap-2 text-sm font-semibold text-accent hover:underline"><ArrowLeft size={15} aria-hidden />{projectVerified ? (ko ? "선택한 프로젝트로 돌아가기" : "Return to this project") : (ko ? "제작 프로젝트 목록으로" : "Production projects")}</Link>
        {projectVerified && stage && stageCurrent ? <details className="rounded-xl border border-line bg-panel px-4"><summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-fg-2">{ko ? "선택한 작품의 제작 단계" : "Production stage for this work"}</summary><div className="pb-4"><EpisodeStageStepper states={stage.states} variant="compact" /></div></details> : null}
        <nav aria-label={ko ? "다른 작업" : "Related tasks"} className="border-t border-line pt-2">
          {projectVerified ? (
            <Link to={`/production/projects/${encodeURIComponent(projectId)}/schedule`}
              className="flex min-h-12 items-center gap-2 text-sm font-semibold text-fg-2 hover:text-fg">
              <CalendarDays size={16} aria-hidden />
              {ko ? "이 작품 일정 보기" : "View this work’s schedule"}
              <ArrowRight size={16} className="ml-auto" aria-hidden />
            </Link>
          ) : null}
          <Link to="/studio/publish" className="flex min-h-12 items-center justify-between gap-3 text-sm text-fg-2">{ko ? "검수·내보내기" : "Review & export"}<ArrowRight size={16} aria-hidden /></Link>
          <Link to="/settings/integrations" className="flex min-h-12 items-center justify-between gap-3 text-sm text-fg-2">{ko ? "연동 채널 확인" : "Check channel connections"}<ArrowRight size={16} aria-hidden /></Link>
        </nav>
      </aside>
    </div>
    {step !== "project" || projectVerified ? <div data-publish-preparation-actions="true" className="publish-center__actions sticky bottom-[var(--site-float-base,calc(5.75rem+env(safe-area-inset-bottom)))] z-20 mt-5 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-line bg-panel p-3 min-[1180px]:bottom-0 sm:p-4">
      <span className="mr-auto hidden rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-semibold tabular-nums text-fg-2 sm:inline-flex">{`${stepIndex + 1} / 3`}</span>
      {step !== "project" ? <button type="button" disabled={busy} title={busy ? (ko ? "작업을 처리하는 중이에요." : "Processing your request.") : undefined} data-unavailable-reason={busy ? (ko ? "작업을 처리하는 중이에요." : "Processing your request.") : undefined} onClick={() => goToStep(step === "files" ? "details" : "project")} className={quietButton}><ArrowLeft size={15} aria-hidden />{step === "files" ? (ko ? "입력 내용 수정" : "Edit details") : (ko ? "작품 선택" : "Choose work")}</button> : null}
      {step === "project" ? <button type="button" disabled={busy || !projectVerified} title={!projectVerified ? (ko ? "제작 프로젝트를 먼저 선택하면 다음 단계로 이동할 수 있어요." : "Choose a production project first.") : undefined} data-unavailable-reason={!projectVerified ? (ko ? "제작 프로젝트를 먼저 선택하면 다음 단계로 이동할 수 있어요." : "Choose a production project first.") : undefined} onClick={() => goToStep("details")} className={primaryButton}>{ko ? "정보와 채널 확인" : "Check details and channels"}<ArrowRight size={15} aria-hidden /></button> : step === "details" ? <button type="button" disabled={busy || !projectVerified || !catalog || publishingProviders.length === 0} title={busy ? (ko ? "파일을 준비하는 중이에요." : "Preparing file.") : !projectVerified ? (ko ? "제작 프로젝트를 먼저 선택하세요." : "Choose a production project first.") : !catalog || publishingProviders.length === 0 ? (ko ? "게시 채널 목록을 불러온 뒤 파일 준비가 가능해요." : "Wait for publication channels to load.") : undefined} data-unavailable-reason={busy ? (ko ? "파일을 준비하는 중이에요." : "Preparing file.") : !projectVerified ? (ko ? "제작 프로젝트를 먼저 선택하세요." : "Choose a production project first.") : !catalog || publishingProviders.length === 0 ? (ko ? "게시 채널 목록을 불러온 뒤 파일 준비가 가능해요." : "Wait for publication channels to load.") : undefined} onClick={() => void buildPackage()} className={primaryButton}><FileCheck2 size={16} aria-hidden />{busy ? (ko ? "준비 중" : "Preparing") : (ko ? "파일 준비하기" : "Prepare file")}</button> : result ? <button type="button" onClick={() => downloadPreparedPublication(result)} className={primaryButton}><Download size={15} aria-hidden />{ko ? "게시 정보 파일 받기" : "Download information file"}</button> : feedResult ? <button type="button" onClick={() => downloadPreparedRss(feedResult)} className={primaryButton}><Download size={15} aria-hidden />RSS</button> : null}
    </div> : null}
    {hasFiles && step !== "files" ? <button type="button" disabled={busy} onClick={() => goToStep("files")} className={`${quietButton} mt-3`}>{ko ? "준비된 파일 다시 보기" : "Return to prepared files"}<ArrowRight size={15} aria-hidden /></button> : null}
    <details className="mt-5 rounded-2xl border border-line bg-panel" aria-label={ko ? "원고 출력·게시 계획 안내" : "Manuscript export and publication planning guide"}>
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-fg">{ko ? "게시 정보 파일 안내" : "About the information file"}<ChevronDown size={15} aria-hidden /></summary>
      <div className="space-y-4 border-t border-line p-4 text-sm leading-6 text-fg-2"><p>{ko ? "파일 형식은 JSON이에요. 제목, 주소, 채널과 선택해서 입력한 내용을 담아요. 원고 이미지는 작업실에서 내보내세요." : "The file format is JSON. It contains the title, URL, channels and optional details. Export manuscript images from Studio."}</p><p>{ko ? "업로드·공개·예약과 유료 미리보기 기간은 각 플랫폼에서 설정·확인해 주세요." : "Set and confirm uploads, publication, scheduling and paid-preview windows in each platform."}</p><PublishSurfaceGuide surface="serial" /><PublishSurfaceCrossBridge ko={ko} /><SiteContextualSubNav /></div>
    </details>
  </Container>;
}

function ChannelCard({ provider, selected, ko, onToggle, disabled }: {
  readonly provider: IntegrationProviderStatus; readonly selected: boolean; readonly ko: boolean;
  readonly onToggle: () => void; readonly disabled: boolean;
}) {
  const inputId = `publish-channel-${provider.id}`;
  const status = ko ? { ...INTEGRATION_PROVIDER_STATUS_LABELS, manual: "직접 업로드" }[provider.status] : { ready: "Available", manual: "Manual upload", "configuration-required": "Setup required", "approval-required": "Approval required" }[provider.status];
  return <label htmlFor={inputId} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-canvas px-3 py-2.5 [word-break:keep-all] ${selected ? "border-accent/60" : "border-line"}`}>
    <input id={inputId} type="checkbox" aria-label={provider.name} checked={selected} disabled={disabled} onChange={onToggle} className="size-4 shrink-0 accent-accent" />
    <span className="min-w-0 flex-1 text-base font-semibold text-fg">{provider.name}</span><span className="shrink-0 text-xs text-fg-2">{status}</span>
  </label>;
}
