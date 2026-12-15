import {
  AlertTriangle,
  Boxes,
  Camera,
  CheckCircle2,
  Clapperboard,
  Layers,
  Lock,
  LockOpen,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { studio2dHref } from "../project/workspace-route";
import {
  CameraAngleDiagramSvg,
  ShotTypeFrameSvg,
} from "../components/StudioShotAngleVisualGuide";
import type {
  StoryworldAnalysisResult,
  StoryworldCharacter,
  StoryworldProject,
  StoryworldScene,
} from "./studio-storyworld-causality";

export type PreRenderCameraFramingId =
  | "close-up"
  | "bust"
  | "full"
  | "low-angle"
  | "high-angle";

export interface StudioStoryPreRenderContiGateProps {
  readonly project: StoryworldProject;
  readonly result: StoryworldAnalysisResult;
  readonly workId: string | null;
  readonly remixSourceWorkId: string | null;
  readonly checkerLens?: string;
  readonly canonScope?: string;
  readonly onOpenSettings?: (kind: "character" | "fact" | "scene", id: string) => void;
}

interface FramingPresetSpec {
  readonly id: PreRenderCameraFramingId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly lensKo: string;
  readonly lensEn: string;
  readonly purposeKo: string;
  readonly purposeEn: string;
}

const CAMERA_FRAMING_PRESETS: readonly FramingPresetSpec[] = Object.freeze([
  {
    id: "close-up",
    labelKo: "클로즈업",
    labelEn: "Close-Up",
    lensKo: "85mm · 표정 집중",
    lensEn: "85mm · Expression Focus",
    purposeKo: "감정선과 대사 반응 강조",
    purposeEn: "Highlights emotional reaction and dialogue",
  },
  {
    id: "bust",
    labelKo: "바스트 샷",
    labelEn: "Bust Shot",
    lensKo: "50mm · 상반신",
    lensEn: "50mm · Upper Body",
    purposeKo: "대화 컷과 시선 교차 표준",
    purposeEn: "Balanced framing for dialogue and eye-line",
  },
  {
    id: "full",
    labelKo: "풀 샷",
    labelEn: "Full Shot",
    lensKo: "35mm · 전신·동선",
    lensEn: "35mm · Full Figure",
    purposeKo: "인물 자세와 공간 거리 확인",
    purposeEn: "Verifies full-body pose and spatial distance",
  },
  {
    id: "low-angle",
    labelKo: "로우 앵글",
    labelEn: "Low Angle",
    lensKo: "28mm · 하단 부각",
    lensEn: "28mm · Upward Tilt",
    purposeKo: "인물 위압감과 극적 등장 연출",
    purposeEn: "Emphasizes dramatic presence and scale",
  },
  {
    id: "high-angle",
    labelKo: "하이 앵글",
    labelEn: "High Angle",
    lensKo: "24mm · 상단 부감",
    lensEn: "24mm · Overhead View",
    purposeKo: "동선 조감과 공간 맥락 정리",
    purposeEn: "Surveys layout and situational context",
  },
]);

const MULTIPASS_CHANNELS: readonly { readonly id: string; readonly ko: string; readonly en: string }[] =
  Object.freeze([
    { id: "main-line", ko: "주선", en: "Main Line" },
    { id: "texture-line", ko: "질감선", en: "Texture Line" },
    { id: "tone", ko: "톤", en: "Tone" },
    { id: "shadow", ko: "그림자", en: "Shadow" },
    { id: "depth", ko: "깊이", en: "Depth" },
  ]);

const TRANSITION_CLASS =
  "transition-colors duration-150 motion-reduce:transition-none";

function resolveOrderedScenes(project: StoryworldProject): readonly StoryworldScene[] {
  const active = project.scenes.filter((scene) => scene.disabled !== true);
  const pool = active.length > 0 ? active : project.scenes;
  return [...pool].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

function resolveSceneCast(
  scene: StoryworldScene,
  characters: readonly StoryworldCharacter[],
): readonly StoryworldCharacter[] {
  const participantIds = scene.participantIds ?? [];
  if (participantIds.length === 0) return [];
  const byId = new Map(characters.map((character) => [character.id, character]));
  return participantIds
    .map((id) => byId.get(id))
    .filter((item): item is StoryworldCharacter => item !== undefined);
}

function buildCharacterTraitSummary(
  character: StoryworldCharacter,
  isKo: boolean,
): string {
  const parts: string[] = [];
  if (character.goal?.trim()) parts.push(character.goal.trim());
  if (character.tags && character.tags.length > 0) parts.push(character.tags.join(" · "));
  if (character.motion?.expressionNotes?.trim()) {
    parts.push(character.motion.expressionNotes.trim());
  }
  if (parts.length > 0) {
    return isKo ? `특징 · ${parts.join(" / ")}` : `Traits · ${parts.join(" / ")}`;
  }
  return isKo ? "특징 · 등록된 외형·연출 메모 없음" : "Traits · No trait notes recorded";
}

function summarizeSceneEmotion(scene: StoryworldScene, isKo: boolean): string {
  const beats = scene.emotionalBeats ?? [];
  if (beats.length === 0) {
    return isKo ? "감정 비트 미기록" : "No emotional beat logged";
  }
  const peak = beats.reduce((best, item) => (item.arousal > best.arousal ? item : best), beats[0]!);
  const tone = peak.valence >= 0.15
    ? (isKo ? "고양" : "Positive")
    : peak.valence <= -0.15
      ? (isKo ? "긴장·저하" : "Tense")
      : (isKo ? "중립" : "Neutral");
  return isKo
    ? `긴장도 ${Math.round(peak.arousal * 100)}% · 정서 ${tone}`
    : `Arousal ${Math.round(peak.arousal * 100)}% · Tone ${tone}`;
}

export function StudioStoryPreRenderContiGate({
  project,
  result,
  workId,
  remixSourceWorkId,
  checkerLens,
  canonScope,
  onOpenSettings,
}: StudioStoryPreRenderContiGateProps): ReactElement {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pick = (ko: string, en: string) => (isKo ? ko : en);

  const orderedScenes = useMemo(() => resolveOrderedScenes(project), [project]);
  const [selectedSceneId, setSelectedSceneId] = useState<string>(() => orderedScenes[0]?.id ?? "");
  const [framing, setFraming] = useState<PreRenderCameraFramingId>("bust");
  const [multipassEnabled, setMultipassEnabled] = useState(true);
  const [locationLockMap, setLocationLockMap] = useState<Record<string, boolean>>({});
  const [castLockMap, setCastLockMap] = useState<Record<string, boolean>>({});

  const selectedScene = useMemo(
    () => orderedScenes.find((scene) => scene.id === selectedSceneId) ?? orderedScenes[0] ?? null,
    [orderedScenes, selectedSceneId],
  );

  const selectedFramingSpec =
    CAMERA_FRAMING_PRESETS.find((item) => item.id === framing) ?? CAMERA_FRAMING_PRESETS[1]!;

  if (!selectedScene) {
    const fallbackCanvasHref = studio2dHref({
      workId,
      remixSourceWorkId,
      surface: "canvas",
      search: new URLSearchParams({ framing }),
    });
    return (
      <section
        data-testid="storyworld-prerender-conti-gate"
        data-own-control-size=""
        aria-label={pick("사전 콘티 · 렌더 검증 게이트", "Pre-Render Story & Conti Gate")}
        className="mt-5 rounded-2xl border border-line bg-card p-4 [word-break:keep-all]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-semibold text-accent">
              {pick("사전 콘티 · 렌더 검증 게이트", "PRE-RENDER STORY & CONTI GATE")}
            </p>
            <h2 className="mt-1 text-base font-semibold text-fg">
              {pick("장면 비트를 먼저 등록하면 사전 검증을 시작할 수 있어요", "Add scene beats to activate the pre-render gate")}
            </h2>
          </div>
          <Link
            href={fallbackCanvasHref}
            data-testid="storyworld-prerender-jump-canvas"
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-xl border border-accent bg-accent px-4 py-2 text-xs font-semibold text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              TRANSITION_CLASS,
            )}
          >
            <Clapperboard size={15} aria-hidden />
            <span>{pick("원고 캔버스 열기", "Open Canvas")}</span>
          </Link>
        </div>
      </section>
    );
  }

  const sceneCast = resolveSceneCast(selectedScene, project.characters);
  const sceneIssues = result.issues.filter((issue) => issue.sceneId === selectedScene.id);
  const blockingIssueCount = sceneIssues.filter((issue) => issue.severity === "error").length;
  const warningIssueCount = sceneIssues.filter((issue) => issue.severity === "warning").length;

  const hasLocation = Boolean(selectedScene.locationId?.trim());
  const locationLocked = locationLockMap[selectedScene.id] ?? hasLocation;

  const isCastLocked = (characterId: string): boolean => {
    const lockKey = `${selectedScene.id}:${characterId}`;
    return castLockMap[lockKey] ?? true;
  };
  const lockedCastCount = sceneCast.filter((character) => isCastLocked(character.id)).length;
  const allCastLocked = sceneCast.length === 0 || lockedCastCount === sceneCast.length;

  const assets = selectedScene.assets ?? [];
  const unverifiedAssetCount = assets.filter((asset) => asset.licenseStatus !== "cleared").length;
  const multipassReady =
    multipassEnabled
    && hasLocation
    && locationLocked
    && allCastLocked
    && unverifiedAssetCount === 0
    && blockingIssueCount === 0;

  const blockers: string[] = [];
  if (!hasLocation) blockers.push(pick("장소 미지정", "Location unassigned"));
  else if (!locationLocked) blockers.push(pick("장소 잠금 해제됨", "Location unlocked"));
  if (!allCastLocked) blockers.push(pick("출연 연속성 미잠금", "Cast continuity unlocked"));
  if (unverifiedAssetCount > 0) {
    blockers.push(pick(`권리 미확인 에셋 ${unverifiedAssetCount}건`, `${unverifiedAssetCount} asset license unverified`));
  }
  if (blockingIssueCount > 0) {
    blockers.push(pick(`장면 인과 오류 ${blockingIssueCount}건`, `${blockingIssueCount} causal error(s)`));
  }
  if (!multipassEnabled) {
    blockers.push(pick("6패스 분리 꺼짐", "6-pass separation off"));
  }

  const baseQuery = new URLSearchParams();
  baseQuery.set("scene", selectedScene.id);
  baseQuery.set("framing", framing);
  baseQuery.set("castLock", allCastLocked ? "1" : "0");
  baseQuery.set("locationLock", locationLocked ? "1" : "0");
  baseQuery.set("multipass", multipassEnabled ? "lt6" : "combined");
  if (selectedScene.locationId?.trim()) baseQuery.set("location", selectedScene.locationId.trim());
  if (selectedScene.episodeNumber !== undefined) baseQuery.set("episode", String(selectedScene.episodeNumber));
  if (checkerLens) baseQuery.set("lens", checkerLens);
  if (canonScope) baseQuery.set("scope", canonScope);

  const canvasHref = studio2dHref({
    workId,
    remixSourceWorkId,
    surface: "canvas",
    search: baseQuery,
  });

  const bg3dQuery = new URLSearchParams(baseQuery);
  bg3dQuery.set("stage", "shot");
  const bg3dHref = studio2dHref({
    workId,
    remixSourceWorkId,
    surface: "bg3d",
    search: bg3dQuery,
  });

  return (
    <section
      data-testid="storyworld-prerender-conti-gate"
      data-own-control-size=""
      aria-label={pick("사전 콘티 · 렌더 검증 게이트", "Pre-Render Story & Conti Gate")}
      className="mt-5 space-y-4 rounded-2xl border border-line bg-card p-4 [word-break:keep-all]"
    >
      {/* 상단 요약 + 멀티패스 분리 준비 배지 */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/60 pb-3">
        <div>
          <p className="font-mono text-xs font-semibold text-accent">
            {pick("사전 콘티 · 렌더 검증 게이트", "PRE-RENDER STORY & CONTI GATE")}
          </p>
          <h2 className="mt-1 text-base font-semibold text-fg">
            {pick(
              "AI 생성·3D 렌더 전 장면 비트 · 연속성 · 카메라 구도를 확정하세요",
              "Lock scene beats, cast continuity, and camera framing before heavy rendering",
            )}
          </h2>
          <p className="mt-1 text-xs leading-[1.6] text-fg-2">
            {pick(
              "장면별 설정과 다중 패스 분리 상태를 먼저 잠그고 원고 캔버스나 3D 배경 무대로 바로 이동해요.",
              "Verify continuity locks and 6-pass background/line readiness before jumping to Canvas or 3D Stage.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="storyworld-prerender-multipass-badge"
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums",
              multipassReady
                ? "border-good/40 bg-panel text-good"
                : "border-warn/40 bg-panel text-warn",
            )}
          >
            {multipassReady ? <CheckCircle2 size={15} aria-hidden /> : <AlertTriangle size={15} aria-hidden />}
            <span>
              {multipassReady
                ? pick("선화·배경 6패스 분리 준비됨", "6-Pass Line/BG Separation Ready")
                : pick("사전 점검 필요 · 확인 후 렌더 권장", "Pre-Render Check Needed")}
            </span>
          </span>

          <button
            type="button"
            data-testid="prerender-multipass-toggle"
            aria-pressed={multipassEnabled}
            onClick={() => setMultipassEnabled((prev) => !prev)}
            className={cn(
              "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              TRANSITION_CLASS,
              multipassEnabled
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Layers size={15} aria-hidden />
            <span>{pick("6패스 선화·배경 분리", "6-Pass Separation")}</span>
          </button>
        </div>
      </div>

      {/* 1. 장면 비트 선택 스트립 */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Clapperboard size={14} aria-hidden />
            <span>{pick("장면 비트 선택", "Scene Beat Review")}</span>
          </span>
          <span className="text-xs font-medium text-fg-2 tabular-nums">
            {pick(`총 ${orderedScenes.length}개 비트`, `${orderedScenes.length} beat(s)`)}
          </span>
        </div>
        <div
          role="group"
          aria-label={pick("사전 점검 장면 비트", "Pre-render scene beats")}
          className="flex flex-wrap gap-2"
        >
          {orderedScenes.map((scene) => {
            const active = scene.id === selectedScene.id;
            const errCount = result.issues.filter((i) => i.sceneId === scene.id && i.severity === "error").length;
            return (
              <button
                key={scene.id}
                type="button"
                data-testid={`prerender-beat-btn-${scene.id}`}
                aria-pressed={active}
                onClick={() => setSelectedSceneId(scene.id)}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  TRANSITION_CLASS,
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg hover:bg-raised",
                )}
              >
                <span>{pick(`씬 ${scene.order} · ${scene.title}`, `Scene ${scene.order} · ${scene.title}`)}</span>
                {errCount > 0 ? (
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-xs font-semibold",
                      active ? "bg-on-accent/20 text-on-accent" : "bg-raised text-bad",
                    )}
                  >
                    {pick(`오류 ${errCount}`, `${errCount} err`)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. 선택 장면 비트 상세 + 출연 특징·장소 연속성 잠금 */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg tabular-nums">
              {pick(`선택 비트: 씬 ${selectedScene.order} · ${selectedScene.title}`, `Selected Beat: Scene ${selectedScene.order} · ${selectedScene.title}`)}
            </span>
            {selectedScene.episodeNumber !== undefined ? (
              <span className="rounded-lg border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
                {pick(`${selectedScene.episodeNumber}화`, `Ep. ${selectedScene.episodeNumber}`)}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs leading-[1.6] text-fg-2">
            {selectedScene.description?.trim()
              ? selectedScene.description
              : summarizeSceneEmotion(selectedScene, isKo)}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-fg-2 tabular-nums">
            <span className="rounded-lg border border-line bg-card px-2 py-1">
              {pick(
                `인과 오류 ${blockingIssueCount} · 경고 ${warningIssueCount}`,
                `Errors ${blockingIssueCount} · Warnings ${warningIssueCount}`,
              )}
            </span>
            <span className="rounded-lg border border-line bg-card px-2 py-1">
              {pick(
                `선행 장면 ${selectedScene.dependsOnSceneIds?.length ?? 0}개`,
                `${selectedScene.dependsOnSceneIds?.length ?? 0} dependency`,
              )}
            </span>
            {onOpenSettings ? (
              <button
                type="button"
                data-testid="prerender-open-scene-settings"
                onClick={() => onOpenSettings("scene", selectedScene.id)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  TRANSITION_CLASS,
                )}
              >
                {pick("장면 설정 열기", "Inspect Scene")}
              </button>
            ) : null}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
              <Users size={14} aria-hidden />
              <span>{pick("출연 특징 · 장소 연속성 잠금", "Cast Trait & Location Continuity Lock")}</span>
            </span>
            <button
              type="button"
              data-testid="prerender-location-lock-toggle"
              aria-pressed={locationLocked}
              onClick={() =>
                setLocationLockMap((prev) => ({ ...prev, [selectedScene.id]: !locationLocked }))
              }
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                TRANSITION_CLASS,
                locationLocked
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <MapPin size={14} aria-hidden />
              {locationLocked ? <Lock size={13} aria-hidden /> : <LockOpen size={13} aria-hidden />}
              <span>
                {pick(
                  `장소 잠금: ${selectedScene.locationId ?? "미지정"}`,
                  `Location: ${selectedScene.locationId ?? "Unassigned"}`,
                )}
              </span>
            </button>
          </div>

          <div className="mt-2 space-y-1.5">
            {sceneCast.length === 0 ? (
              <p className="text-xs text-fg-2">
                {pick("이 장면에 배정된 출연 인물이 아직 없어요.", "No cast participants assigned to this scene yet.")}
              </p>
            ) : (
              sceneCast.map((character) => {
                const locked = isCastLocked(character.id);
                return (
                  <div
                    key={character.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-2.5 py-1.5"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-fg">
                        {pick(`출연 · ${character.name}`, `Cast · ${character.name}`)}
                      </span>
                      <span className="block truncate text-xs text-fg-2">
                        {buildCharacterTraitSummary(character, isKo)}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`prerender-cast-lock-${character.id}`}
                        aria-pressed={locked}
                        onClick={() =>
                          setCastLockMap((prev) => ({
                            ...prev,
                            [`${selectedScene.id}:${character.id}`]: !locked,
                          }))
                        }
                        className={cn(
                          "inline-flex min-h-11 min-w-11 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                          TRANSITION_CLASS,
                          locked
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-panel text-fg-2 hover:bg-raised",
                        )}
                      >
                        {locked ? <Lock size={13} aria-hidden /> : <LockOpen size={13} aria-hidden />}
                        <span>{locked ? pick("특징 잠금", "Locked") : pick("잠금 해제", "Unlocked")}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* 3. 카메라 프레이밍 프리셋 + 6패스 분리 채널 */}
      <div className="rounded-xl border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Camera size={14} aria-hidden />
            <span>{pick("카메라 프레이밍 프리셋", "Camera Framing Preset")}</span>
          </span>
          <span className="text-xs text-fg-2">
            {pick(
              `${selectedFramingSpec.lensKo} — ${selectedFramingSpec.purposeKo}`,
              `${selectedFramingSpec.lensEn} — ${selectedFramingSpec.purposeEn}`,
            )}
          </span>
        </div>
        <div
          role="group"
          aria-label={pick("카메라 프레이밍 프리셋 선택", "Camera framing presets")}
          className="mt-2 flex flex-wrap gap-2"
        >
          {CAMERA_FRAMING_PRESETS.map((preset) => {
            const active = framing === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`prerender-framing-${preset.id}`}
                aria-pressed={active}
                title={pick(preset.purposeKo, preset.purposeEn)}
                onClick={() => setFraming(preset.id)}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  TRANSITION_CLASS,
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:bg-raised",
                )}
              >
                {preset.id === "low-angle" || preset.id === "high-angle" ? (
                  <CameraAngleDiagramSvg
                    angleId={preset.id === "low-angle" ? "low" : "high"}
                    className="h-6 w-8 shrink-0"
                  />
                ) : (
                  <ShotTypeFrameSvg
                    shotId={preset.id === "close-up" ? "cu" : preset.id === "full" ? "ws" : "mcu"}
                    className="h-6 w-8 shrink-0"
                  />
                )}
                <span>{pick(preset.labelKo, preset.labelEn)}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5 text-xs text-fg-2">
          <span className="font-semibold text-fg">
            {pick("3D 분리 패스 구성:", "Multi-Pass Layers:")}
          </span>
          {MULTIPASS_CHANNELS.map((channel) => (
            <span
              key={channel.id}
              className="rounded-lg border border-line bg-card px-2 py-0.5 text-xs font-medium text-fg-2"
            >
              {pick(channel.ko, channel.en)}
            </span>
          ))}
        </div>
      </div>

      {/* 4. 사전 게이트 판정 및 /studio/canvas · /studio/bg3d 맥락 직행 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel p-3">
        <div className="min-w-0 flex-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <ShieldCheck size={14} aria-hidden />
            <span>
              {blockers.length === 0
                ? pick("사전 검증 통과 · 바로 캔버스 또는 3D 무대로 이동할 수 있어요", "Pre-render gate cleared · Ready for Canvas or 3D Stage")
                : pick(`AI 크레딧·고비용 렌더 전 확인: ${blockers.join(" · ")}`, `Check before spending credits: ${blockers.join(" · ")}`)}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-fg-2 tabular-nums">
            {pick(
              `출연 잠금 ${lockedCastCount}/${sceneCast.length} · 컷 구도 ${selectedFramingSpec.labelKo} · 패스 ${multipassEnabled ? "6패스 분리" : "단일 합본"}`,
              `Cast Lock ${lockedCastCount}/${sceneCast.length} · Framing ${selectedFramingSpec.labelEn} · Pass ${multipassEnabled ? "6-Pass" : "Combined"}`,
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={canvasHref}
            data-testid="storyworld-prerender-jump-canvas"
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-xl border border-accent bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              TRANSITION_CLASS,
            )}
          >
            <Clapperboard size={15} aria-hidden />
            <span>{pick("원고 캔버스로 이동", "Jump to Canvas")}</span>
          </Link>

          <Link
            href={bg3dHref}
            data-testid="storyworld-prerender-jump-bg3d"
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-4 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              TRANSITION_CLASS,
            )}
          >
            <Boxes size={15} aria-hidden />
            <span>{pick("3D 배경 무대로 이동", "Jump to 3D Stage")}</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
