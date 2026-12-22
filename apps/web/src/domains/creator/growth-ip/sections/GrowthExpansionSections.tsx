// 판권 제안 CRM · IP 확장 스튜디오 · SNS 공유 · 사용 환경과 앱 설치 · 교육 과정 섹션.
import { BookOpen, Clapperboard, Copy, ExternalLink, GraduationCap, MonitorCheck, Plus, Scale, Share2 } from "lucide-react";
import { StudioCreativeHoursCard } from "../../workspace/StudioCreativeHoursCard";
import { createCreativeWorkTimeTracker } from "../../workspace/creative-work-time-tracker";
import { StudioFreshIdeasV2WorkbenchCard } from "../../editorial-remix/EditorialRemixWorkbenchCard";
import type { SerializedArcBiblePack } from "../../editorial-remix/pacing/season-arc-bible";
import type { FreshIdeasStorySeedPayload } from "../../editorial-remix/storyboard/story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../../editorial-remix/storyboard/cut-seed-packet";
import { buildGrowthIpEpisodeTelemetrySource } from "../../editorial-remix/pacing/host-episode-telemetry";
import {
  applyFreshIdeasSeedToGrowthIpState,
  applySerializedArcBibleToGrowthIpState,
  applyStoryboardPacketToGrowthIpState,
  type GrowthFreshIdeasUndoSnapshot,
} from "../growth-story-seed-bridge";
import { StudioIpMarketAndInteractiveGuideHub } from "../../ip-market-guide";
import { StudioIpExpansionPanel } from "../../storyworld/StudioIpExpansionPanel";
import { Suspense, useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { SharePageButton } from "@/shared/components/share-page-button";
import { copyText } from "@/shared/lib/copy-text";
import { getActiveI18nLocale } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import {
  creatorAgePolicy,
  WEBTOON_CURRICULUM_GUIDE,
  type CreatorGrowthIpState,
  type EducationProgram,
  type RightsInquiry,
} from "../creator-growth-ip-model";
import { describeEnvironmentCapabilities, detectEnvironmentSupport } from "../environment-capabilities";
import { CapabilityGrid, PwaStatusPanel } from "../EnvironmentStatus";
import {
  CURRICULUM_GUIDE_EN,
  EDUCATION_LEVEL_LABEL,
  EDUCATION_LEVELS,
  EDUCATION_MODE_LABEL,
  EDUCATION_MODES,
  RIGHTS_MEDIA,
  RIGHTS_MEDIUM_LABEL,
  RIGHTS_STATUS_LABEL,
  RIGHTS_STATUSES,
} from "../growth-ip-labels";
import {
  bi,
  biLabel,
  GROWTH_BUTTON,
  GROWTH_CARD,
  GROWTH_INPUT,
  GROWTH_ITEM,
  GROWTH_PRIMARY,
  policyReason,
  safeExternalUrl,
  safeUuid,
  splitTags,
  type GrowthSectionProps,
} from "../growth-ip-shared";
import { EmptyNote, GrowthField, GrowthSection, Pill } from "../GrowthIpUi";
import { requestPwaInstallMessage, usePwaInstallSnapshot } from "../pwa-status";

const ManualLearningOrder = lazyRetry(() => import("../../manual/ManualLearningOrder").then((module) => ({ default: module.ManualLearningOrder })), "ManualLearningOrder");

const GROWTH_IP_PATH = "/studio/growth-ip";

function formatRecordedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) return "—";
  return new Intl.DateTimeFormat(getActiveI18nLocale(), { dateStyle: "medium" }).format(date);
}

const EMPTY_RIGHTS = { medium: "animation" as RightsInquiry["medium"], company: "", contact: "", territory: "", scope: "" };

