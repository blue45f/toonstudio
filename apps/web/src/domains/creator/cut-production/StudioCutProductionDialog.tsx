import { type KeyboardEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { AUTO_BG_THEME_CATALOG, type AutoBgThemeId } from "../auto-bg-crowd/auto-bg-crowd-palettes";
import { useStudioModalSheet } from "../workspace/useStudioModalSheet";
import { STUDIO_Z_CLASS } from "../workspace/z-index";
import { CUT_FOREGROUND_FX_LABELS, CUT_FOREGROUND_FX_STYLES } from "./cut-foreground-fx-and-batch";
import { CUT_LIGHTING_LABELS, CUT_LIGHTING_MOODS, CUT_POSE_LABELS, CUT_POSE_PRESETS } from "./cut-production-types";
import { StudioCutProductionCharacterTab } from "./StudioCutProductionCharacterTab";
import { StudioCutProductionDirectorTab } from "./StudioCutProductionDirectorTab";
import { StudioCutProductionMannequinEditorTab } from "./StudioCutProductionMannequinEditorTab";
import { StudioCutProductionScriptStyleTab } from "./StudioCutProductionScriptStyleTab";
import { StudioCutProductionSerial3dTab } from "./StudioCutProductionSerial3dTab";
import { StudioCutProductionWorldviewTab } from "./StudioCutProductionWorldviewTab";
import { useStudioCutAllInOneStudioActions } from "./useStudioCutAllInOneStudioActions";
import { useStudioCutCharacterActions } from "./useStudioCutCharacterActions";
import { useStudioCutDirectorActions } from "./useStudioCutDirectorActions";
import { useStudioCutGlobalProActions } from "./useStudioCutGlobalProActions";
import { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";
import { useStudioCutProductionPipeline, type CutExecutionEngine, type StudioCutProductionModel } from "./useStudioCutProductionPipeline";
import { useStudioCutSerialBoardAndAgentActions } from "./useStudioCutSerialBoardAndAgentActions";
import { useStudioCutWorldviewActions } from "./useStudioCutWorldviewActions";

import type { StudioCutProductionTabId } from "./studio-cut-production-open";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;

export function StudioCutProductionDialog({
  model,
  initialTab = "cut",
  onClose,
}: {
  readonly model: StudioCutProductionModel;
  readonly initialTab?: StudioCutProductionTabId;
  readonly onClose: () => void;
}) {
  const titleId = useId();
  const rootRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  if (typeof document !== "undefined" && !rootRef.current) rootRef.current = document.body;
  const [wipePct, setWipePct] = useState(50);
  const pipe = useStudioCutProductionPipeline(model, initialTab);
  const studio = useStudioCutAllInOneStudioActions(model, pipe);
  const globalPro = useStudioCutGlobalProActions(model, pipe);
  const director = useStudioCutDirectorActions(model, pipe);
  const character = useStudioCutCharacterActions(model, pipe);
  const worldview = useStudioCutWorldviewActions(model, pipe);
  const storyFlow = useStudioCutNovelAndMotionBookActions(pipe, studio, worldview);
  const serialAgent = useStudioCutSerialBoardAndAgentActions(pipe, studio, worldview, storyFlow, director);
  useStudioModalSheet({ activeKey: titleId, dialogRef, rootRef, onDismiss: onClose });

  const cfLabel = pipe.cascade?.cloudflareRemaining != null
    ? pipe.cascade.cloudflareCap != null
      ? `오늘 ${pipe.cascade.cloudflareRemaining}/${pipe.cascade.cloudflareCap}회`
      : `오늘 ${pipe.cascade.cloudflareRemaining}회 남음`
    : pipe.freeImageQuota?.userRemaining != null
      ? `오늘 ${pipe.freeImageQuota.userRemaining}회 남음`
      : pipe.freeImageStatus?.configured ? "활성" : "확인 필요";

  const engineCards: readonly { id: CutExecutionEngine; title: string; badge: string }[] = [
    { id: "cloud-free", title: "무료 클라우드 한도 · 추가 과금 없음", badge: `공용 무료 풀 ${cfLabel}` },
    { id: "byok", title: "개인 API 키 (BYOK)", badge: pipe.hasByokImage ? "개인 이미지 API 키 연결됨" : "설정에서 키 등록" },
    { id: "local", title: "온디바이스 즉시 실행", badge: "₩0 · 오프라인" },
  ];

  const tabRefs = useRef<Partial<Record<StudioCutProductionTabId, HTMLButtonElement | null>>>({});
  const panelId = `${titleId}-panel`;
  const tabs: readonly { id: StudioCutProductionTabId; label: string }[] = [
    { id: "cut", label: "5단계 컷 작화" },
    { id: "script", label: "대본 · 소재 · 화풍" },
    { id: "mannequin", label: "3D 마네킹 · 보조" },
    { id: "director", label: "연출 · 특수효과" },
    { id: "character", label: "표정 · 포즈 · 연속성" },
    { id: "worldview", label: "세계관 · 변주 · 3D→2D" },
    { id: "serial3d", label: "연재 역자산화 · 3D 재촬영" },
  ];
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const curIdx = tabs.findIndex((t) => t.id === pipe.activeTab);
    const nextIdx = event.key === "Home"
      ? 0
      : event.key === "End"
        ? tabs.length - 1
        : (curIdx + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    const nextId = tabs[nextIdx]!.id;
    pipe.setActiveTab(nextId);
    tabRefs.current[nextId]?.focus();
  };

  return createPortal(
    <div className={`fixed inset-0 flex items-center justify-center bg-scrim/55 p-3 ${STUDIO_Z_CLASS.modal}`}>
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-studio-shortcut-boundary="true"
        data-studio-cut-production-dialog="true"
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col rounded-2xl border border-line bg-panel text-fg [word-break:keep-all]"
      >
        <header className="flex shrink-0 flex-col gap-2 border-b border-line px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-bold [text-wrap:balance]">5단계 컷 작화 · 연재 3D 재촬영</h2>
              <p className="text-xs text-fg-2 tabular-nums">{pipe.cutContext.sourceSummaryKo} · {studio.selectionContext.summaryKo}</p>
            </div>
            <button type="button" className={`${BTN} shrink-0`} onClick={onClose}>닫기</button>
          </div>
          <div role="tablist" aria-label="작화 작업 탭" className="flex flex-wrap gap-1.5 pb-0.5">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                ref={(el) => { tabRefs.current[tab.id] = el; }}
                id={`${titleId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={pipe.activeTab === tab.id}
                aria-controls={panelId}
                tabIndex={pipe.activeTab === tab.id ? 0 : -1}
                onKeyDown={handleTabKeyDown}
                className={`${pipe.activeTab === tab.id ? BTN_PRIMARY : BTN} shrink-0 whitespace-nowrap px-2.5 text-xs`}
                onClick={() => pipe.setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </header>

        <div id={panelId} role="tabpanel" aria-labelledby={`${titleId}-tab-${pipe.activeTab}`} tabIndex={0} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 focus-visible:outline-2 focus-visible:outline-accent">
          {pipe.errorMessage ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bad/40 bg-bad/10 p-3 text-xs text-fg">
              <span>{pipe.errorMessage}</span>
              {pipe.engine !== "local" ? (
                <button type="button" className={BTN} onClick={() => pipe.setEngine("local")}>온디바이스 레인으로 전환</button>
              ) : null}
            </div>
          ) : null}
          {pipe.statusMessage ? <p role="status" className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2">{pipe.statusMessage}</p> : null}

          {pipe.activeTab === "serial3d" ? (
            <StudioCutProductionSerial3dTab pipe={pipe} director={director} serialAgent={serialAgent} />
          ) : pipe.activeTab === "script" ? (
            <StudioCutProductionScriptStyleTab pipe={pipe} studio={studio} globalPro={globalPro} storyFlow={storyFlow} />
          ) : pipe.activeTab === "mannequin" ? (
            <StudioCutProductionMannequinEditorTab pipe={pipe} studio={studio} globalPro={globalPro} />
          ) : pipe.activeTab === "worldview" ? (
            <StudioCutProductionWorldviewTab pipe={pipe} worldview={worldview} storyFlow={storyFlow} />
          ) : pipe.activeTab === "character" ? (
            <StudioCutProductionCharacterTab pipe={pipe} character={character} />
          ) : pipe.activeTab === "director" ? (
            <StudioCutProductionDirectorTab pipe={pipe} director={director} />
          ) : (
            <div className="space-y-4">
              <div role="radiogroup" aria-label="실행 엔진 선택" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {engineCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    role="radio"
                    aria-checked={pipe.engine === card.id}
                    onClick={() => pipe.setEngine(card.id)}
                    className={`flex min-h-11 flex-col items-start rounded-xl border px-3 py-2 text-left transition-[border-color,background-color] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent ${pipe.engine === card.id ? "border-accent bg-accent/10" : "border-line bg-card hover:bg-raised"}`}
                  >
                    <span className="text-sm font-bold text-fg">{card.title}</span>
                    <span className="text-xs text-fg-2 tabular-nums">{card.badge}</span>
                  </button>
                ))}
              </div>

              {pipe.lockedDna || pipe.reshootGuideFrame ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs">
                  {pipe.lockedDna ? (
                    <span className="inline-flex items-center gap-2 font-semibold text-fg">
                      화풍 DNA 잠금: {pipe.lockedDna.labelKo}
                      <button type="button" className="min-h-11 min-w-11 rounded-md px-2 underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => pipe.setLockedDna(null)}>해제</button>
                    </span>
                  ) : null}
                  {pipe.reshootGuideFrame ? (
                    <span className="inline-flex items-center gap-2 font-semibold text-fg">
                      3D 밑그림·광원: {pipe.reshootGuideFrame.labelKo}
                      <button type="button" className="min-h-11 min-w-11 rounded-md px-2 underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => pipe.setReshootGuideFrame(null)}>해제</button>
                    </span>
                  ) : null}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="space-y-1 text-xs font-semibold text-fg-2">
                  <span>포즈 프리셋</span>
                  <select value={pipe.pose} className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg"
                    onChange={(e) => { const next = CUT_POSE_PRESETS.find((p) => p === e.target.value); if (next) pipe.setPose(next); }}>
                    {CUT_POSE_PRESETS.map((p) => <option key={p} value={p}>{CUT_POSE_LABELS[p]}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-fg-2">
                  <span>조명 무드</span>
                  <select value={pipe.mood} className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg"
                    onChange={(e) => { const next = CUT_LIGHTING_MOODS.find((m) => m === e.target.value); if (next) pipe.setMood(next); }}>
                    {CUT_LIGHTING_MOODS.map((m) => <option key={m} value={m}>{CUT_LIGHTING_LABELS[m]}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-fg-2">
                  <span>한국형 배경 테마</span>
                  <select value={pipe.bgTheme} className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg"
                    onChange={(e) => {
                      const next = AUTO_BG_THEME_CATALOG.find((item) => item.id === e.target.value);
                      if (next) pipe.setBgTheme(next.id as AutoBgThemeId);
                    }}>
                    {AUTO_BG_THEME_CATALOG.map((item) => <option key={item.id} value={item.id}>{item.labelKo}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-fg-2">
                  <span>01 전경 연출</span>
                  <select value={pipe.fxStyle} className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg"
                    onChange={(e) => { const next = CUT_FOREGROUND_FX_STYLES.find((s) => s === e.target.value); if (next) pipe.setFxStyle(next); }}>
                    {CUT_FOREGROUND_FX_STYLES.map((s) => <option key={s} value={s}>{CUT_FOREGROUND_FX_LABELS[s]}</option>)}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg">
                  <input type="checkbox" checked={pipe.autoMood} onChange={(e) => pipe.setAutoMood(e.target.checked)} className="size-4 accent-accent" />
                  대사 감정 키워드로 조명·전경 효과 자동 연동
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-fg-2 tabular-nums">
                  <span>선 굵기 {pipe.lineWidth.toFixed(1)}px</span>
                  <input type="range" min={0.8} max={4.5} step={0.1} value={pipe.lineWidth} className="min-h-11 w-28 accent-accent"
                    onChange={(e) => pipe.setLineWidth(Number(e.target.value))} />
                </label>
              </div>

              {pipe.engine !== "local" ? (
                <label className="block space-y-1 text-xs font-semibold text-fg-2">
                  <span>AI 연출 지시</span>
                  <input type="text" value={pipe.customPrompt} onChange={(e) => pipe.setCustomPrompt(e.target.value)}
                    className="min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg" />
                </label>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={pipe.busy} className={BTN_PRIMARY}
                  onClick={() => void pipe.runCutPipeline()}>
                  {pipe.busy ? "생성 중…" : "5단계 컷 작화 실행"}
                </button>
                <button type="button" disabled={pipe.busy || pipe.locked} className={BTN} onClick={pipe.runEpisodeBatch}>
                  전 컷 일괄 삽입
                </button>
                <button type="button" disabled={!pipe.output || pipe.locked} className={BTN} onClick={pipe.commitCurrentCutToCanvas}>
                  현재 컷 삽입
                </button>
                <button type="button" disabled={!pipe.output} className={BTN} onClick={pipe.downloadCutPsd}>
                  5폴더 PSD 내려받기
                </button>
              </div>

              {pipe.output ? (
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-line bg-card p-3 sm:grid-cols-[minmax(0,1fr)_240px]">
                  <div className="space-y-2">
                    <div className="relative mx-auto aspect-[3/4] max-h-80 w-full max-w-60 overflow-hidden rounded-lg border border-line bg-[#FAF8F3]">
                      <img src={pipe.output.afterPreviewUrl} alt="채색 완료 미리보기" className="absolute inset-0 size-full object-contain" />
                      <img src={pipe.output.beforePreviewUrl} alt="스케치 원본 미리보기" className="absolute inset-0 size-full object-contain"
                        style={{ clipPath: `inset(0 ${100 - wipePct}% 0 0)` }} />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-fg-2 tabular-nums">
                      <span>전후 비교 {wipePct}%</span>
                      <input type="range" min={0} max={100} value={wipePct} onChange={(e) => setWipePct(Number(e.target.value))}
                        className="min-h-11 flex-1 accent-accent" />
                    </label>
                  </div>
                  <div className="space-y-3 text-xs">
                    <p className="font-semibold text-fg">엔진: {pipe.output.usedModelLabel}</p>
                    {pipe.audit ? (
                      <div className="space-y-2 rounded-lg border border-line bg-panel p-2.5">
                        <p className="font-bold text-fg tabular-nums">{pipe.audit.summaryKo}</p>
                        {pipe.audit.issues.map((issue) => (
                          <p key={issue.code} className="text-fg-2">{issue.messageKo}</p>
                        ))}
                        <div className="flex flex-col gap-1.5">
                          <button type="button" className={BTN} disabled={pipe.busy} onClick={pipe.applyAutoFix}>1클릭 자동 보정</button>
                          <button type="button" className={BTN} disabled={pipe.busy} onClick={() => void pipe.runAiVisionCritique()}>AI 비전 검수 요청</button>
                        </div>
                      </div>
                    ) : null}
                    {pipe.critique ? (
                      <div className="space-y-1 rounded-lg border border-line bg-panel p-2.5">
                        <p className="font-semibold text-fg">{pipe.critique.summaryKo}</p>
                        {pipe.critique.suggestions.map((s, idx) => <p key={`${idx}-${s}`} className="text-fg-2">· {s}</p>)}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
