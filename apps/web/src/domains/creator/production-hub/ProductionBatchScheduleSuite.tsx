import { CalendarPlus, Layers, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ScheduleCapacityTimelineSvg } from "./ProductionVisualCharts";
import {
  batchDeleteDeadlines,
  computeBatchEpisodeNumbers,
  deleteEpisodeWithOptionalPull,
  filterEpisodesByTreatment,
  generateBatchDeadlines,
  shiftDeadlinesCascade,
  type BatchDeadlineItem,
  type DeadlineShiftCascadeMode,
  type EpisodeCreationKind,
  type ManagedEpisodeEntry,
  type SpecialEpisodePlacement,
  type TimelineSlotQuickAddKind,
} from "./production-batch-schedule-model";
import { hubText } from "./production-hub-text";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";

const INITIAL_MANAGED_EPISODES: readonly ManagedEpisodeEntry[] = [
  {
    episodeId: "ep-1",
    episodeNumber: 1,
    title: "잿빛 성채의 서막",
    treatment: "주인공 카엘이 북부 요새에 부임하며 고대 봉인석을 발견한다.",
    isSpecial: false,
    referenceEpisodeId: null,
    placement: null,
  },
  {
    episodeId: "ep-special-1",
    episodeNumber: null,
    title: "세계관 설정집 · 북부 기사단 편",
    treatment: "특별 외전: 4대 기사단 문장과 마도 병기 설정 도감.",
    isSpecial: true,
    referenceEpisodeId: "ep-1",
    placement: "after",
  },
  {
    episodeId: "ep-2",
    episodeNumber: 2,
    title: "심야의 추격전",
    treatment: "봉인석을 노리는 그림자 길드 자객들과 지붕 위 추격전을 벌인다.",
    isSpecial: false,
    referenceEpisodeId: null,
    placement: null,
  },
  {
    episodeId: "ep-3",
    episodeNumber: 3,
    title: "지하 수로의 비밀",
    treatment: "수로 끝에서 잊힌 왕국의 벽화와 첫 번째 열쇠를 확보한다.",
    isSpecial: false,
    referenceEpisodeId: null,
    placement: null,
  },
];

const DEFAULT_PROCESS_KEYS = [
  { key: "storyboard", label: "콘티" },
  { key: "lineart", label: "선화" },
  { key: "coloring", label: "채색·음영" },
] as const;