export function RightsInquirySection({ state, update, notify, notice }: GrowthSectionProps) {
  const [draft, setDraft] = useState(EMPTY_RIGHTS);
  const policy = creatorAgePolicy(state.ageBand, "rights-offers");

  const record = () => {
    if (!policy.allowed) {
      notify(policyReason(policy));
      return;
    }
    if (!draft.company.trim() || !draft.scope.trim()) {
      notify(bi("제안 회사와 제안 범위를 입력하세요.", "Enter the proposing company and scope."));
      return;
    }
    const inquiry: RightsInquiry = {
      id: safeUuid(),
      medium: draft.medium,
      company: draft.company.trim().slice(0, 160),
      contact: draft.contact.trim().slice(0, 240),
      territory: draft.territory.trim().slice(0, 160),
      scope: draft.scope.trim().slice(0, 3000),
      status: "received",
      createdAt: new Date().toISOString(),
    };
    update((current) => ({ ...current, rightsInquiries: [...current.rightsInquiries, inquiry].slice(-200) }));
    setDraft((current) => ({ ...current, company: "", contact: "", territory: "", scope: "" }));
    notify(bi("IP 제안 CRM에 기록했어요. 계약 체결은 이 화면에서 자동 실행되지 않아요.", "Recorded in the IP inquiry CRM. Contracts are not executed from this screen."));
  };

  const changeStatus = (inquiryId: string, value: string) => {
    const status = RIGHTS_STATUSES.find((item) => item === value);
    if (!status) return;
    update((current) => ({ ...current, rightsInquiries: current.rightsInquiries.map((row) => (row.id === inquiryId ? { ...row, status } : row)) }));
  };

  return (
    <GrowthSection
      id="rights"
      icon={Scale}
      eyebrow="RIGHTS · FILM · ANIMATION"
      title={bi("판권·영화화·애니화 제안 CRM", "Rights, film and animation inquiry CRM")}
      description={bi("작품별 제안 수신·검토·법률 검토 필요·거절·종료 상태를 기록해요. 제안 기록과 실제 계약 체결을 분리해, 클릭 한 번으로 권리가 이전되거나 동의된 것처럼 보이지 않게 해요.", "Track inbound proposals and review states while keeping inquiry records separate from actual contract execution or rights transfer.")}
      notice={notice}
    >
      <div className="grid gap-4 break-keep [overflow-wrap:break-word] xl:grid-cols-[0.8fr_1.2fr]">
        <div className={GROWTH_CARD}>
          <h3 className="font-semibold tracking-[-0.015em] text-fg">{bi("받은 제안 기록", "Record an inquiry")}</h3>
          <fieldset disabled={!policy.allowed} className="mt-3 grid gap-3">
            <legend className="sr-only">{bi("판권 제안 정보", "Rights inquiry details")}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <GrowthField label={bi("분야", "Medium")}>
                <select
                  className={GROWTH_INPUT}
                  value={draft.medium}
                  onChange={(e) => {
                    const medium = RIGHTS_MEDIA.find((item) => item === e.target.value);
                    if (medium) setDraft((c) => ({ ...c, medium }));
                  }}
                >
                  {RIGHTS_MEDIA.map((medium) => <option key={medium} value={medium}>{biLabel(RIGHTS_MEDIUM_LABEL[medium])}</option>)}
                </select>
              </GrowthField>
              <GrowthField label={bi("지역/권역", "Territory")}>
                <input className={GROWTH_INPUT} value={draft.territory} onChange={(e) => setDraft((c) => ({ ...c, territory: e.target.value }))} />
              </GrowthField>
              <GrowthField label={bi("제안 회사/스튜디오", "Company / studio")}>
                <input className={GROWTH_INPUT} value={draft.company} onChange={(e) => setDraft((c) => ({ ...c, company: e.target.value }))} />
              </GrowthField>
              <GrowthField label={bi("담당자 연락 식별자", "Contact identifier")}>
                <input className={GROWTH_INPUT} value={draft.contact} onChange={(e) => setDraft((c) => ({ ...c, contact: e.target.value }))} />
              </GrowthField>
            </div>
            <GrowthField label={bi("제안 범위", "Scope")} hint={bi("옵션/판권 범위·기간·독점 여부 등 받은 내용을 사실 그대로 기록하세요.", "Record scope, term, exclusivity and other received terms factually.")}>
              {(describedBy) => (
                <textarea className={`${GROWTH_INPUT} min-h-28`} aria-describedby={describedBy} value={draft.scope} onChange={(e) => setDraft((c) => ({ ...c, scope: e.target.value }))} />
              )}
            </GrowthField>
            <button type="button" className={`${GROWTH_PRIMARY} w-full justify-center sm:w-auto sm:justify-self-start`} onClick={record}><Plus size={15} strokeWidth={1.5} aria-hidden />{bi("제안 기록", "Record inquiry")}</button>
          </fieldset>
          {!policy.allowed ? (
            <p className="mt-3 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs leading-[1.6] text-fg">
              {policyReason(policy)}{" "}
              <a href="#age" className="font-semibold text-accent underline underline-offset-2">{bi("연령 정책으로 이동", "Go to age policy")}</a>
            </p>
          ) : null}
        </div>
        <div className={GROWTH_CARD}>
          <h3 className="font-semibold tracking-[-0.015em] text-fg">
            {bi("기록한 제안", "Recorded inquiries")} <span className="text-sm font-semibold tabular-nums text-fg-2">{state.rightsInquiries.length}</span>
          </h3>
          <div className="mt-3 grid gap-2">
            {state.rightsInquiries.length ? state.rightsInquiries.slice().reverse().map((item) => (
              <article key={item.id} className={GROWTH_ITEM}>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <strong className="text-sm font-semibold text-fg">{item.company || bi("회사 미입력", "No company")}</strong>
                    <Pill>{biLabel(RIGHTS_MEDIUM_LABEL[item.medium])}</Pill>
                  </div>
                  <label className="flex w-full items-center justify-between gap-2 text-xs text-fg-2 sm:w-auto">
                    <span className="shrink-0">{bi("검토 상태", "Status")}</span>
                    <select className="min-h-11 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent/40 sm:flex-none" value={item.status} onChange={(e) => changeStatus(item.id, e.target.value)}>
                      {RIGHTS_STATUSES.map((status) => <option key={status} value={status}>{biLabel(RIGHTS_STATUS_LABEL[status])}</option>)}
                    </select>
                  </label>
                </div>
                <p className="mt-2 text-xs leading-[1.6] text-fg-2">{[item.territory || bi("권역 미입력", "No territory"), formatRecordedDate(item.createdAt)].join(" · ")}</p>
                <p className="mt-1 whitespace-pre-line text-xs leading-[1.6] text-fg">{item.scope}</p>
              </article>
            )) : <EmptyNote>{bi("아직 기록한 판권 제안이 없어요.", "No rights inquiries recorded yet.")}</EmptyNote>}
          </div>
        </div>
      </div>
      <div className="mt-6 border-t border-line pt-6">
        <StudioIpExpansionPanel
          initialProfile={{
            workTitle: state.synopsis.title || "내 연재 프로젝트",
            genre: state.synopsis.theme || "웹툰 오리지널",
            publishedEpisodes: Math.max(1, state.adaptationEpisodes.length || state.novelChapters.length || 12),
            cumulativeViews: 1_500_000,
            hasCharacterSheets: Boolean(state.synopsis.characters),
            hasStoryBible: Boolean(state.synopsis.world),
            hasCleanRightsBom: true,
            has3dWorldAssets: true,
            hasVoiceCastPlan: state.voiceDialogues.length > 0,
          }}
          onExportPitchBible={() => notify(bi("IP 확장 피치 바이블을 생성했어요.", "Generated IP expansion pitch bible."))}
        />
      </div>
    </GrowthSection>
  );
}

