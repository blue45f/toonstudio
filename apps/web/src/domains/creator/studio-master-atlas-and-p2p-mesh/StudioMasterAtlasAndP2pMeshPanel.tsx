/**
 * ToonStudio 마스터 아틀라스(학습 곡선 0화) × P2P 엔진 v2 통합 Calm Atelier 패널.
 *
 * - 4개 WAI-ARIA 탭(로빙 tabIndex · Arrow/Home/End 포커스 이동 · hidden 마운트 패널)
 * - forced-colors: 평시 border 유지 + 활성 탭 Highlight 배경 + 포커스 시에만 Highlight 외곽선
 * - useSyncExternalStore + 구형 Safari addListener 폴백 기반 실시간 prefers-reduced-motion
 */

import {
  Box,
  CheckCircle2,
  Compass,
  Layers,
  MessageSquare,
  Network,
  PenTool,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

import {
  resolveAnchoredWorkspaceSnapshot,
  type AtlasProficiencyLevel,
  type CanvasSelectionTarget,
  type WorkflowStageId,
} from "./anchored-adaptivity-and-atlas-engine";
import {
  LEVEL1_STARTER_BEATS,
  STARTER_CAMERA_ANGLE_LABELS,
  createLevel1StarterCutState,
  evaluateLevel1StarterCut,
  recordLevel1Gesture,
  type Level1StarterCutState,
  type StarterCameraAngleId,
} from "./interactive-onboarding-and-skill-tree";
import { StudioMasterAtlasTabSection } from "./StudioMasterAtlasTabSection";
import { StudioP2pV2SecurityTab, StudioP2pV2SwarmTab } from "./StudioP2pMeshSection";

export type MasterAtlasTabId =
  | "level-1-cut"
  | "atlas-and-choices"
  | "p2p-swarm"
  | "p2p-security";

export interface StudioMasterAtlasAndP2pV2PanelProps {
  readonly initialTab?: MasterAtlasTabId;
}

interface TabItemSpec {
  readonly id: MasterAtlasTabId;
  readonly labelKo: string;
}

const TABS: readonly TabItemSpec[] = Object.freeze([
  { id: "level-1-cut", labelKo: "60초 레벨-1 컷" },
  { id: "atlas-and-choices", labelKo: "7단계 아틀라스 · 3지선다" },
  { id: "p2p-swarm", labelKo: "Merkle-RS 스웜 · 배압" },
  { id: "p2p-security", labelKo: "MLS E2EE · TURN · 메일박스" },
]);

const FOCUS_BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-[Highlight]";

type LegacyMediaQueryList = MediaQueryList & {
  readonly addListener?: (listener: (event: MediaQueryListEvent) => void) => void;
  readonly removeListener?: (listener: (event: MediaQueryListEvent) => void) => void;
};

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const queryList = window.matchMedia("(prefers-reduced-motion: reduce)") as LegacyMediaQueryList;
  const handler = () => {
    onStoreChange();
  };
  if (typeof queryList.addEventListener === "function") {
    queryList.addEventListener("change", handler);
    return () => {
      queryList.removeEventListener("change", handler);
    };
  }
  if (typeof queryList.addListener === "function") {
    queryList.addListener(handler);
    return () => {
      queryList.removeListener?.(handler);
    };
  }
  return () => {};
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
}

