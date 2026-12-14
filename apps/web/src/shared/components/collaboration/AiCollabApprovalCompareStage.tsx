import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitCompareArrows,
  History,
  Lock,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  AI_COLLAB_MATRIX_ROWS,
  COLLAB_WALKTHROUGH_STEPS,
  type CollabCompareMode,
} from "./ai-collab-approval-compare-data";
import "./ai-collab-approval-compare.css";

export interface AiCollabApprovalCompareStageProps {
  readonly id?: string;
  readonly compact?: boolean;
  readonly pilotHref?: string;
  readonly sampleHref?: string;
  readonly compareDetailHref?: string;
  readonly className?: string;
}

/**
 * 기존 생성형 AI 도구·메신저/드라이브 기반 협업과 ToonStudio의
 * 컷 단위 검수·버전 고정 승인·공정 인계 구조를 나란히 비교하고
 * 예시 12화 원고로 30초 안에 직접 눌러 확인하는 공통 체험 섹션.
 */
export function AiCollabApprovalCompareStage({
  id = "ai-collab-compare",
  compact = false,
  pilotHref = "/production#team-pilot-demand",
  sampleHref = "/production/projects/sample-project/overview",
  compareDetailHref,
  className = "",
}: AiCollabApprovalCompareStageProps) {
  const bt = useBilingual("shared.collaboration.AiCollabApprovalCompareStage");
  const [mode, setMode] = useState<CollabCompareMode>("toonstudio");
  const [stepIndex, setStepIndex] = useState(0);

  const activeStep = COLLAB_WALKTHROUGH_STEPS[stepIndex] ?? COLLAB_WALKTHROUGH_STEPS[0]!;
  const isLastStep = stepIndex >= COLLAB_WALKTHROUGH_STEPS.length - 1;
  const headingId = `${id}-heading`;

  const handleNextStep = () => {
    setStepIndex((prev) => (prev + 1) % COLLAB_WALKTHROUGH_STEPS.length);
  };

  return (
    <section
      id={id}
      data-testid="ai-collab-approval-compare-stage"
      aria-labelledby={headingId}
      className={`ai-collab-stage relative overflow-hidden rounded-3xl border [word-break:keep-all] ${className}`.trim()}
    >
      <div className="ai-collab-stage__band" aria-hidden="true" />
      <div className="p-4 sm:p-6 lg:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="ai-collab-stage__pill inline-flex items-center gap-1.5 rounded-full px-3 py-1" data-tone="info">
                <GitCompareArrows className="size-3.5 shrink-0" aria-hidden="true" />
                {bt("기존 AI 제작 도구 대비 협업·승인 구조", "Collaboration & approval vs. existing AI tools")}
              </span>
              <span className="ai-collab-stage__pill inline-flex items-center gap-1.5 rounded-full px-3 py-1">
                {bt("30초 체험 시뮬레이션 · 예시 12화 원고", "30s interactive walkthrough · Example Ep. 12")}
              </span>
            </div>
            <h2
              id={headingId}
              className="mt-3 text-xl font-bold leading-snug tracking-tight text-fg sm:text-2xl lg:text-3xl"
            >
              {bt(
                "AI가 한 컷을 뽑아줘도, 팀의 수정·승인·인계는 여전히 깨져 있어요.",
                "Generating one cut with AI still leaves team revisions, approvals, and handoffs broken.",
              )}
            </h2>
            <p className="mt-2 text-sm leading-6 text-fg-2 sm:text-base">
              {bt(
                "기존 AI 생성 툴과 메신저·공유 드라이브를 오갈 때 생기는 버전 혼선과 승인 유실을, 툰스튜디오가 컷 좌표 핀·버전 고정 승인·명시적 인수 수락으로 어떻게 바꾸는지 아래에서 직접 눌러 비교해 보세요.",
                "Click through the 4 stages below to compare how ToonStudio replaces scattered AI exports, chat threads, and overwritten files with pinned reviews, revision-locked approvals, and explicit handoffs.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={sampleHref}
              className={buttonClass({ size: "md", className: "min-h-11 gap-1.5" })}
            >
              {bt("실제 예시 프로젝트 열기", "Open live sample project")}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href={pilotHref}
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
            >
              <Users className="size-4" aria-hidden="true" />
              {bt("우리 팀 수요·파일럿 남기기", "Share team pilot demand")}
            </Link>
          </div>
        </header>

        {/* 인터랙티브 30초 4단계 체험 시뮬레이션 */}
        <div className="mt-6 rounded-2xl border border-line bg-canvas/70 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div role="group" aria-label={bt("비교 방식 전환", "Switch comparison mode")} className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="ai-collab-mode-toonstudio"
                data-mode="toonstudio"
                aria-pressed={mode === "toonstudio"}
                onClick={() => setMode("toonstudio")}
                className="ai-collab-stage__mode-btn inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold"
              >
                <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
                {bt("툰스튜디오 협업·승인 흐름", "ToonStudio review & approval")}
              </button>
              <button
                type="button"
                data-testid="ai-collab-mode-legacy"
                data-mode="legacy"
                aria-pressed={mode === "legacy"}
                onClick={() => setMode("legacy")}
                className="ai-collab-stage__mode-btn inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold"
              >
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                {bt("기존 방식 (AI 툴 + 메신저·드라이브)", "Legacy flow (AI tool + chat & drive)")}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="ai-collab-next-step"
                onClick={handleNextStep}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
              >
                {isLastStep ? (
                  <>
                    <RotateCcw className="size-4" aria-hidden="true" />
                    {bt("1단계부터 다시 보기", "Restart from step 1")}
                  </>
                ) : (
                  <>
                    {bt(`다음 단계 (${stepIndex + 2}/4)`, `Next stage (${stepIndex + 2}/4)`)}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>

          <ol
            aria-label={bt("협업·승인 4단계 체험 선택", "Select 4-stage collaboration step")}
            className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4"
          >
            {COLLAB_WALKTHROUGH_STEPS.map((step, idx) => {
              const active = idx === stepIndex;
              return (
                <li key={step.id} className="min-w-0">
                  <button
                    type="button"
                    data-testid={`ai-collab-step-${step.id}`}
                    aria-pressed={active}
                    onClick={() => setStepIndex(idx)}
                    className="ai-collab-stage__step-btn flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-bold sm:text-sm"
                  >
                    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-raised text-xs tabular-nums">
                      {step.stepNumber}
                    </span>
                    <span className="min-w-0 truncate">{bt(step.shortLabel.ko, step.shortLabel.en)}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]">
            {/* 왼쪽: 단계별 실무 비교 카드 */}
            <div
              role="status"
              aria-live="polite"
              data-testid="ai-collab-step-detail"
              className={`rounded-2xl border p-4 sm:p-5 ${
                mode === "toonstudio" ? "ai-collab-stage__ts-panel" : "ai-collab-stage__legacy-panel"
              }`}
            >
              <p className="text-xs font-bold text-fg-2">{bt(activeStep.title.ko, activeStep.title.en)}</p>
              {mode === "toonstudio" ? (
                <>
                  <h3 className="mt-2 text-base font-bold leading-snug text-fg sm:text-lg">
                    {bt(activeStep.toonstudio.headline.ko, activeStep.toonstudio.headline.en)}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-fg-2">
                    {bt(activeStep.toonstudio.detail.ko, activeStep.toonstudio.detail.en)}
                  </p>
                  <dl className="mt-4 grid gap-2.5 sm:grid-cols-2">
                    <div className="rounded-xl border border-line bg-panel p-3">
                      <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
                        <History className="size-3.5 shrink-0" aria-hidden="true" />
                        {bt("이전 승인 기록", "Prior approval record")}
                      </dt>
                      <dd className="mt-1 text-xs font-bold text-fg">
                        {bt(
                          activeStep.toonstudio.previousApprovalStatus.ko,
                          activeStep.toonstudio.previousApprovalStatus.en,
                        )}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-line bg-panel p-3">
                      <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
                        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                        {bt("현재본 승인 상태", "Current revision status")}
                      </dt>
                      <dd className="mt-1 text-xs font-bold text-fg">
                        {bt(
                          activeStep.toonstudio.currentRevisionStatus.ko,
                          activeStep.toonstudio.currentRevisionStatus.en,
                        )}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-line bg-panel p-3">
                      <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
                        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                        {bt("차단 질문 · 권리/AI 출처", "Blocking pins · Rights/AI")}
                      </dt>
                      <dd className="mt-1 text-xs font-bold text-fg tabular-nums">
                        {bt(
                          `차단 질문 ${activeStep.toonstudio.blockingQuestions}건 · ${activeStep.toonstudio.provenanceState.ko}`,
                          `${activeStep.toonstudio.blockingQuestions} blocking · ${activeStep.toonstudio.provenanceState.en}`,
                        )}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-line bg-panel p-3">
                      <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
                        <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                        {bt("다음 공정 인계 상태", "Handoff status")}
                      </dt>
                      <dd className="mt-1 text-xs font-bold text-fg">
                        {bt(activeStep.toonstudio.handoffState.ko, activeStep.toonstudio.handoffState.en)}
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <>
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ai-collab-stage__pill" data-tone="warn">
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                    {bt(activeStep.legacy.riskLabel.ko, activeStep.legacy.riskLabel.en)}
                  </div>
                  <h3 className="mt-2 text-base font-bold leading-snug text-fg sm:text-lg">
                    {bt(activeStep.legacy.headline.ko, activeStep.legacy.headline.en)}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-fg-2">
                    {bt(activeStep.legacy.detail.ko, activeStep.legacy.detail.en)}
                  </p>
                  <div className="mt-4 space-y-2 rounded-xl border border-line bg-panel p-3 text-xs">
                    <p className="font-mono font-semibold text-fg">
                      {bt(activeStep.legacy.fileLabel.ko, activeStep.legacy.fileLabel.en)}
                    </p>
                    <p className="leading-5 text-fg-2">
                      {bt(activeStep.legacy.chatNote.ko, activeStep.legacy.chatNote.en)}
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* 오른쪽: 시각적 원고 컷 #4 핀·승인 보드 도해 */}
            <div
              aria-label={bt("예시 12화 원고 컷 상태 시각화", "Example Episode 12 panel review board visualization")}
              className="flex flex-col justify-between rounded-2xl border border-line bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-fg">
                  {bt("예시 원고 · 12화 컷 보드", "Example manuscript · Ep. 12 cuts")}
                </span>
                <span
                  className="ai-collab-stage__pill rounded-full px-2.5 py-0.5 font-semibold"
                  data-tone={mode === "legacy" ? "warn" : activeStep.toonstudio.statusTone}
                >
                  {mode === "legacy"
                    ? bt("파일·채팅 분산 상태", "Files & chat split")
                    : bt(
                        activeStep.id === "handoff"
                          ? "인계 수락 완료"
                          : activeStep.id === "approve"
                            ? "현재본 승인 고정"
                            : activeStep.id === "pin-review"
                              ? "컷 #4 핀 검수 중"
                              : "2차 제출본 검수 대기",
                        activeStep.id === "handoff"
                          ? "Handoff accepted"
                          : activeStep.id === "approve"
                            ? "Current revision approved"
                            : activeStep.id === "pin-review"
                              ? "Panel #4 pinned"
                              : "Rev 2 awaiting review",
                      )}
                </span>
              </div>

              <svg
                viewBox="0 0 360 198"
                role="img"
                aria-label={bt(
                  "웹툰 12화 4개 컷 중 4번 컷의 핀 검수 및 승인 상태 도해",
                  "Diagram of four webtoon panels showing pin review and approval state on Panel 4",
                )}
                className="mt-3 h-auto w-full rounded-xl border border-line bg-panel"
              >
                {/* 컷 1~3 (완료된 이전 컷) */}
                <rect x="14" y="14" width="102" height="74" rx="8" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1.25" />
                <line x1="22" y1="68" x2="108" y2="68" stroke="var(--color-line-strong)" strokeWidth="1" strokeDasharray="3 3" />
                <text x="24" y="34" fill="var(--color-fg)" fontSize="11" fontWeight="700">CUT #1</text>
                <text x="24" y="54" fill="var(--color-fg-2)" fontSize="10">{bt("선화·채색 완료", "Ink & color done")}</text>

                <rect x="128" y="14" width="102" height="74" rx="8" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1.25" />
                <polygon points="140,78 164,58 188,78" fill="none" stroke="var(--color-line-strong)" strokeWidth="1" />
                <text x="138" y="34" fill="var(--color-fg)" fontSize="11" fontWeight="700">CUT #2</text>
                <text x="138" y="54" fill="var(--color-fg-2)" fontSize="10">{bt("3D 배경 연결", "3D set linked")}</text>

                <rect x="242" y="14" width="104" height="74" rx="8" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1.25" />
                <rect x="306" y="22" width="30" height="16" rx="8" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1" />
                <text x="252" y="34" fill="var(--color-fg)" fontSize="11" fontWeight="700">CUT #3</text>
                <text x="252" y="54" fill="var(--color-fg-2)" fontSize="10">{bt("말풍선 배치", "Balloons placed")}</text>

                {/* 컷 4 (현재 검수 대상 핵심 컷) */}
                <rect
                  x="14"
                  y="102"
                  width="332"
                  height="82"
                  rx="10"
                  fill="var(--color-card)"
                  stroke={
                    mode === "legacy"
                      ? "var(--color-warn)"
                      : activeStep.id === "pin-review"
                        ? "var(--color-warn)"
                        : activeStep.id === "approve" || activeStep.id === "handoff"
                          ? "var(--color-good)"
                          : "var(--color-accent)"
                  }
                  strokeWidth="2.5"
                />
                <text x="26" y="125" fill="var(--color-fg)" fontSize="12" fontWeight="700">
                  {bt("CUT #4 · 핵심 검수 대상 (AI 보조 배경 + 채색)", "CUT #4 · Active review (AI bg pass + color)")}
                </text>
                <text x="26" y="147" fill="var(--color-fg-2)" fontSize="10.5">
                  {mode === "legacy"
                    ? bt("채팅방 캡처로만 전달 → 파일 버전·수정 위치 분리", "Sent as chat screenshot -> version & coords split")
                    : activeStep.id === "submit"
                      ? bt("1차 승인(보존) 분리 · 2차 수정본 + AI 출처 첨부", "Rev 1 preserved · Rev 2 + AI provenance bound")
                      : activeStep.id === "pin-review"
                        ? bt("좌표 (62%, 38%) 차단 핀: 역광 명암·대사 여백 수정", "Pin (62%, 38%) blocking: contrast & balloon margin")
                        : activeStep.id === "approve"
                          ? bt("차단 0건 · PD가 2차 수정본 승인 영수증 고정", "0 blocking · PD locked approval on Rev 2")
                          : bt("대사 작업 담당자 인수 수락 완료 · 출고 대기열 반영", "Accepted by lettering · Ready for export")}
                </text>
                <text x="26" y="168" fill="var(--color-fg-3)" fontSize="9.5">
                  {bt("예시 시뮬레이션 · 실제 이용 통계 아님", "Simulated example · not live usage stats")}
                </text>

                {/* 좌표 핀 마커 */}
                <circle
                  cx="312"
                  cy="140"
                  r="16"
                  fill={
                    mode === "legacy"
                      ? "var(--color-warn)"
                      : activeStep.id === "pin-review"
                        ? "var(--color-warn)"
                        : activeStep.id === "approve" || activeStep.id === "handoff"
                          ? "var(--color-good)"
                          : "var(--color-accent)"
                  }
                />
                <text
                  x="312"
                  y="144"
                  textAnchor="middle"
                  fill="var(--color-on-accent)"
                  fontSize="11"
                  fontWeight="800"
                >
                  {mode === "legacy" ? "?" : activeStep.id === "pin-review" ? "!" : "OK"}
                </text>
              </svg>

              <p className="mt-3 text-xs leading-5 text-fg-2">
                {bt(
                  "위 흐름은 예시 원고 시뮬레이션이에요. 로그인 없이 실제 예시 프로젝트에서 동일한 4단계 구조와 핀 검수 화면을 그대로 열어 볼 수 있어요.",
                  "This walkthrough uses an example episode. You can open the live sample project without signing in to inspect the same 4-stage pipeline.",
                )}
              </p>
            </div>
          </div>
        </div>

        {/* 5축 비교 매트릭스 (compact 모드에서는 3개 핵심 축 + 전체 보기 링크, 일반 모드에서는 5개 전체) */}
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-fg sm:text-lg">
              {bt(
                "기존 AI 생성 도구 · 범용 협업 툴 vs 툰스튜디오 5대 실무 차이",
                "5 practical differences: AI generators & generic tools vs. ToonStudio",
              )}
            </h3>
            {compareDetailHref ? (
              <Link
                href={compareDetailHref}
                className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-accent hover:underline sm:text-sm"
              >
                {bt("전체 도구 비교표 보기", "View full tool comparison")}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          <ul className="mt-3 grid gap-3" aria-label={bt("협업·승인 5축 비교 목록", "5-axis collaboration comparison")}>
            {(compact ? AI_COLLAB_MATRIX_ROWS.slice(0, 3) : AI_COLLAB_MATRIX_ROWS).map((row) => (
              <li
                key={row.id}
                data-testid={`ai-collab-matrix-row-${row.id}`}
                className="rounded-2xl border border-line bg-card p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm font-bold text-fg sm:text-base">
                    {bt(row.stage.ko, row.stage.en)}
                  </strong>
                  <span className="ai-collab-stage__pill rounded-full px-2.5 py-0.5 text-xs font-semibold" data-tone="info">
                    {bt(row.proofTag.ko, row.proofTag.en)}
                  </span>
                </div>
                <div className="mt-3 grid gap-2.5 md:grid-cols-3">
                  <div className="rounded-xl border border-line bg-panel p-3">
                    <p className="text-xs font-bold text-fg-3">
                      {bt("기존 AI 생성 도구", "Existing AI generators")}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-fg-2 sm:text-sm sm:leading-6">
                      {bt(row.aiTools.ko, row.aiTools.en)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-line bg-panel p-3">
                    <p className="text-xs font-bold text-fg-3">
                      {bt("메신저 · 공유 드라이브 · 범용 툴", "Chat, shared drives & generic tools")}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-fg-2 sm:text-sm sm:leading-6">
                      {bt(row.genericTools.ko, row.genericTools.en)}
                    </p>
                  </div>
                  <div className="ai-collab-stage__ts-cell rounded-xl border p-3">
                    <p className="text-xs font-bold text-accent">
                      {bt("툰스튜디오 (제작·검수·승인 일체형)", "ToonStudio (authoring + approval)")}
                    </p>
                    <p className="mt-1 text-xs font-medium leading-5 text-fg sm:text-sm sm:leading-6">
                      {bt(row.toonstudio.ko, row.toonstudio.en)}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