export function ProductionBatchScheduleSuite() {
  const [episodes, setEpisodes] = useState<readonly ManagedEpisodeEntry[]>(INITIAL_MANAGED_EPISODES);
  const [treatmentQuery, setTreatmentQuery] = useState<string>("");

  // 단일 에피소드 추가(일반 / 특별)
  const [singleKind, setSingleKind] = useState<EpisodeCreationKind>("normal");
  const [singleTitle, setSingleTitle] = useState<string>("붉은 달의 맹세");
  const [singleTreatment, setSingleTreatment] = useState<string>("보름달 아래 기사단 서약식을 진행한다.");
  const [specialRefEpisodeId, setSpecialRefEpisodeId] = useState<string>("ep-2");
  const [specialPlacement, setSpecialPlacement] = useState<SpecialEpisodePlacement>("after");

  // 복수 에피소드 범위 추가
  const [batchStartNum, setBatchStartNum] = useState<number>(2);
  const [batchEndNum, setBatchEndNum] = useState<number>(6);
  const [pullSubsequentOnDelete, setPullSubsequentOnDelete] = useState<boolean>(true);

  // 타임라인 슬롯 퀵 추가 및 데드라인 일괄 관리
  const [quickAddKind, setQuickAddKind] = useState<TimelineSlotQuickAddKind>("deadline");
  const [startDateIso, setStartDateIso] = useState<string>("2026-10-26");
  const [intervalDays, setIntervalDays] = useState<number>(7);
  const [includeWeekends, setIncludeWeekends] = useState<boolean>(false);
  const [ignoreSpecialEpisodes, setIgnoreSpecialEpisodes] = useState<boolean>(true);
  const [overwriteExisting, setOverwriteExisting] = useState<boolean>(true);
  const [cascadeMode, setCascadeMode] = useState<DeadlineShiftCascadeMode>("cascade");

  const [deadlines, setDeadlines] = useState<readonly BatchDeadlineItem[]>(() =>
    generateBatchDeadlines({
      episodes: INITIAL_MANAGED_EPISODES,
      processKeys: DEFAULT_PROCESS_KEYS,
      startDateIso: "2026-10-26",
      intervalDays: 7,
      includeWeekends: false,
      ignoreSpecialEpisodes: true,
      overwriteExisting: true,
      existingDeadlines: [],
    }).mergedDeadlines,
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const batchModalRef = useRef<HTMLDialogElement | null>(null);

  // `closedby="any"` 미지원 환경용 light-dismiss 폴백
  useEffect(() => {
    const dialog = batchModalRef.current;
    if (!dialog) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const handleFallbackClick = (event: MouseEvent) => {
      const rect = dialog.getBoundingClientRect();
      const clickedOutside =
        event.clientY < rect.top
        || event.clientY > rect.bottom
        || event.clientX < rect.left
        || event.clientX > rect.right;
      if (clickedOutside && dialog.open) {
        dialog.close();
      }
    };
    dialog.addEventListener("click", handleFallbackClick);
    return () => dialog.removeEventListener("click", handleFallbackClick);
  }, []);

  const existingNormalNumbers = episodes
    .map((ep) => ep.episodeNumber)
    .filter((num): num is number => num !== null);

  const batchPreview = computeBatchEpisodeNumbers({
    startNumber: batchStartNum,
    endNumber: batchEndNum,
    existingNumbers: existingNormalNumbers,
  });

  const filteredEpisodes = filterEpisodesByTreatment(episodes, treatmentQuery);

  const handleAddSingleEpisode = () => {
    if (singleKind === "normal") {
      const nextNum = existingNormalNumbers.length > 0 ? Math.max(...existingNormalNumbers) + 1 : 1;
      setEpisodes((prev) => [
        ...prev,
        {
          episodeId: `ep-${nextNum}-${prev.length + 1}`,
          episodeNumber: nextNum,
          title: singleTitle.trim() || `${nextNum}화 신작`,
          treatment: singleTreatment.trim() || "트리트먼트 미작성",
          isSpecial: false,
          referenceEpisodeId: null,
          placement: null,
        },
      ]);
      setStatusMessage(`일반 회차 ${nextNum}화를 추가했어요.`);
      return;
    }

    const specialTitle = singleTitle.trim() || "특별 외전";
    setEpisodes((prev) => [
      ...prev,
      {
        episodeId: `ep-special-${prev.length + 1}`,
        episodeNumber: null,
        title: specialTitle,
        treatment: singleTreatment.trim() || "특별편 트리트먼트",
        isSpecial: true,
        referenceEpisodeId: specialRefEpisodeId,
        placement: specialPlacement,
      },
    ]);
    setStatusMessage(
      resolveJosa`특별 회차 '${specialTitle}'을(를) 기준 회차 ${specialPlacement === "before" ? "앞" : "뒤"}에 배치했어요.`,
    );
  };

  const handleAddBatchEpisodes = () => {
    if (batchPreview.createdNumbers.length === 0) {
      setStatusMessage("선택한 범위의 모든 일반 회차 번호가 이미 존재하여 건너뛰었어요.");
      return;
    }
    const createdEntries: ManagedEpisodeEntry[] = batchPreview.createdNumbers.map((num) => ({
      episodeId: `ep-batch-${num}`,
      episodeNumber: num,
      title: `${num}화 · 정규 연재 회차`,
      treatment: `${num}화 트리트먼트 초안`,
      isSpecial: false,
      referenceEpisodeId: null,
      placement: null,
    }));
    setEpisodes((prev) => [...prev, ...createdEntries]);
    setStatusMessage(
      `복수 회차 생성 완료: ${batchPreview.createdNumbers.join(", ")}화 추가 (중복 건너뜀: ${
        batchPreview.skippedNumbers.join(", ") || "없음"
      })`,
    );
  };

  const handleDeleteEpisode = (episodeId: string) => {
    setEpisodes((prev) => deleteEpisodeWithOptionalPull(prev, episodeId, pullSubsequentOnDelete));
    setStatusMessage(
      pullSubsequentOnDelete
        ? "회차를 삭제하고 뒤이은 일반 회차 번호를 -1씩 앞당겼어요."
        : "회차를 번호 변경 없이 삭제했어요.",
    );
  };

  const handleApplyBatchDeadlines = () => {
    const result = generateBatchDeadlines({
      episodes,
      processKeys: DEFAULT_PROCESS_KEYS,
      startDateIso,
      intervalDays,
      includeWeekends,
      ignoreSpecialEpisodes,
      overwriteExisting,
      existingDeadlines: deadlines,
    });
    setDeadlines(result.mergedDeadlines);
    setStatusMessage(
      `데드라인 일괄 생성·주기 반영: ${result.createdOrUpdated.length}건 생성/갱신 (기존 유지 ${result.skippedConflictCount}건)`,
    );
  };

  const handleShiftDeadline = (anchorId: string, deltaDays: number) => {
    setDeadlines((prev) =>
      shiftDeadlinesCascade({
        deadlines: prev,
        anchorId,
        deltaDays,
        mode: cascadeMode,
      }),
    );
    setStatusMessage(
      cascadeMode === "cascade"
        ? `선택한 데드라인 및 후속 회차 동일 공정 데드라인을 ${deltaDays > 0 ? `+${deltaDays}` : deltaDays}일 연쇄 이동했어요.`
        : `선택한 데드라인 1건만 ${deltaDays > 0 ? `+${deltaDays}` : deltaDays}일 이동했어요.`,
    );
  };

  const handleBatchDeleteDeadlines = () => {
    const result = batchDeleteDeadlines({
      deadlines,
      episodeIds: new Set(episodes.map((ep) => ep.episodeId)),
      processKeys: new Set(["coloring"]),
    });
    setDeadlines(result.remaining);
    setStatusMessage(`채색·음영 공정 데드라인 ${result.deletedCount}건을 일괄 삭제했어요.`);
  };

  return (
    <section
      aria-label={hubText("에피소드 복수 생성, 특별편, 회차 당기기 삭제, 데드라인 일괄 관리")}
      data-testid="production-batch-schedule-suite"
      className="grid gap-3 rounded-xl border border-line bg-card p-4 text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Layers className="size-4 text-accent" aria-hidden="true" />
            {hubText("에피소드 단일(일반/특별편)·복수 추가 & 데드라인 일괄 생성·연쇄 이동")}
          </strong>
          <p className="mt-0.5 text-xs text-fg-2">
            {hubText("중복 회차 번호 자동 건너뛰기, 삭제 시 기존 회차 당기기(-1), 주말·특별편 제외 데드라인 일괄 주기를 지원해요.")}
          </p>
        </div>

        <button
          type="button"
          data-testid="open-batch-deadline-modal-btn"
          onClick={() => batchModalRef.current?.showModal()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent [word-break:keep-all]"
        >
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          {hubText("데드라인 일괄 설정 모달 열기")}
        </button>
      </div>

      {/* 1. 단일 에피소드(일반/특별 회차) 및 복수 에피소드 추가 */}
      <div className="grid gap-2 rounded-lg border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-xs font-semibold">{hubText("단일 추가:")}</strong>
          <select
            aria-label={hubText("단일 에피소드 유형")}
            data-testid="single-episode-kind-select"
            value={singleKind}
            onChange={(e) => setSingleKind(e.target.value as EpisodeCreationKind)}
            className="min-h-11 rounded-md border border-line bg-card px-2 py-1 text-xs text-fg"
          >
            <option value="normal">{hubText("일반 회차 (마지막 번호 +1)")}</option>
            <option value="special">{hubText("특별 회차 (외전·휴재공지: 번호 미부여)")}</option>
          </select>

          <input
            type="text"
            aria-label={hubText("신규 회차 제목")}
            value={singleTitle}
            onChange={(e) => setSingleTitle(e.target.value)}
            placeholder={hubText("회차 제목")}
            className="min-h-11 w-40 rounded-md border border-line bg-card px-2 py-1 text-xs text-fg"
          />
          <input
            type="text"
            aria-label={hubText("신규 회차 트리트먼트")}
            value={singleTreatment}
            onChange={(e) => setSingleTreatment(e.target.value)}
            placeholder={hubText("트리트먼트(시놉시스)")}
            className="min-h-11 w-56 rounded-md border border-line bg-card px-2 py-1 text-xs text-fg"
          />

          {singleKind === "special" && (
            <>
              <select
                aria-label={hubText("특별 회차 기준 에피소드")}
                value={specialRefEpisodeId}
                onChange={(e) => setSpecialRefEpisodeId(e.target.value)}
                className="min-h-11 rounded-md border border-line bg-card px-2 py-1 text-xs text-fg"
              >
                {episodes.map((ep) => (
                  <option key={ep.episodeId} value={ep.episodeId}>
                    {formatI18nTemplate(hubText("기준: {v0} · {v1}"), { v0: ep.episodeNumber !== null ? formatI18nTemplate(hubText("{v0}화"), { v0: ep.episodeNumber }) : hubText("특별편"), v1: ep.title })}
                  </option>
                ))}
              </select>
              <select
                aria-label={hubText("특별 회차 배치 위치")}
                value={specialPlacement}
                onChange={(e) => setSpecialPlacement(e.target.value as SpecialEpisodePlacement)}
                className="min-h-11 rounded-md border border-line bg-card px-2 py-1 text-xs text-fg"
              >
                <option value="before">{hubText("앞에 배치")}</option>
                <option value="after">{hubText("뒤에 배치")}</option>
              </select>
            </>
          )}

          <button
            type="button"
            data-testid="add-single-episode-btn"
            onClick={handleAddSingleEpisode}
            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-accent bg-accent-soft px-3 py-1 text-xs font-medium text-accent [word-break:keep-all]"
          >
            <CalendarPlus className="size-3.5" aria-hidden="true" />
            {hubText("단일 회차 추가")}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-xs font-semibold">{hubText("복수 범위 추가:")}</strong>
          <label className="inline-flex items-center gap-1 text-xs">
            {hubText("시작 화:")}
            <input
              type="number"
              aria-label={hubText("복수 추가 시작 번호")}
              min={1}
              value={batchStartNum}
              onChange={(e) => setBatchStartNum(Number(e.target.value) || 1)}
              className="min-h-11 w-14 rounded-md border border-line bg-card px-1.5 py-0.5 text-xs text-fg"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-xs">
            {hubText("종료 화:")}
            <input
              type="number"
              aria-label={hubText("복수 추가 종료 번호")}
              min={1}
              value={batchEndNum}
              onChange={(e) => setBatchEndNum(Number(e.target.value) || 1)}
              className="min-h-11 w-14 rounded-md border border-line bg-card px-1.5 py-0.5 text-xs text-fg"
            />
          </label>
          <span data-testid="batch-episode-preview-readout" className="text-xs text-fg-2 tabular-nums">
            {hubText("생성 예정:")}{" "}<strong>{formatI18nTemplate(hubText("{v0}화"), { v0: batchPreview.createdNumbers.join(", ") || hubText("없음") })}</strong>{" "}{formatI18nTemplate(hubText("(기존 번호 자동 건너뜀: {v0})"), { v0: batchPreview.skippedNumbers.join(", ") || hubText("없음") })}
          </span>
          <button
            type="button"
            data-testid="add-batch-episodes-btn"
            onClick={handleAddBatchEpisodes}
            className="min-h-11 rounded-md border border-good/40 bg-good/10 px-3 py-1 text-xs font-medium text-good [word-break:keep-all]"
          >
            {hubText("복수 추가 실행")}
          </button>
        </div>
      </div>

      {/* 2. 트리트먼트 검색 및 회차 당기기 삭제 */}
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs">
              <Search className="size-3.5 text-fg-2" aria-hidden="true" />
              {hubText("트리트먼트·제목 검색:")}
              <input
                type="search"
                aria-label={hubText("트리트먼트 검색")}
                data-testid="treatment-search-input"
                value={treatmentQuery}
                onChange={(e) => setTreatmentQuery(e.target.value)}
                placeholder={hubText("시놉시스 키워드 검색 (예: 봉인석, 추격전)")}
                className="min-h-11 w-60 rounded-md border border-line bg-panel px-2 py-1 text-xs text-fg"
              />
            </label>
            <label className="min-h-11 inline-flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={pullSubsequentOnDelete}
                onChange={(e) => setPullSubsequentOnDelete(e.target.checked)}
              />
              {hubText("삭제하고 기존 회차 당기기 (뒤이은 일반 회차 번호 -1)")}
            </label>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-fg-2">{hubText("타임라인 빈 슬롯 퀵 추가 모드:")}</span>
            {(
              [
                { id: "schedule", label: "일정 추가" },
                { id: "milestone", label: "마일스톤 추가" },
                { id: "deadline", label: "데드라인 추가" },
              ] as const
            ).map((slotMode) => (
              <button
                key={slotMode.id}
                type="button"
                aria-pressed={quickAddKind === slotMode.id}
                onClick={() => setQuickAddKind(slotMode.id)}
                className={`min-h-11 rounded border px-2.5 py-1 text-xs [word-break:keep-all] ${
                  quickAddKind === slotMode.id
                    ? "border-accent bg-accent-soft font-semibold text-accent"
                    : "border-line bg-panel text-fg"
                }`}
              >
                {slotMode.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1.5">
          {filteredEpisodes.map((ep) => (
            <div
              key={ep.episodeId}
              data-testid={`managed-episode-row-${ep.episodeId}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs"
            >
              <div>
                <strong>{ep.episodeNumber !== null ? formatI18nTemplate(hubText("{v0}화"), { v0: ep.episodeNumber }) : hubText("[특별 회차]")}</strong>{" "}
                <span>{ep.title}</span> — <span className="text-fg-2">{ep.treatment}</span>
              </div>
              <button
                type="button"
                data-testid={`delete-episode-btn-${ep.episodeId}`}
                onClick={() => handleDeleteEpisode(ep.episodeId)}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded border border-bad/40 bg-bad/10 px-2.5 py-1 text-xs text-bad [word-break:keep-all]"
              >
                <Trash2 className="size-3" aria-hidden="true" />
                {pullSubsequentOnDelete ? hubText("삭제 + 번호 당기기") : hubText("단순 삭제")}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 3. 인라인 데드라인 연쇄 이동 및 일괄 제어 바 */}
      <div className="grid gap-2 rounded-lg border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-xs font-semibold tabular-nums">{formatI18nTemplate(hubText("데드라인 목록 ({v0}건)"), { v0: deadlines.length })}</strong>
            <select
              aria-label={hubText("데드라인 이동 시 연쇄 반영 모드")}
              data-testid="deadline-cascade-mode-select"
              value={cascadeMode}
              onChange={(e) => setCascadeMode(e.target.value as DeadlineShiftCascadeMode)}
              className="min-h-11 rounded border border-line bg-card px-2 py-1 text-xs text-fg"
            >
              <option value="cascade">{hubText("일괄 수정 (후속 회차 동일 공정 데드라인 연쇄 이동)")}</option>
              <option value="single">{hubText("해당 일정만 수정 (단일 이동)")}</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-testid="batch-generate-deadlines-inline-btn"
              onClick={handleApplyBatchDeadlines}
              className="min-h-11 rounded-md border border-accent bg-accent-soft px-3 py-1 text-xs font-medium text-accent [word-break:keep-all]"
            >
              {hubText("주기 데드라인 일괄 생성·갱신")}
            </button>
            <button
              type="button"
              data-testid="batch-delete-coloring-deadlines-btn"
              onClick={handleBatchDeleteDeadlines}
              className="min-h-11 rounded-md border border-bad/40 bg-bad/10 px-3 py-1 text-xs font-medium text-bad [word-break:keep-all]"
            >
              {hubText("채색 공정 데드라인 일괄 삭제")}
            </button>
          </div>
        </div>
        <ScheduleCapacityTimelineSvg
          items={deadlines.slice(0, 4).map((item, idx) => ({
            label: `${item.episodeLabel} ${item.processLabel}`,
            startRatio: idx * 0.16,
            spanRatio: 0.28,
            tone: item.processKey === "coloring" ? "warn" : "accent",
          }))}
        />

        <div className="flex flex-wrap gap-1.5">
          {deadlines.slice(0, 6).map((item) => (
            <div
              key={item.id}
              data-testid={`deadline-chip-${item.id}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-2 py-1 text-xs tabular-nums"
            >
              <span>
                {item.episodeLabel} · <strong>{item.processLabel}</strong>: {item.dueDateIso}
              </span>
              <button
                type="button"
                data-testid={`shift-deadline-plus2-${item.id}`}
                onClick={() => handleShiftDeadline(item.id, 2)}
                className="min-h-11 min-w-11 rounded border border-line bg-panel px-2 py-1 text-xs text-fg tabular-nums"
              >
                {hubText("+2일")}
              </button>
            </div>
          ))}
        </div>
      </div>

      {statusMessage && (
        <p data-testid="batch-schedule-status-message" className="text-xs font-medium text-good">
          {statusMessage}
        </p>
      )}

      {/* 데드라인 일괄 설정 모달 (`closedby="any"` + light-dismiss 폴백) */}
      <dialog
        ref={batchModalRef}
        {...({ closedby: "any" } as Record<string, string>)}
        aria-labelledby="batch-deadline-modal-title"
        data-testid="batch-deadline-generator-dialog"
        className="max-w-lg rounded-xl border border-line bg-card p-5 text-fg"
      >
        <div className="grid gap-2.5">
          <div className="flex items-center justify-between">
            <h3 id="batch-deadline-modal-title" className="text-sm font-semibold">
              {hubText("데드라인 일괄 추가 & 반복 주기 수정")}
            </h3>
            <button
              type="button"
              onClick={() => batchModalRef.current?.close()}
              className="min-h-11 rounded border border-line bg-panel px-3 py-1 text-xs text-fg [word-break:keep-all]"
            >
              {hubText("닫기")}
            </button>
          </div>

          <div className="grid gap-2 text-xs">
            <label className="flex items-center justify-between">
              {hubText("시작 기준일:")}
              <input
                type="date"
                className="min-h-11 rounded border border-line bg-panel px-2 py-1 text-xs text-fg"
                value={startDateIso}
                onChange={(e) => setStartDateIso(e.target.value)}
              />
            </label>

            <label className="flex items-center justify-between">
              {hubText("반복 주기 (일):")}
              <input
                type="number"
                className="min-h-11 rounded border border-line bg-panel px-2 py-1 text-xs text-fg"
                min={1}
                max={30}
                value={intervalDays}
                onChange={(e) => setIntervalDays(Number(e.target.value) || 7)}
              />
            </label>

            <label className="min-h-11 inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeWeekends}
                onChange={(e) => setIncludeWeekends(e.target.checked)}
              />
              {hubText("주말(토·일) 포함하여 계산")}
            </label>

            <label className="min-h-11 inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={ignoreSpecialEpisodes}
                onChange={(e) => setIgnoreSpecialEpisodes(e.target.checked)}
              />
              {hubText("특별 회차 무시 (정규 번호 회차에만 데드라인 배치)")}
            </label>

            <label className="min-h-11 inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
              />
              {hubText("기존 설정된 데드라인 덮어쓰기")}
            </label>
          </div>

          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                handleApplyBatchDeadlines();
                batchModalRef.current?.close();
              }}
              className="min-h-11 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent [word-break:keep-all]"
            >
              {hubText("데드라인 일괄 적용")}
            </button>
          </div>
        </div>
      </dialog>
    </section>
  );
}