export function StudioMasterAtlasAndP2pV2Panel({
  initialTab = "level-1-cut",
}: StudioMasterAtlasAndP2pV2PanelProps) {
  const baseId = useId();
  const reducedMotion = usePrefersReducedMotion();
  const tabButtonRefs = useRef<Partial<Record<MasterAtlasTabId, HTMLButtonElement | null>>>({});

  const [activeTab, setActiveTab] = useState<MasterAtlasTabId>(initialTab);
  const [level1State, setLevel1State] = useState<Level1StarterCutState>(() =>
    createLevel1StarterCutState(),
  );
  const [dialogueDraft, setDialogueDraft] = useState<string>("오늘 밤, 이 골목에서 끝내자.");
  const [level1Feedback, setLevel1Feedback] = useState<string>(
    "팝업 안내 없이 바로 첫 선을 그어 60초 안에 첫 웹툰 1컷을 완성해 보세요.",
  );
  const [proficiency, setProficiency] = useState<AtlasProficiencyLevel>("beginner");
  const [selectionTarget, setSelectionTarget] = useState<CanvasSelectionTarget>("stroke");
  const [completedStages, setCompletedStages] = useState<readonly WorkflowStageId[]>([]);

  const level1Eval = useMemo(() => evaluateLevel1StarterCut(level1State), [level1State]);
  const anchoredSnapshot = useMemo(
    () => resolveAnchoredWorkspaceSnapshot({ proficiency, selectionTarget }),
    [proficiency, selectionTarget],
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const targetTab = TABS[nextIndex];
    if (!targetTab) return;
    setActiveTab(targetTab.id);
    tabButtonRefs.current[targetTab.id]?.focus();
  };

  const applyLevel1Stroke = () => {
    const result = recordLevel1Gesture(level1State, {
      kind: "draw-stroke",
      strokePointCount: 14,
      pathLengthPx: 148,
    });
    setLevel1State(result.nextState);
    setLevel1Feedback(result.feedbackKo);
  };

  const applyLevel1Dialogue = () => {
    const result = recordLevel1Gesture(level1State, {
      kind: "insert-dialogue",
      text: dialogueDraft,
    });
    setLevel1State(result.nextState);
    setLevel1Feedback(result.feedbackKo);
  };

  const applyLevel1Camera = (angleId: StarterCameraAngleId) => {
    const result = recordLevel1Gesture(level1State, {
      kind: "select-bg3d-angle",
      angleId,
    });
    setLevel1State(result.nextState);
    setLevel1Feedback(result.feedbackKo);
  };

  const applyLevel1Save = () => {
    const result = recordLevel1Gesture(level1State, {
      kind: "save-vertical-preview",
      cutLabel: "first-episode-cut",
    });
    setLevel1State(result.nextState);
    setLevel1Feedback(result.feedbackKo);
    if (result.accepted) {
      setCompletedStages((prev) =>
        prev.includes("stage-1-concept") ? prev : [...prev, "stage-1-concept"],
      );
    }
  };

  const resetLevel1 = () => {
    setLevel1State(createLevel1StarterCutState());
    setLevel1Feedback("레벨-1 스타터 컷을 처음 상태로 되돌렸습니다. 언제든 다시 그려 볼 수 있습니다.");
  };

  return (
    <section
      aria-label="ToonStudio 마스터 아틀라스 및 P2P v2 워크스페이스"
      data-reduced-motion={reducedMotion ? "true" : "false"}
      className="mx-auto w-full max-w-5xl rounded-2xl border border-line bg-canvas p-4 text-fg"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-base font-bold text-fg [word-break:keep-all]">
            <Compass className="size-5 text-accent" aria-hidden="true" />
            ToonStudio 마스터 아틀라스 · P2P 엔진 v2
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            고정 7도구 앵커와 60초 첫 컷 체험으로 학습 장벽을 낮추고, Merkle-RS 스웜·MLS Epoch 키 회전·암호화 메일박스로 팀 협업을 보호합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-good bg-good-soft px-3 py-1 font-semibold tabular-nums text-good">
            강제 팝업 {level1Eval.forcedPopupCount}건
          </span>
          <span className="rounded-full border border-line bg-panel px-3 py-1 font-semibold tabular-nums text-fg-2">
            고정 앵커 오차 {anchoredSnapshot.invariantReport.maxCoordinateDriftPx}px
          </span>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="마스터 아틀라스 및 P2P v2 탭"
        className="mt-4 flex flex-wrap gap-2 rounded-2xl border border-line bg-panel p-2"
      >
        {TABS.map((tab, index) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabButtonRefs.current[tab.id] = node;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => {
                setActiveTab(tab.id);
              }}
              onKeyDown={(event) => {
                handleTabKeyDown(event, index);
              }}
              className={`${FOCUS_BUTTON_CLASS} flex-1 forced-colors:aria-selected:bg-[Highlight] forced-colors:aria-selected:text-[HighlightText] ${
                isActive
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
              }`}
            >
              {tab.id === "level-1-cut" ? <PenTool className="size-4" aria-hidden="true" /> : null}
              {tab.id === "atlas-and-choices" ? (
                <Layers className="size-4" aria-hidden="true" />
              ) : null}
              {tab.id === "p2p-swarm" ? <Network className="size-4" aria-hidden="true" /> : null}
              {tab.id === "p2p-security" ? (
                <ShieldCheck className="size-4" aria-hidden="true" />
              ) : null}
              <span>{tab.labelKo}</span>
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel-level-1-cut`}
        aria-labelledby={`${baseId}-tab-level-1-cut`}
        hidden={activeTab !== "level-1-cut"}
        className="mt-4 space-y-4"
      >
        <div className="rounded-2xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
                기승전결(起承轉結) 60초 첫 웹툰 1컷 만들기
              </h3>
              <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
                설명 팝업 대신 4가지 손동작을 직접 눌러 1분 안에 첫 컷을 저장합니다.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs tabular-nums">
              <span className="rounded-xl border border-line bg-panel px-3 py-2 font-semibold text-fg">
                진행 {level1Eval.completedBeatCount}/4 ({level1Eval.progressPercent}%)
              </span>
              <span className="rounded-xl border border-line bg-panel px-3 py-2 font-semibold text-fg-2">
                경과 {level1State.totalElapsedSeconds.toFixed(1)}초 / 60초
              </span>
              <button
                type="button"
                onClick={resetLevel1}
                className={`${FOCUS_BUTTON_CLASS} border-line-strong bg-raised text-fg`}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                초기화
              </button>
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="mt-3 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-xs text-fg [word-break:keep-all]"
          >
            {level1Feedback}
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {LEVEL1_STARTER_BEATS.map((beat) => {
              const record = level1State.beats[beat.id];
              return (
                <article
                  key={beat.id}
                  className={`rounded-2xl border p-3.5 ${
                    record.completed ? "border-good bg-good-soft" : "border-line bg-panel"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-fg [word-break:keep-all]">
                      {beat.kishotenketsuKo} · {beat.titleKo}
                    </span>
                    <span className="tabular-nums text-fg-2">
                      {record.completed ? "완료" : `${beat.budgetSeconds}초 목표`}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">{beat.actionPromptKo}</p>

                  {beat.id === "ki-first-stroke" ? (
                    <button
                      type="button"
                      disabled={level1State.completedLocked}
                      onClick={applyLevel1Stroke}
                      className={`${FOCUS_BUTTON_CLASS} mt-3 w-full border-accent bg-accent text-on-accent enabled:active:scale-[0.98] disabled:opacity-50`}
                    >
                      <PenTool className="size-4" aria-hidden="true" />
                      첫 선 긋기 실행 (148px)
                    </button>
                  ) : null}

                  {beat.id === "sho-dialogue-line" ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        type="text"
                        aria-label="레벨-1 말풍선 대사 입력"
                        disabled={level1State.completedLocked}
                        value={dialogueDraft}
                        onChange={(event) => {
                          setDialogueDraft(event.target.value);
                        }}
                        className="min-h-11 flex-1 rounded-xl border border-line bg-card px-3 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={level1State.completedLocked}
                        onClick={applyLevel1Dialogue}
                        className={`${FOCUS_BUTTON_CLASS} border-line-strong bg-raised text-fg hover:border-accent disabled:opacity-50`}
                      >
                        <MessageSquare className="size-4" aria-hidden="true" />
                        말풍선 올리기
                      </button>
                    </div>
                  ) : null}

                  {beat.id === "ten-bg3d-angle" ? (
                    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="3D 배경 카메라 앵글 선택">
                      {(Object.keys(STARTER_CAMERA_ANGLE_LABELS) as StarterCameraAngleId[]).map(
                        (angleId) => (
                          <button
                            key={angleId}
                            type="button"
                            disabled={level1State.completedLocked}
                            aria-pressed={level1State.selectedCameraAngle === angleId}
                            onClick={() => {
                              applyLevel1Camera(angleId);
                            }}
                            className={`${FOCUS_BUTTON_CLASS} disabled:opacity-50 ${
                              level1State.selectedCameraAngle === angleId
                                ? "border-accent bg-accent-soft text-accent"
                                : "border-line-strong bg-card text-fg"
                            }`}
                          >
                            <Box className="size-3.5" aria-hidden="true" />
                            {STARTER_CAMERA_ANGLE_LABELS[angleId]}
                          </button>
                        ),
                      )}
                    </div>
                  ) : null}

                  {beat.id === "ketsu-vertical-preview-save" ? (
                    <button
                      type="button"
                      disabled={level1State.completedLocked}
                      onClick={applyLevel1Save}
                      className={`${FOCUS_BUTTON_CLASS} mt-3 w-full border-good bg-card text-fg hover:border-accent disabled:opacity-50`}
                    >
                      <CheckCircle2 className="size-4 text-good" aria-hidden="true" />
                      세로 컷 미리보기 저장
                    </button>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel-atlas-and-choices`}
        aria-labelledby={`${baseId}-tab-atlas-and-choices`}
        hidden={activeTab !== "atlas-and-choices"}
        className="mt-4"
      >
        <StudioMasterAtlasTabSection
          completedStages={completedStages}
          proficiency={proficiency}
          selectionTarget={selectionTarget}
          onChangeProficiency={setProficiency}
          onChangeSelectionTarget={setSelectionTarget}
        />
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel-p2p-swarm`}
        aria-labelledby={`${baseId}-tab-p2p-swarm`}
        hidden={activeTab !== "p2p-swarm"}
        className="mt-4"
      >
        <StudioP2pV2SwarmTab reducedMotion={reducedMotion} />
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel-p2p-security`}
        aria-labelledby={`${baseId}-tab-p2p-security`}
        hidden={activeTab !== "p2p-security"}
        className="mt-4"
      >
        <StudioP2pV2SecurityTab reducedMotion={reducedMotion} />
      </div>
    </section>
  );
}
