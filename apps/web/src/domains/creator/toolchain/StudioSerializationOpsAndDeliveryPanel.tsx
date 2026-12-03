import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  Gauge,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import { sha256Hex } from "@/shared/lib/sha256-hex";

import {
  planSerializationBuffer,
  type AssistantPipelineTask,
  type BufferAlertLevel,
} from "../creator-promo-kit/serialization-buffer-planner";

type DeliveryPlatformId = "naver" | "kakao" | "global-vertical";

interface DeliveryPlatformSpec {
  readonly id: DeliveryPlatformId;
  readonly labelKo: string;
  readonly sliceRuleKo: string;
}

const DELIVERY_PLATFORMS: readonly DeliveryPlatformSpec[] = Object.freeze([
  { id: "naver", labelKo: "네이버웹툰", sliceRuleKo: "가로 690/800/1600px · sRGB · JPG 무손실 슬라이스" },
  { id: "kakao", labelKo: "카카오페이지", sliceRuleKo: "가로 720/1440px · sRGB · 컷 간격 검수" },
  { id: "global-vertical", labelKo: "글로벌 세로스크롤", sliceRuleKo: "가로 800px × 세로 1280px 슬라이스 · 다국어 식자 분리" },
]);

const DELIVERY_QA_CHECKS = [
  { id: "slice-spec", labelKo: "플랫폼 가로 폭·세로 슬라이스 규격 일치" },
  { id: "color-dpi", labelKo: "sRGB 컬러 프로파일 · 300dpi 원본 보관" },
  { id: "rights-bom", labelKo: "3D·브러시·폰트 Rights BOM 상업 출처 명세 첨부" },
  { id: "localization", labelKo: "말풍선 식자·오탈자 점검 및 다국어 텍스트 레이어 분리" },
  { id: "zero-pins", labelKo: "필수 수정 핀 0건 해결 및 최종 승인 잠금 통과" },
] as const;

const PUBLIC_CADENCE_BENCHMARKS = [
  {
    genreKo: "현대 판타지 · 헌터 액션",
    cutsKo: "회당 65~80컷",
    cadenceKo: "주간 7일",
    bufferKo: "권장 세이브 3~4화",
    noteKo: "전투·3D 배경 밀도가 높아 선화·VFX 어시 분업 리드타임 확보 권장",
  },
  {
    genreKo: "로맨스 판타지",
    cutsKo: "회당 60~75컷",
    cadenceKo: "주간 7일",
    bufferKo: "권장 세이브 3화",
    noteKo: "드레스·장신구·원꾸 공정이 후반에 몰리므로 밑색 선행 인계 권장",
  },
  {
    genreKo: "일상 · 드라마 · 현대 로맨스",
    cutsKo: "회당 45~60컷",
    cadenceKo: "주간 7일",
    bufferKo: "권장 세이브 2~3화",
    noteKo: "대사·연출 리듬 중심, 식자 검수 및 휴식일 1~2일 고정 유지 적합",
  },
  {
    genreKo: "글로벌 세로스크롤 오리지널",
    cutsKo: "회당 45~65컷",
    cadenceKo: "주간 7일",
    bufferKo: "권장 세이브 3화+",
    noteKo: "영문·동남아 현지화 식자·SFX 리드로잉 리드타임(+3일) 선반영 필요",
  },
] as const;

interface VerifiableDeliveryReceipt {
  readonly schema: "toonstudio.delivery-qa-receipt/1";
  readonly seriesTitle: string;
  readonly episodeNumber: number;
  readonly platformTarget: DeliveryPlatformId;
  readonly platformLabelKo: string;
  readonly alertLevel: BufferAlertLevel;
  readonly passedChecks: readonly string[];
  readonly totalChecks: number;
  readonly allChecksPassed: boolean;
  readonly generatedAtIso: string;
  readonly sha256Proof: string;
}

const INITIAL_ASSISTANT_TASKS: readonly AssistantPipelineTask[] = [
  { id: "t-line", memberName: "루나(선화)", role: "lineart", assignedCuts: 24, completedCuts: 16, expectedFinishDays: 3, blocked: false },
  { id: "t-flat", memberName: "하노이 린(밑색)", role: "base-color", assignedCuts: 30, completedCuts: 20, expectedFinishDays: 3, blocked: false },
  { id: "t-bg", memberName: "하율(3D 배경)", role: "background", assignedCuts: 16, completedCuts: 10, expectedFinishDays: 4, blocked: false },
];

