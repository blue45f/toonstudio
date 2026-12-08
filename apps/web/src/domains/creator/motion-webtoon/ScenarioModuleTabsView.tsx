import {
  CAMERA_FRAMING_RULES,
  CAMERA_LABELS_KO,
  MOOD_LABELS_KO,
  SCENARIO_GENRE_PRESETS,
  TIME_LABELS_KO,
  type CameraFramingRule,
  type ScenarioGenrePreset,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Film,
  Play,
  Plus,
  WandSparkles,
} from "lucide-react";
import type { JSX } from "react";
import { useId, useRef } from "react";

import { renderSceneStoryboardSvgDataUrl } from "./scenario-node-to-motion-bridge";

export type ScenarioModuleTabId = "project" | "writer" | "conti" | "director";

const GENRE_LABELS_KO: Readonly<Record<ScenarioGenrePreset, string>> = {
  "romance-fantasy": "로맨스 판타지",
  "modern-thriller": "현대 스릴러·누아르",
  "academy-action": "학원·이능력 액션",
  "historical-martial": "무협·시대극",
  "sf-mystery": "SF 미스터리",
};

interface ScenarioModuleTabsViewProps {
  readonly activeTab: ScenarioModuleTabId;
  readonly onChangeTab: (tab: ScenarioModuleTabId) => void;
  readonly graph: ScenarioNodeGraphDocument;
  readonly selectedSceneNumber: number;
  readonly contiImageOverrides: Readonly<Record<string, string>>;
  readonly shotVideoOverrides: Readonly<Record<string, string>>;
  readonly rawScenarioText: string;
  readonly onChangeRawScenarioText: (text: string) => void;
  readonly projectTitle: string;
  readonly onChangeProjectTitle: (title: string) => void;
  readonly genre: ScenarioGenrePreset;
  readonly onChangeGenre: (genre: ScenarioGenrePreset) => void;
  readonly synopsisInput: string;
  readonly onChangeSynopsisInput: (text: string) => void;
  readonly treatmentNote: string;
  readonly onAnalyzeSynopsis: () => void;
  readonly onRebuildGraphFromText: () => void;
  readonly onUploadScenarioFile: (file: File) => void;
  readonly toneProfiles: readonly ToneStyleProfile[];
  readonly selectedToneId: string;
  readonly onSelectToneId: (id: string) => void;
  readonly onUploadToneFile: (file: File) => void;
  readonly onDownloadActiveTone: () => void;
  readonly onBatchGenerateBeats: () => void;
  readonly onEditBeatProse: (sceneNumber: number, nextProse: string) => void;
  readonly cameraRule: CameraFramingRule;
  readonly onChangeCameraRule: (rule: CameraFramingRule) => void;
  readonly directingRuleKo: string;
  readonly onChangeDirectingRuleKo: (rule: string) => void;
  readonly comfyTarget: "comfyui-sdxl-controlnet" | "managed-t2i-backbone";
  readonly onChangeComfyTarget: (
    target: "comfyui-sdxl-controlnet" | "managed-t2i-backbone"
  ) => void;
  readonly onBatchGenerateConti: () => void;
  readonly onExportComfyJson: () => void;
  readonly onAddShotRetake: (shotId: string) => void;
  readonly onSelectShotRetake: (shotId: string, versionIndex: number) => void;
  readonly yieldMetrics: {
    readonly totalPlannedTakes: number;
    readonly adoptedPlans: number;
    readonly yieldPercent: number;
  };
  readonly onOpenInMotionTimeline: () => void;
}

const MODULE_TABS: readonly {
  readonly id: ScenarioModuleTabId;
  readonly label: string;
}[] = [
  { id: "project", label: "02 프로젝트 (워드·시놉시스)" },
  { id: "writer", label: "03 라이터 (.ton 문체·비트)" },
  { id: "conti", label: "04 콘티 (T2I·ComfyUI)" },
  { id: "director", label: "05 디렉터 (영상·리테이크 ◀/▶)" },
];