type ManualSharePlatform = "linkedin" | "instagram" | "tiktok";

export function SocialShareSection({
  state,
  update,
  notify,
  notice,
}: Pick<GrowthSectionProps, "notify" | "notice"> & {
  readonly state?: CreatorGrowthIpState;
  readonly update?: GrowthSectionProps["update"];
}) {
  const [pendingSeed, setPendingSeed] = useState<FreshIdeasStorySeedPayload | null>(null);
  const [pendingPacket, setPendingPacket] = useState<FreshIdeasThreeCutStoryboardPacket | null>(null);
  const [pendingArc, setPendingArc] = useState<SerializedArcBiblePack | null>(null);
  const [growthUndo, setGrowthUndo] = useState<GrowthFreshIdeasUndoSnapshot | null>(null);
  const shareTo = async (platform: ManualSharePlatform) => {
    const url = new URL(GROWTH_IP_PATH, window.location.origin).toString();
    if (platform === "linkedin") {
      window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`, "_blank", "noopener,noreferrer");
      notify(bi("LinkedIn 공유 화면을 열었어요.", "Opened LinkedIn sharing."));
      return;
    }
    const name = platform === "instagram" ? "Instagram" : "TikTok";
    const copied = await copyText(url);
    notify(copied
      ? bi(`${name}은 일반 웹 주소를 바로 게시하는 기능이 제한적이라 링크를 복사했어요. 앱의 프로필·메시지 등 지원되는 곳에 붙여넣으세요.`, `Direct web-link posting to ${name} is limited, so the link was copied for pasting into a supported app surface.`)
      : bi("링크를 복사하지 못했어요. 주소창의 링크를 직접 복사해 주세요.", "Could not copy the link."));
  };

  const remixTitle = state?.synopsis.title.trim() || "웹툰 신작 런칭 · 비하인드 기획 노트";
  const [sessionStartedAt, setSessionStartedAt] = useState(() => Date.now());
  const synopsisTitle = state?.synopsis.title.trim() || "growth-ip-workbench";
  const novelChapterCount = state?.novelChapters.length ?? 1;
  const adaptationEpisodeCount = state?.adaptationEpisodes.length ?? 1;
  const creativeTracker = useMemo(
    () =>
      createCreativeWorkTimeTracker(
        synopsisTitle,
        Math.max(1800, novelChapterCount * 1800),
        Math.max(120, adaptationEpisodeCount * 240),
        sessionStartedAt,
      ),
    [adaptationEpisodeCount, novelChapterCount, sessionStartedAt, synopsisTitle],
  );
  const resetCreativeSession = useCallback(() => {
    setSessionStartedAt(Date.now());
    notify(bi("이번 세션 작업 시간을 초기화했어요.", "Reset the current session timer."));
  }, [notify]);
  const remixSummary =
    [state?.synopsis.logline, state?.synopsis.premise, state?.novelChapters[0]?.summary]
      .map((s) => s?.trim())
      .filter(Boolean)
      .join(" ") ||
    "웹툰 연재 기획안과 회차 제작 노트를 독자 유입용 5가지 에디토리얼 각도와 10개 채널 초안으로 변환한다.";
  const growthEpisodeTelemetrySource = useMemo(
    () =>
      buildGrowthIpEpisodeTelemetrySource({
        remixTitleKo: remixTitle,
        hasWorldLore: Boolean(state?.synopsis.world.trim()),
        firstAdaptationEpisode: state?.adaptationEpisodes[0],
        voiceDialogues: state?.voiceDialogues,
      }),
    [remixTitle, state?.adaptationEpisodes, state?.synopsis.world, state?.voiceDialogues],
  );

  return (
    <GrowthSection
      id="share"
      icon={Share2}
      eyebrow="SOCIAL DISTRIBUTION · OSMU REMIX"
      title={bi("SNS 공유와 현실적인 플랫폼 제약", "Social sharing with truthful platform constraints")}
      description={bi("카카오·X·Facebook·Naver·LINE·Telegram·메일·QR은 통합 공유 창을 사용해요. LinkedIn은 공식 공유 주소를 열고, Instagram·TikTok은 웹 링크 직접 게시가 제한되어 링크 복사로 안내해요.", "The share dialog covers Kakao, X, Facebook, Naver, LINE, Telegram, email and QR. LinkedIn opens its share URL; Instagram and TikTok fall back to copying the link.")}
      notice={notice}
    >
      <div className={GROWTH_CARD}>
        <div className="flex flex-wrap gap-2">
          <SharePageButton
            path={GROWTH_IP_PATH}
            text={bi("작가 성장·IP 확장 작업대", "Creator growth & IP workspace")}
            description={bi("창작자 성장·협업·IP 확장 기능", "Creator growth, collaboration and IP expansion")}
            label={bi("통합 공유", "Share")}
            className="min-h-11 rounded-xl px-4 text-sm"
          />
          <button type="button" className={GROWTH_BUTTON} onClick={() => void shareTo("linkedin")}><ExternalLink size={15} aria-hidden />{bi("LinkedIn에 공유", "Share on LinkedIn")}</button>
          <button type="button" className={GROWTH_BUTTON} onClick={() => void shareTo("instagram")}><Copy size={15} aria-hidden />{bi("Instagram용 링크 복사", "Copy link for Instagram")}</button>
          <button type="button" className={GROWTH_BUTTON} onClick={() => void shareTo("tiktok")}><Copy size={15} aria-hidden />{bi("TikTok용 링크 복사", "Copy link for TikTok")}</button>
        </div>
        <p className="mt-3 text-xs leading-5 text-fg-2">{bi("공유 링크에는 공통 공유 모듈의 유입 추적이 그대로 적용돼요. Instagram·TikTok에는 브라우저가 확인할 수 없는 ‘게시 완료’ 상태를 표시하지 않아요.", "Share attribution stays intact. Instagram/TikTok never report a post success the browser cannot verify.")}</p>
      </div>
      {(pendingSeed || pendingPacket || pendingArc || growthUndo) && state && update ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="growth-share-fresh-ideas-apply-banner"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-raised px-4 py-3 text-xs text-fg [word-break:keep-all]"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="font-semibold text-fg">
              {pendingArc?.summaryBadgeKo ?? pendingSeed?.summaryKo ?? pendingPacket?.summaryKo ?? growthUndo?.summaryKo}
            </p>
            {growthUndo ? (
              <p data-testid="growth-share-apply-status" className="font-mono text-xs text-good">
                {growthUndo.summaryKo}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pendingSeed ? (
              <button
                type="button"
                data-testid="growth-share-apply-seed-btn"
                onClick={() => {
                  const applied = applyFreshIdeasSeedToGrowthIpState(state, pendingSeed);
                  update(() => applied.nextState);
                  setGrowthUndo(applied.undoSnapshot);
                  notify(applied.undoSnapshot.summaryKo);
                }}
                className="inline-flex min-h-11 items-center rounded-lg border border-accent bg-card px-3 text-xs font-semibold text-fg hover:bg-panel"
              >
                {bi("각색 회차·보이스 대사에 사본 반영", "Apply seed copy to adaptation & voice lines")}
              </button>
            ) : null}
            {pendingPacket ? (
              <button
                type="button"
                data-testid="growth-share-apply-packet-btn"
                onClick={() => {
                  const applied = applyStoryboardPacketToGrowthIpState(state, pendingPacket);
                  update(() => applied.nextState);
                  setGrowthUndo(applied.undoSnapshot);
                  notify(applied.undoSnapshot.summaryKo);
                }}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-panel"
              >
                {bi("콘티 패킷 대사를 보이스 리허설에 추가", "Append packet lines to voice rehearsal")}
              </button>
            ) : null}
            {pendingArc ? (
              <button
                type="button"
                data-testid="growth-share-apply-arc-btn"
                onClick={() => {
                  const applied = applySerializedArcBibleToGrowthIpState(state, pendingArc);
                  update(() => applied.nextState);
                  setGrowthUndo(applied.undoSnapshot);
                  notify(applied.undoSnapshot.summaryKo);
                }}
                className="inline-flex min-h-11 items-center rounded-lg border border-accent bg-card px-3 text-xs font-semibold text-fg hover:bg-panel"
              >
                {bi("전 회차 각색·보이스 대사에 사본 반영", "Apply full arc to adaptation & voice lines")}
              </button>
            ) : null}
            {growthUndo ? (
              <button
                type="button"
                data-testid="growth-share-undo-remix-btn"
                onClick={() => {
                  update(() => growthUndo.previousState);
                  setGrowthUndo(null);
                  notify(bi("방금 반영한 리믹스 회차·보이스 대사를 되돌렸어요.", "Restored previous Growth & IP state."));
                }}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 hover:bg-card"
              >
                {bi("방금 반영 되돌리기", "Undo last apply")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="mt-4">
        <StudioFreshIdeasV2WorkbenchCard
          sourceTitle={remixTitle}
          sourceSummaryKo={remixSummary}
          sourceMetricsSummaryKo={
            state?.novelChapters.length
              ? `등록 회차 ${state.novelChapters.length}화 · 각색 에피소드 ${state.adaptationEpisodes.length}화`
              : undefined
          }
          episodeTelemetrySource={growthEpisodeTelemetrySource}
          onExportStorySeed={setPendingSeed}
          onCreateStoryboardSeedPacket={setPendingPacket}
          onExportSeriesArcBible={setPendingArc}
          onStatusChange={notify}
        />
      </div>
      <div className="mt-4">
        <StudioCreativeHoursCard
          tracker={creativeTracker}
          onResetSession={resetCreativeSession}
        />
      </div>
    </GrowthSection>
  );
}

export function EnvironmentSection({ notify, notice }: Pick<GrowthSectionProps, "notify" | "notice">) {
  const support = useMemo(() => detectEnvironmentSupport(), []);
  const capabilities = describeEnvironmentCapabilities(support);
  const readyCount = capabilities.filter((item) => item.supported).length;
  const pwa = usePwaInstallSnapshot();

  return (
    <GrowthSection
      id="environment"
      icon={MonitorCheck}
      eyebrow="ENVIRONMENT · PWA"
      title={bi("사용 환경 진단과 앱 설치", "Environment diagnostics and app install")}
      description={bi("브라우저가 실제로 제공하는 기능을 확인해 드로잉·웹캠·마이크·오프라인·3D·음성 기능의 준비 상태를 보여 주고, 앱 설치(PWA)로 이어져요.", "Detects real browser capabilities for drawing, camera, microphone, offline, 3D and speech, and connects to app installation (PWA).")}
      notice={notice}
    >
      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className={GROWTH_CARD}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold tracking-[-0.015em] text-fg">{bi("지금 이 브라우저", "This browser right now")}</h3>
            <Pill tone="accent">{readyCount}/{capabilities.length} {bi("사용 가능", "ready")}</Pill>
          </div>
          <CapabilityGrid capabilities={capabilities} />
        </div>
        <aside className={GROWTH_CARD} aria-label={bi("앱 설치 상태", "App install status")}>
          <PwaStatusPanel pwa={pwa} onInstall={() => void requestPwaInstallMessage().then(notify)}>
            <Link to="/studio/environment" className={`${GROWTH_BUTTON} mt-2 w-full`}><MonitorCheck size={15} strokeWidth={1.5} aria-hidden />{bi("상세 사용 환경 안내", "Full environment guide")}</Link>
            <p className="mt-3 text-xs leading-[1.6] text-fg-2">{bi("iOS는 브라우저 제한 때문에 직접 ‘홈 화면에 추가’ 안내가 나올 수 있어요. 오프라인·업데이트 대기 상태도 함께 보여 줘요.", "iOS may require manual Add to Home Screen. Offline and pending-update states remain visible.")}</p>
          </PwaStatusPanel>
        </aside>
      </div>
    </GrowthSection>
  );
}

const EMPTY_EDUCATION = { institution: "", program: "", region: "", mode: "hybrid" as EducationProgram["mode"], level: "beginner" as EducationProgram["level"], duration: "", url: "", tags: "" };

function CurriculumRoadmap() {
  return (
    <ol className="mt-3 grid gap-2 break-keep [overflow-wrap:break-word] sm:grid-cols-2" aria-label={bi("웹툰 교육과정 단계", "Webtoon curriculum phases")}>
      {WEBTOON_CURRICULUM_GUIDE.map((phase, index) => {
        const english = CURRICULUM_GUIDE_EN[index];
        return (
          <li key={phase.phase} className={GROWTH_ITEM}>
            <div className="flex items-center gap-2">
              <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold tabular-nums text-accent">{String(index + 1).padStart(2, "0")}</span>
              <strong className="text-sm font-semibold text-fg">{bi(phase.phase, english?.phase ?? phase.phase)}</strong>
            </div>
            <ul className="mt-2 grid gap-1 text-xs leading-[1.6] text-fg-2">
              {phase.subjects.map((subject, subjectIndex) => <li key={subject}>· {bi(subject, english?.subjects[subjectIndex] ?? subject)}</li>)}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

export function EducationSection({ state, update, notify, notice }: GrowthSectionProps) {
  const [draft, setDraft] = useState(EMPTY_EDUCATION);

  const addProgram = () => {
    if (!draft.institution.trim() || !draft.program.trim()) {
      notify(bi("교육기관과 과정명을 입력하세요.", "Enter an institution and program name."));
      return;
    }
    const program: EducationProgram = {
      id: safeUuid(),
      institution: draft.institution.trim().slice(0, 160),
      program: draft.program.trim().slice(0, 200),
      region: draft.region.trim().slice(0, 160),
      mode: draft.mode,
      level: draft.level,
      duration: draft.duration.trim().slice(0, 120),
      url: safeExternalUrl(draft.url),
      tags: splitTags(draft.tags),
    };
    update((current) => ({ ...current, educationPrograms: [...current.educationPrograms, program].slice(-300) }));
    setDraft(EMPTY_EDUCATION);
    notify(bi("교육 과정을 등록했어요. 출처 링크가 있으면 함께 확인할 수 있어요.", "Program added. Keep the source link to verify it later."));
  };

  return (
    <GrowthSection
      id="education"
      icon={GraduationCap}
      eyebrow="SCHOOL · CURRICULUM · TRAINING"
      title={bi("웹툰 학교·학과·학원·교육원 정보와 교육과정", "Webtoon schools, programs and curriculum guidance")}
      description={bi("실제 교육기관 정보는 출처를 확인한 뒤 직접 기록하도록 비워 두었어요. 대신 웹툰 제작에 필요한 표준 학습 로드맵을 제공해요.", "Institution data is left for you to record from verified sources instead of being prefilled with fictional schools. A generic production curriculum map is provided.")}
      notice={notice}
    >
      <div className="grid gap-4 break-keep [overflow-wrap:break-word] xl:grid-cols-2">
        <div className={GROWTH_CARD}>
          <h3 className="font-semibold tracking-[-0.015em] text-fg">{bi("교육과정 로드맵", "Curriculum roadmap")}</h3>
          <CurriculumRoadmap />
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/learn" className={GROWTH_BUTTON}><BookOpen size={15} strokeWidth={1.5} aria-hidden />{bi("내부 학습실", "Learning hub")}</Link>
            <Link to="/learn/studio" className={GROWTH_BUTTON}><Clapperboard size={15} strokeWidth={1.5} aria-hidden />{bi("Studio 실습", "Studio practice")}</Link>
          </div>
        </div>
        <div className={GROWTH_CARD}>
          <h3 className="font-semibold tracking-[-0.015em] text-fg">{bi("확인한 교육기관/과정 등록", "Record a verified institution/program")}</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <GrowthField label={bi("기관명", "Institution")}>
              <input className={GROWTH_INPUT} value={draft.institution} onChange={(e) => setDraft((c) => ({ ...c, institution: e.target.value }))} />
            </GrowthField>
            <GrowthField label={bi("학과/과정명", "Program")}>
              <input className={GROWTH_INPUT} value={draft.program} onChange={(e) => setDraft((c) => ({ ...c, program: e.target.value }))} />
            </GrowthField>
            <GrowthField label={bi("지역", "Region")}>
              <input className={GROWTH_INPUT} value={draft.region} onChange={(e) => setDraft((c) => ({ ...c, region: e.target.value }))} />
            </GrowthField>
            <GrowthField label={bi("기간", "Duration")}>
              <input className={GROWTH_INPUT} value={draft.duration} onChange={(e) => setDraft((c) => ({ ...c, duration: e.target.value }))} placeholder={bi("예: 12주", "e.g. 12 weeks")} />
            </GrowthField>
            <GrowthField label={bi("수업 방식", "Format")}>
              <select
                className={GROWTH_INPUT}
                value={draft.mode}
                onChange={(e) => {
                  const mode = EDUCATION_MODES.find((item) => item === e.target.value);
                  if (mode) setDraft((c) => ({ ...c, mode }));
                }}
              >
                {EDUCATION_MODES.map((mode) => <option key={mode} value={mode}>{biLabel(EDUCATION_MODE_LABEL[mode])}</option>)}
              </select>
            </GrowthField>
            <GrowthField label={bi("난이도", "Level")}>
              <select
                className={GROWTH_INPUT}
                value={draft.level}
                onChange={(e) => {
                  const level = EDUCATION_LEVELS.find((item) => item === e.target.value);
                  if (level) setDraft((c) => ({ ...c, level }));
                }}
              >
                {EDUCATION_LEVELS.map((level) => <option key={level} value={level}>{biLabel(EDUCATION_LEVEL_LABEL[level])}</option>)}
              </select>
            </GrowthField>
            <GrowthField label={bi("공식/출처 링크", "Official source link")}>
              <input className={GROWTH_INPUT} type="url" inputMode="url" value={draft.url} onChange={(e) => setDraft((c) => ({ ...c, url: e.target.value }))} placeholder="https://" />
            </GrowthField>
            <GrowthField label={bi("태그(쉼표로 구분)", "Tags (comma separated)")}>
              <input className={GROWTH_INPUT} value={draft.tags} onChange={(e) => setDraft((c) => ({ ...c, tags: e.target.value }))} />
            </GrowthField>
          </div>
          <button type="button" className={`${GROWTH_PRIMARY} mt-3 w-full justify-center sm:w-auto`} onClick={addProgram}><Plus size={15} strokeWidth={1.5} aria-hidden />{bi("과정 등록", "Add program")}</button>
          <div className="mt-4 grid gap-2">
            {state.educationPrograms.length ? state.educationPrograms.slice().reverse().map((program) => (
              <article key={program.id} className={GROWTH_ITEM}>
                <strong className="text-sm text-fg">{program.institution} · {program.program}</strong>
                <p className="mt-1 text-xs text-fg-2">
                  {[
                    program.region || bi("지역 미입력", "No region"),
                    biLabel(EDUCATION_MODE_LABEL[program.mode]),
                    biLabel(EDUCATION_LEVEL_LABEL[program.level]),
                    program.duration || bi("기간 미입력", "No duration"),
                  ].join(" · ")}
                </p>
                {program.tags.length ? <p className="mt-1 text-xs text-fg-2">{program.tags.map((tag) => `#${tag}`).join(" ")}</p> : null}
                {program.url ? (
                  <a href={program.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1 text-xs font-bold text-accent">
                    {bi("공식/확인 링크", "Source link")}<ExternalLink size={12} aria-hidden />
                  </a>
                ) : null}
              </article>
            )) : <EmptyNote>{bi("확인한 교육기관·과정을 등록하면 여기에 모여요.", "Verified programs you record appear here.")}</EmptyNote>}
          </div>
        </div>
      </div>
      <div className="mt-6 border-t border-line pt-6">
        <Suspense fallback={null}><ManualLearningOrder /></Suspense>
      </div>
      <div className="mt-6 border-t border-line pt-6">
        <StudioIpMarketAndInteractiveGuideHub
          initialProjectTitle={state.synopsis.title || "신작 IP 프로젝트"}
          onStatusNotice={notify}
        />
      </div>
    </GrowthSection>
  );
}