function alertToneClass(level: BufferAlertLevel): string {
  if (level === "red") return "border-bad/45 bg-bad/10 text-bad";
  if (level === "amber") return "border-warn/45 bg-warn/10 text-warn";
  return "border-good/45 bg-good/10 text-good";
}

export function StudioSerializationOpsAndDeliveryPanel(): ReactElement {
  const [seriesTitle, setSeriesTitle] = useState("게이트 브레이커");
  const [nextEpisodeNumber, setNextEpisodeNumber] = useState(49);
  const [cutsPerEpisode, setCutsPerEpisode] = useState(70);
  const [completedCuts, setCompletedCuts] = useState(28);
  const [daysUntilDeadline, setDaysUntilDeadline] = useState(4);
  const [stockpiledEpisodes, setStockpiledEpisodes] = useState(1);
  const [dailyVelocityCuts, setDailyVelocityCuts] = useState(11);
  const [dailyWorkHours, setDailyWorkHours] = useState(9);
  const [weeklyRestDays, setWeeklyRestDays] = useState(1);
  const [assistantTasks, setAssistantTasks] = useState<readonly AssistantPipelineTask[]>(
    INITIAL_ASSISTANT_TASKS,
  );

  const [platformTarget, setPlatformTarget] = useState<DeliveryPlatformId>("naver");
  const [checkedQaIds, setCheckedQaIds] = useState<readonly string[]>([
    "slice-spec",
    "color-dpi",
    "rights-bom",
    "localization",
    "zero-pins",
  ]);
  const [deliveryReceipt, setDeliveryReceipt] = useState<VerifiableDeliveryReceipt | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const plan = useMemo(
    () =>
      planSerializationBuffer({
        seriesTitle,
        nextEpisodeNumber,
        cutsPerEpisode,
        currentEpisodeCompletedCuts: completedCuts,
        daysUntilDeadline,
        publishCadenceDays: 7,
        stockpiledCompletedEpisodes: stockpiledEpisodes,
        recentVelocity: [
          { dateIso: "2026-11-28", completedCuts: dailyVelocityCuts, workHours: dailyWorkHours },
          { dateIso: "2026-11-29", completedCuts: dailyVelocityCuts, workHours: dailyWorkHours },
          { dateIso: "2026-11-30", completedCuts: dailyVelocityCuts, workHours: dailyWorkHours },
          { dateIso: "2026-12-01", completedCuts: dailyVelocityCuts, workHours: dailyWorkHours },
        ],
        assistantTasks,
        creatorWeeklyRestDays: weeklyRestDays,
        targetLeadWarningDays: 14,
        referenceDateIso: "2026-12-02",
      }),
    [
      seriesTitle,
      nextEpisodeNumber,
      cutsPerEpisode,
      completedCuts,
      daysUntilDeadline,
      stockpiledEpisodes,
      dailyVelocityCuts,
      dailyWorkHours,
      assistantTasks,
      weeklyRestDays,
    ],
  );

  const toggleAssistantBlocked = (taskId: string) => {
    setAssistantTasks((prev) =>
      prev.map((task) =>
        task.id === taskId ? { ...task, blocked: !task.blocked } : task,
      ),
    );
  };

  const toggleQaItem = (id: string) => {
    setCheckedQaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setNotice(`${label} 내용을 복사했어요.`);
    } catch {
      setNotice(`${label} 내용을 화면에서 확인해 복사해 주세요.`);
    }
  };

  const handleGenerateDeliveryReceipt = async () => {
    const platform =
      DELIVERY_PLATFORMS.find((item) => item.id === platformTarget) ?? DELIVERY_PLATFORMS[0];
    const passedChecks = DELIVERY_QA_CHECKS.filter((item) => checkedQaIds.includes(item.id)).map(
      (item) => item.id,
    );
    const allChecksPassed = passedChecks.length === DELIVERY_QA_CHECKS.length;
    const generatedAtIso = new Date().toISOString();

    const canonical = JSON.stringify({
      schema: "toonstudio.delivery-qa-receipt/1",
      seriesTitle: plan.seriesTitle,
      episodeNumber: plan.nextEpisodeNumber,
      platformTarget: platform.id,
      alertLevel: plan.alertLevel,
      passedChecks,
      totalChecks: DELIVERY_QA_CHECKS.length,
      allChecksPassed,
      generatedAtIso,
    });
    const sha256Proof = await sha256Hex(canonical);

    const created: VerifiableDeliveryReceipt = {
      schema: "toonstudio.delivery-qa-receipt/1",
      seriesTitle: plan.seriesTitle,
      episodeNumber: plan.nextEpisodeNumber,
      platformTarget: platform.id,
      platformLabelKo: platform.labelKo,
      alertLevel: plan.alertLevel,
      passedChecks,
      totalChecks: DELIVERY_QA_CHECKS.length,
      allChecksPassed,
      generatedAtIso,
      sha256Proof,
    };
    setDeliveryReceipt(created);
    setNotice(
      `${plan.nextEpisodeNumber}화 SHA-256 납품 검수 영수증(${sha256Proof.slice(0, 12)}…)을 발급했어요.`,
    );
  };

  const handleDownloadReceipt = () => {
    if (!deliveryReceipt) return;
    const json = JSON.stringify(deliveryReceipt, null, 2);
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      try {
        const blob = new Blob([json], { type: "application/json;charset=utf-8" });
        const href = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = href;
        link.download = `delivery-receipt-ep${deliveryReceipt.episodeNumber}.json`;
        link.click();
        URL.revokeObjectURL(href);
      } catch {
        // 제한 환경에서는 상태 알림만 표시한다.
      }
    }
    setNotice(`delivery-receipt-ep${deliveryReceipt.episodeNumber}.json 파일을 내려받았어요.`);
  };

  const activePlatform =
    DELIVERY_PLATFORMS.find((item) => item.id === platformTarget) ?? DELIVERY_PLATFORMS[0];

  return (
    <section
      data-testid="studio-serialization-ops-delivery-panel"
      aria-label="연재 병목 조기 경보 및 SHA-256 검증 납품 작업대"
      className="flex flex-col gap-5 rounded-2xl border border-line bg-card p-4 text-xs text-fg [word-break:keep-all] sm:p-5"
    >
      {/* 1. 연재 병목 조기 경보 & 14일 마감 버퍼 시뮬레이터 */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="size-4 shrink-0 text-accent" strokeWidth={1.5} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-fg">
              연재 병목 조기 경보 &amp; 14일 마감 버퍼 시뮬레이터
            </h3>
          </div>
          <span
            data-testid="serialization-alert-badge"
            data-alert-level={plan.alertLevel}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${alertToneClass(plan.alertLevel)}`}
          >
            {plan.alertLevel === "green" ? (
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            {plan.alertLabelKo} ({plan.alertLevel.toUpperCase()})
          </span>
        </div>

        <p
          data-testid="serialization-alert-headline"
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium leading-5 ${alertToneClass(plan.alertLevel)}`}
        >
          {plan.alertHeadlineKo}
        </p>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            작품명
            <input
              type="text"
              value={seriesTitle}
              onChange={(e) => setSeriesTitle(e.target.value)}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            다음 마감 회차
            <input
              type="number"
              min={1}
              value={nextEpisodeNumber}
              onChange={(e) => setNextEpisodeNumber(Math.max(1, Number(e.target.value) || 1))}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            현재 완료 컷 / 목표 {cutsPerEpisode}컷
            <input
              type="number"
              aria-label="현재 완료 컷 수"
              min={0}
              max={cutsPerEpisode}
              value={completedCuts}
              onChange={(e) =>
                setCompletedCuts(Math.min(cutsPerEpisode, Math.max(0, Number(e.target.value) || 0)))
              }
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            회당 목표 컷 수
            <input
              type="number"
              min={20}
              max={150}
              value={cutsPerEpisode}
              onChange={(e) => setCutsPerEpisode(Math.max(20, Number(e.target.value) || 20))}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            마감까지 남은 일수
            <input
              type="number"
              aria-label="마감까지 남은 일수"
              min={0}
              max={30}
              value={daysUntilDeadline}
              onChange={(e) => setDaysUntilDeadline(Math.max(0, Number(e.target.value) || 0))}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            예비 원고 비축 화수
            <input
              type="number"
              aria-label="예비 원고 비축 화수"
              min={0}
              max={12}
              step={0.5}
              value={stockpiledEpisodes}
              onChange={(e) => setStockpiledEpisodes(Math.max(0, Number(e.target.value) || 0))}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            최근 일평균 완료 컷
            <input
              type="number"
              aria-label="최근 일평균 완료 컷"
              min={0}
              max={40}
              value={dailyVelocityCuts}
              onChange={(e) => setDailyVelocityCuts(Math.max(0, Number(e.target.value) || 0))}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              일 작업(h)
              <input
                type="number"
                min={2}
                max={16}
                value={dailyWorkHours}
                onChange={(e) => setDailyWorkHours(Math.max(2, Number(e.target.value) || 2))}
                className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs tabular-nums text-fg sm:min-h-9"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              주 휴식일
              <input
                type="number"
                min={0}
                max={3}
                value={weeklyRestDays}
                onChange={(e) => setWeeklyRestDays(Math.min(3, Math.max(0, Number(e.target.value) || 0)))}
                className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs tabular-nums text-fg sm:min-h-9"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-panel p-3">
            <span className="text-[11px] text-fg-3">이번 회차 남은 컷</span>
            <strong className="mt-1 block text-base font-bold tabular-nums text-fg">
              {plan.buffer.remainingCutsForNextDeadline}컷
            </strong>
          </div>
          <div className="rounded-lg border border-line bg-panel p-3">
            <span className="text-[11px] text-fg-3">예비 비축 버퍼</span>
            <strong className="mt-1 block text-base font-bold tabular-nums text-fg">
              {plan.buffer.stockpiledBufferDays}일
            </strong>
          </div>
          <div className="rounded-lg border border-line bg-panel p-3">
            <span className="text-[11px] text-fg-3">마감 여유 일수</span>
            <strong className="mt-1 block text-base font-bold tabular-nums text-fg">
              {plan.buffer.projectedSlackDays === null ? "산출 불가" : `${plan.buffer.projectedSlackDays}일`}
            </strong>
          </div>
          <div className="rounded-lg border border-line bg-panel p-3">
            <span className="text-[11px] text-fg-3">14일 부족 컷</span>
            <strong className="mt-1 block text-base font-bold tabular-nums text-fg">
              {plan.buffer.twoWeekHorizonDeficitCuts}컷
            </strong>
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                <Gauge className="size-3.5 text-accent" aria-hidden="true" />
                어시스턴트 공정별 진척·병목 점검 (진척 {plan.velocity.assistantProgressPct}%)
              </h4>
            </div>
            <ul data-testid="serialization-assistant-bottlenecks" className="space-y-1.5">
              {assistantTasks.map((task) => {
                const bottleneck = plan.assistantBottlenecks.find((item) => item.taskId === task.id);
                return (
                  <li
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-fg">{task.memberName}</span>
                      <span className="ml-2 tabular-nums text-[11px] text-fg-3">
                        {task.completedCuts}/{task.assignedCuts}컷 · 예상 {task.expectedFinishDays}일
                      </span>
                      {bottleneck ? (
                        <p className="mt-0.5 text-[11px] text-warn">{bottleneck.reasonKo}</p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      data-testid={`assistant-block-toggle-${task.id}`}
                      aria-pressed={Boolean(task.blocked)}
                      onClick={() => toggleAssistantBlocked(task.id)}
                      className={`min-h-11 rounded-md border px-2.5 text-[11px] font-medium sm:min-h-8 ${
                        task.blocked
                          ? "border-bad/45 bg-bad/10 text-bad"
                          : "border-line bg-panel text-fg-2 hover:text-fg"
                      }`}
                    >
                      {task.blocked ? "선행 차단 해제" : "차단 시뮬레이션"}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-1 border-t border-line pt-2">
              <p className="text-[11px] font-semibold text-fg-2">
                권장 주간 컷 할당 (주 {plan.recommendation.recommendedWeeklyCuts}컷 · 일 {plan.recommendation.recommendedDailyCuts}컷)
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {plan.recommendation.stageAllocations.map((stage) => (
                  <span
                    key={stage.role}
                    className="rounded-md border border-line bg-card px-2 py-1 text-[11px] tabular-nums text-fg-2"
                  >
                    {stage.labelKo} {stage.cutsPerWeek}컷 ({stage.sharePct}%)
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div
            data-testid="serialization-notice-draft"
            className="flex flex-col justify-between gap-2.5 rounded-xl border border-line bg-panel p-3"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-fg">{plan.noticeDraft.title}</h4>
                <button
                  type="button"
                  data-testid="copy-serialization-notice-btn"
                  onClick={() =>
                    void handleCopyText(
                      `${plan.noticeDraft.title}\n\n${plan.noticeDraft.body}`,
                      "연재·완충 공지 초안",
                    )
                  }
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-[11px] font-medium text-fg-2 hover:text-fg sm:min-h-8"
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  공지 초안 복사
                </button>
              </div>
              <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-line bg-card p-2.5 font-sans text-[11px] leading-[1.55] text-fg-2">
                {plan.noticeDraft.body}
              </pre>
            </div>
            <p className="text-[11px] text-fg-3">{plan.noticeDraft.suggestedActionKo}</p>
          </div>
        </div>
      </div>

      {/* 2. SHA-256 검증 납품·검수 체크리스트 */}
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 className="size-4 shrink-0 text-accent" strokeWidth={1.5} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-fg">
              SHA-256 검증 납품·검수 체크리스트 (Verifiable Delivery QA)
            </h3>
          </div>
          <span className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] tabular-nums text-fg-2">
            <ShieldCheck className="size-3.5 text-good" aria-hidden="true" />
            검수 통과 {checkedQaIds.length}/{DELIVERY_QA_CHECKS.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="납품 대상 플랫폼 규격">
          {DELIVERY_PLATFORMS.map((platform) => (
            <button
              key={platform.id}
              type="button"
              aria-pressed={platformTarget === platform.id}
              onClick={() => setPlatformTarget(platform.id)}
              className={`min-h-11 rounded-lg border px-3 text-xs font-medium sm:min-h-8 ${
                platformTarget === platform.id
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:text-fg"
              }`}
            >
              {platform.labelKo}
            </button>
          ))}
          <span className="text-[11px] text-fg-3">{activePlatform.sliceRuleKo}</span>
        </div>

        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {DELIVERY_QA_CHECKS.map((check) => {
            const checked = checkedQaIds.includes(check.id);
            return (
              <li key={check.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleQaItem(check.id)}
                    className="size-4 accent-accent"
                  />
                  <span>{check.labelKo}</span>
                </label>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="delivery-generate-receipt-btn"
            onClick={() => void handleGenerateDeliveryReceipt()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent hover:opacity-90 sm:min-h-9"
          >
            <FileCheck2 className="size-3.5" aria-hidden="true" />
            SHA-256 납품 검수 영수증 발급
          </button>
          {deliveryReceipt ? (
            <>
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(JSON.stringify(deliveryReceipt, null, 2), "SHA-256 납품 영수증 JSON")
                }
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 hover:text-fg sm:min-h-9"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                JSON 복사
              </button>
              <button
                type="button"
                onClick={handleDownloadReceipt}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 hover:text-fg sm:min-h-9"
              >
                <Download className="size-3.5" aria-hidden="true" />
                JSON 내려받기
              </button>
            </>
          ) : null}
        </div>

        {deliveryReceipt ? (
          <div
            data-testid="delivery-receipt-output"
            className={`rounded-xl border p-3 text-[11px] ${
              deliveryReceipt.allChecksPassed
                ? "border-good/35 bg-good/10 text-fg"
                : "border-warn/35 bg-warn/10 text-fg"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              <span>
                {deliveryReceipt.seriesTitle} {deliveryReceipt.episodeNumber}화 · {deliveryReceipt.platformLabelKo}
              </span>
              <span className="tabular-nums">
                {deliveryReceipt.allChecksPassed
                  ? "모든 검수 통과 (납품 준비 완료)"
                  : `미충족 항목 존재 (${deliveryReceipt.passedChecks.length}/${deliveryReceipt.totalChecks})`}
              </span>
            </div>
            <p className="mt-1.5 break-all font-mono text-[10px] text-fg-2">
              SHA-256: {deliveryReceipt.sha256Proof}
            </p>
          </div>
        ) : null}
      </div>

      {/* 3. 글로벌 연재 페이싱 & 장르 트렌드 참고 (공개 벤치마크 기준 · 참고 기준치) */}
      <div className="flex flex-col gap-2.5 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <TrendingUp className="size-3.5 text-accent" aria-hidden="true" />
            글로벌 연재 페이싱 &amp; 장르 참고 (공개 벤치마크 기준)
          </h4>
          <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-[10px] text-fg-3">
            참고 기준치 · 실시간 스크래핑 통계 아님
          </span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {PUBLIC_CADENCE_BENCHMARKS.map((row) => (
            <div key={row.genreKo} className="rounded-lg border border-line bg-panel p-3">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <strong className="text-xs font-semibold text-fg">{row.genreKo}</strong>
                <span className="rounded bg-card px-1.5 py-0.5 text-[10px] tabular-nums text-fg-2">
                  {row.cutsKo} · {row.cadenceKo}
                </span>
              </div>
              <p className="mt-1 text-[11px] font-medium text-accent">{row.bufferKo}</p>
              <p className="mt-0.5 text-[11px] leading-[1.45] text-fg-3">{row.noteKo}</p>
            </div>
          ))}
        </div>
      </div>

      {notice ? (
        <p role="status" className="text-xs font-medium text-good">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