export function ScenarioModuleTabsView(
  props: ScenarioModuleTabsViewProps
): JSX.Element {
  const tabGroupId = useId();
  const tabButtons = useRef(new Map<string, HTMLButtonElement>());
  const scenarioFileRef = useRef<HTMLInputElement | null>(null);
  const toneFileRef = useRef<HTMLInputElement | null>(null);
  const activeScene =
    props.graph.scenes.find(
      (s) => s.sceneNumber === props.selectedSceneNumber
    ) ?? props.graph.scenes[0];

  return (
    <div className="space-y-4 break-keep">
      <div
        role="tablist"
        aria-label="시나리오 제작 파이프라인 모듈"
        className="grid grid-cols-2 gap-2 rounded-2xl bg-panel p-2 md:grid-cols-4"
      >
        {MODULE_TABS.map((tab) => {
          const active = props.activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${tabGroupId}-${tab.id}-tab`}
              aria-controls={`${tabGroupId}-${tab.id}-panel`}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              ref={(element) => {
                if (element) tabButtons.current.set(tab.id, element);
                else tabButtons.current.delete(tab.id);
              }}
              onKeyDown={(event) => {
                const position = MODULE_TABS.findIndex(
                  (item) => item.id === tab.id
                );
                const target =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                    ? MODULE_TABS.length - 1
                    : event.key === "ArrowRight"
                    ? (position + 1) % MODULE_TABS.length
                    : event.key === "ArrowLeft"
                    ? (position + MODULE_TABS.length - 1) % MODULE_TABS.length
                    : null;
                const next = target === null ? undefined : MODULE_TABS[target];
                if (!next) return;
                event.preventDefault();
                props.onChangeTab(next.id);
                tabButtons.current.get(next.id)?.focus();
              }}
              data-testid={`scenario-tab-${tab.id}`}
              onClick={() => props.onChangeTab(tab.id)}
              className={
                active
                  ? "min-h-11 flex-1 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "min-h-11 flex-1 rounded-xl bg-raised/70 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
              }
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {props.activeTab === "project" ? (
        <div
          role="tabpanel"
          id={`${tabGroupId}-project-panel`}
          aria-labelledby={`${tabGroupId}-project-tab`}
          tabIndex={0}
          data-testid="scenario-panel-project"
          className="grid gap-4 rounded-2xl bg-panel p-4 lg:grid-cols-2"
        >
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-fg">
              프로젝트 설정 및 규칙 기반 시놉시스 초안
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold text-fg-2">
                작품 제목
                <input
                  type="text"
                  maxLength={120}
                  value={props.projectTitle}
                  onChange={(e) => props.onChangeProjectTitle(e.target.value)}
                  className="min-h-11 rounded-xl bg-card px-3 py-2 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-fg-2">
                장르 프리셋
                <select
                  data-testid="scenario-genre-select"
                  value={props.genre}
                  onChange={(e) =>
                    props.onChangeGenre(e.target.value as ScenarioGenrePreset)
                  }
                  className="min-h-11 rounded-xl bg-card px-3 py-2 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                >
                  {SCENARIO_GENRE_PRESETS.map((g) => (
                    <option key={g} value={g}>
                      {GENRE_LABELS_KO[g]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              시놉시스 요약 입력
              <textarea
                data-testid="scenario-synopsis-input"
                rows={2}
                maxLength={20_000}
                value={props.synopsisInput}
                onChange={(e) => props.onChangeSynopsisInput(e.target.value)}
                placeholder="예: 주은은 중앙역 기록보관실에서 사라진 도윤의 마지막 콘티 필름을 추적한다."
                className="min-h-16 rounded-xl bg-card px-3 py-2 text-sm leading-6 text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>

            <button
              type="button"
              data-testid="scenario-analyze-synopsis-btn"
              onClick={props.onAnalyzeSynopsis}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 py-2 text-xs font-bold text-fg transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <WandSparkles
                size={14}
                className="text-accent"
                aria-hidden="true"
              />
              시놉시스로 트리트먼트·세계관 초안 만들기
            </button>

            <div className="space-y-1.5 rounded-xl bg-raised/70 p-3 text-xs leading-5 text-fg-2">
              <p>
                <strong className="text-fg">세계관:</strong>{" "}
                {props.graph.worldSetting}
              </p>
              {props.treatmentNote ? (
                <p data-testid="scenario-treatment-result">
                  <strong className="text-fg">트리트먼트:</strong>{" "}
                  {props.treatmentNote}
                </p>
              ) : null}
              <p className="tabular-nums">
                <strong className="text-fg">고정 인물 시드:</strong>{" "}
                {props.graph.characters
                  .map((c) => `${c.name}(#${c.consistencySeed})`)
                  .join(", ")}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg">
                워드(.docx)·텍스트 시나리오 업로드 → 자동 씬 분할
              </h3>
              <input
                ref={scenarioFileRef}
                data-testid="scenario-file-input"
                type="file"
                accept=".docx,.txt,.md"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) props.onUploadScenarioFile(file);
                  e.currentTarget.value = "";
                }}
              />
              <button
                type="button"
                data-testid="scenario-file-upload-btn"
                onClick={() => scenarioFileRef.current?.click()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 py-2 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <FileUp size={14} aria-hidden="true" />
                워드(.docx)·대본 파일 불러오기
              </button>
            </div>

            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              시나리오 원문 (S#1 / 씬 1 단위 자동 분할)
              <textarea
                data-testid="scenario-raw-textarea"
                rows={6}
                maxLength={250_000}
                value={props.rawScenarioText}
                onChange={(e) => props.onChangeRawScenarioText(e.target.value)}
                className="rounded-xl bg-card px-3 py-2 text-xs leading-6 text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>

            <button
              type="button"
              data-testid="scenario-rebuild-graph-btn"
              disabled={!props.rawScenarioText.trim()}
              onClick={props.onRebuildGraphFromText}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              시나리오를 노드 그래프로 변환
            </button>
            {!props.rawScenarioText.trim() ? (
              <p className="text-xs text-fg-3" aria-live="polite">
                시나리오 본문을 입력하거나 .docx 파일을 올리면 변환 버튼이
                켜져요.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {props.activeTab === "writer" ? (
        <div
          role="tabpanel"
          id={`${tabGroupId}-writer-panel`}
          aria-labelledby={`${tabGroupId}-writer-tab`}
          tabIndex={0}
          data-testid="scenario-panel-writer"
          className="space-y-4 rounded-2xl bg-panel p-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="grid min-w-[16rem] flex-1 gap-1 text-xs font-semibold text-fg-2">
              문체 파일(.ton) 선택
              <select
                data-testid="writer-tone-select"
                value={props.selectedToneId}
                onChange={(e) => props.onSelectToneId(e.target.value)}
                className="min-h-11 rounded-xl bg-card px-3 py-2 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              >
                {props.toneProfiles.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.labelKo}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-wrap gap-2">
              <input
                ref={toneFileRef}
                data-testid="writer-tone-file-input"
                type="file"
                accept=".ton"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) props.onUploadToneFile(file);
                  e.currentTarget.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => toneFileRef.current?.click()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3 py-2 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <FileUp size={14} aria-hidden="true" />
                .ton 불러오기
              </button>
              <button
                type="button"
                onClick={props.onDownloadActiveTone}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3 py-2 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Download size={14} aria-hidden="true" />
                .ton 내보내기
              </button>
              <button
                type="button"
                data-testid="writer-batch-generate-btn"
                onClick={props.onBatchGenerateBeats}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <WandSparkles size={14} aria-hidden="true" />
                전체 비트 순차 생성
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {props.graph.scenes.map((scene) => {
              const beat = scene.beats[0];
              return (
                <div
                  key={scene.id}
                  className="space-y-2 rounded-xl bg-raised/70 p-3"
                >
                  <p className="text-xs font-bold tabular-nums text-fg">
                    씬 #{scene.sceneNumber} 비트 · {scene.locationName}
                  </p>
                  <textarea
                    aria-label={`씬 ${scene.sceneNumber} 소설 비트 본문`}
                    data-testid={`writer-beat-prose-${scene.sceneNumber}`}
                    rows={5}
                    maxLength={64_000}
                    value={beat?.generatedProse ?? ""}
                    onChange={(e) =>
                      props.onEditBeatProse(scene.sceneNumber, e.target.value)
                    }
                    className="w-full rounded-xl bg-card p-2.5 text-xs leading-5 text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {props.activeTab === "conti" ? (
        <div
          role="tabpanel"
          id={`${tabGroupId}-conti-panel`}
          aria-labelledby={`${tabGroupId}-conti-tab`}
          tabIndex={0}
          data-testid="scenario-panel-conti"
          className="space-y-4 rounded-2xl bg-panel p-4"
        >
          <div className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              카메라 구도 규칙
              <select
                data-testid="conti-camera-select"
                value={props.cameraRule}
                onChange={(e) =>
                  props.onChangeCameraRule(e.target.value as CameraFramingRule)
                }
                className="min-h-11 rounded-xl bg-card px-3 py-2 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              >
                {CAMERA_FRAMING_RULES.map((rule) => (
                  <option key={rule} value={rule}>
                    {CAMERA_LABELS_KO[rule]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              연출 규칙 지시어
              <input
                type="text"
                maxLength={300}
                value={props.directingRuleKo}
                onChange={(e) => props.onChangeDirectingRuleKo(e.target.value)}
                className="min-h-11 rounded-xl bg-card px-3 py-2 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-fg-2">
              생성 백본 연동
              <select
                value={props.comfyTarget}
                onChange={(e) =>
                  props.onChangeComfyTarget(
                    e.target.value as
                      | "comfyui-sdxl-controlnet"
                      | "managed-t2i-backbone"
                  )
                }
                className="min-h-11 rounded-xl bg-card px-3 py-2 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              >
                <option value="comfyui-sdxl-controlnet">
                  ComfyUI (SDXL + ControlNet 워크플로)
                </option>
                <option value="managed-t2i-backbone">
                  스튜디오 내장 T2I 엔진
                </option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="conti-batch-generate-btn"
              onClick={props.onBatchGenerateConti}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <WandSparkles size={14} aria-hidden="true" />
              전체 컷 콘티 프롬프트 순차 생성
            </button>
            <button
              type="button"
              data-testid="conti-export-comfy-btn"
              onClick={props.onExportComfyJson}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 py-2 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Download size={14} aria-hidden="true" />
              ComfyUI 워크플로 JSON 내보내기
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {props.graph.scenes.map((scene) => {
              const cut = scene.cuts[0];
              const liveUrl = cut
                ? props.contiImageOverrides[cut.id]
                : undefined;
              const previewUrl =
                liveUrl ?? renderSceneStoryboardSvgDataUrl(props.graph, scene);
              return (
                <div
                  key={scene.id}
                  className="space-y-2 rounded-xl bg-raised/70 p-3"
                >
                  <img
                    data-testid={`conti-cut-preview-${scene.sceneNumber}`}
                    src={previewUrl}
                    alt={`씬 ${scene.sceneNumber} 콘티 미리보기`}
                    className="aspect-video w-full rounded-lg bg-card object-cover"
                  />
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-bold text-fg">
                      컷 #{scene.sceneNumber}{" "}
                      {liveUrl ? "· ComfyUI 실렌더링" : ""}
                    </span>
                    <span className="font-semibold text-good">
                      프롬프트·구도 계획
                    </span>
                  </div>
                  <p className="rounded-lg bg-card p-2 text-[11px] leading-4 text-fg-2">
                    {cut?.t2iPrompt}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {props.activeTab === "director" ? (
        <div
          role="tabpanel"
          id={`${tabGroupId}-director-panel`}
          aria-labelledby={`${tabGroupId}-director-tab`}
          tabIndex={0}
          data-testid="scenario-panel-director"
          className="space-y-4 rounded-2xl bg-panel p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-raised/80 px-4 py-3">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-fg">
                디렉터 샷 계획 · 리테이크(◀/▶) 비교
              </p>
              <p className="flex items-center gap-1.5 text-xs text-fg-2">
                <Film size={14} className="text-fg-2" aria-hidden="true" />
                {props.graph.ipCertificate.statementKo}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span
                data-testid="director-yield-badge"
                className="rounded-xl bg-card px-3 py-1.5 text-xs font-bold text-good"
              >
                계획 채택 비율 {props.yieldMetrics.yieldPercent}% (
                {props.yieldMetrics.adoptedPlans}/
                {props.yieldMetrics.totalPlannedTakes} 계획)
              </span>
              <button
                type="button"
                data-testid="director-open-motion-timeline-btn"
                onClick={props.onOpenInMotionTimeline}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Play size={14} aria-hidden="true" />
                모션 웹툰 타임라인으로 바로 열기
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {props.graph.scenes.map((scene) => {
              const shot = scene.shots[0];
              if (!shot) return null;
              const activeRetake =
                shot.retakes[shot.activeRetakeIndex] ?? shot.retakes[0];
              if (!activeRetake) return null;
              const liveVideoUrl =
                props.shotVideoOverrides[
                  `${shot.id}:r${activeRetake.versionIndex}`
                ];
              const canPrev = shot.activeRetakeIndex > 0;
              const canNext = shot.activeRetakeIndex < shot.retakes.length - 1;

              return (
                <div
                  key={shot.id}
                  data-testid={`director-shot-card-${scene.sceneNumber}`}
                  className={
                    activeScene?.sceneNumber === scene.sceneNumber
                      ? "space-y-2.5 rounded-xl bg-raised p-3.5 ring-2 ring-accent"
                      : "space-y-2.5 rounded-xl bg-raised/70 p-3.5"
                  }
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 font-bold text-fg">
                      <Film
                        size={13}
                        className="text-accent"
                        aria-hidden="true"
                      />
                      씬 #{scene.sceneNumber} 샷 ({shot.generationMode})
                    </span>
                    <span className="font-semibold tabular-nums text-fg-2">
                      {TIME_LABELS_KO[scene.timeOfDay]} ·{" "}
                      {MOOD_LABELS_KO[scene.mood]}
                    </span>
                  </div>

                  {liveVideoUrl ? (
                    <video
                      data-testid={`director-shot-video-${scene.sceneNumber}`}
                      src={liveVideoUrl}
                      controls
                      muted
                      playsInline
                      aria-label={`씬 ${scene.sceneNumber} 테이크 ${
                        activeRetake.versionIndex + 1
                      } 생성 영상`}
                      className="aspect-video w-full rounded-lg bg-card object-contain"
                    />
                  ) : null}
                  <p
                    data-testid={`director-shot-prompt-${scene.sceneNumber}`}
                    className="rounded-lg bg-card p-2.5 text-[11px] leading-4 text-fg-2"
                  >
                    {activeRetake.videoPrompt}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`씬 ${scene.sceneNumber} 이전 테이크`}
                        data-testid={`director-retake-prev-${scene.sceneNumber}`}
                        disabled={!canPrev}
                        onClick={() =>
                          props.onSelectShotRetake(
                            shot.id,
                            shot.activeRetakeIndex - 1
                          )
                        }
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-card text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <span
                        data-testid={`director-retake-indicator-${scene.sceneNumber}`}
                        className="px-2 text-xs font-bold text-fg"
                      >
                        테이크 {shot.activeRetakeIndex + 1} /{" "}
                        {shot.retakes.length}
                      </span>
                      <button
                        type="button"
                        aria-label={`씬 ${scene.sceneNumber} 다음 테이크`}
                        data-testid={`director-retake-next-${scene.sceneNumber}`}
                        disabled={!canNext}
                        onClick={() =>
                          props.onSelectShotRetake(
                            shot.id,
                            shot.activeRetakeIndex + 1
                          )
                        }
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-card text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      type="button"
                      data-testid={`director-retake-add-${scene.sceneNumber}`}
                      onClick={() => props.onAddShotRetake(shot.id)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-card px-3 py-1.5 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <Plus size={13} aria-hidden="true" />
                      리테이크 계획 추가
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
