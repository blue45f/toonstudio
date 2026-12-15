import { useMemo, useRef, useState } from "react";
import { Layers, Compass, Sun, UserPlus, UserX, Wand2 } from "lucide-react";

import { KWEBTOON_ARCHETYPE_STAGE_BRIDGE, type KWebtoonArchetypeBridgeId } from "../scene-3d/dcc-rig-interop/kwebtoon-npr-ink-contract";
import {
  MAX_STAGE_CHARACTERS,
  MIN_STAGE_CHARACTERS,
  STAGE_BACKGROUND_SLOTS,
  STAGE_TIME_OF_DAY_LIST,
  WEBTOON_COMPOSITE_FRAMING_PRESETS,
  addStageCharacter,
  applyCompositeFramingPreset,
  applySmartAutoHarmonize,
  buildCompositeCutLayerPlan,
  createInitialStageCompositeState,
  formatStageOklch,
  generateStageCrowdExtras,
  getStageBackgroundSlot,
  getWebtoonCompositeFramingPreset,
  harmonizeStageLightingAndInk,
  projectStagePointToPreview,
  removeStageCharacter,
  setStageManualGroundOffset,
  switchStageBackground,
  updateStageCharacterSlot,
  type CompositeBakePassCode,
  type CompositeCutLayerPlan,
  type LtDepthAttenuationPresetId,
  type StageAspectRatioId,
  type StageBackgroundSlotId,
  type StageCompositeState,
  type StageCrowdDensityId,
  type StageTimeOfDayId,
} from "./stage-3d-bg-character-compositor";
import { Stage3dActionForeshorteningSection } from "./Stage3dActionForeshorteningSection";
import { LT_DEPTH_PRESET_LIST } from "../lt-convert/studio-lt-depth-attenuation";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface Studio3dBgCharacterCompositorPanelProps {
  readonly initialBackgroundId?: StageBackgroundSlotId;
  /** 연결된 호스트에 레이어 계획만 전달한다. 이 패널은 원고나 실제 렌더 결과를 쓰지 않는다. */
  readonly onBakeCompositeCut?: (plan: CompositeCutLayerPlan) => boolean | void | Promise<boolean | void>;
}

const ASPECT_OPTIONS: readonly { readonly id: StageAspectRatioId; readonly labelKo: string }[] =
  Object.freeze([
    { id: "9:16", labelKo: "9:16 세로 컷" },
    { id: "4:5", labelKo: "4:5 인스타·표지" },
    { id: "16:9", labelKo: "16:9 와이드 컷" },
  ]);

const CROWD_OPTIONS: readonly { readonly id: StageCrowdDensityId; readonly labelKo: string }[] =
  Object.freeze([
    { id: "none", labelKo: "없음 (0명)" },
    { id: "sparse", labelKo: "적게 (4명)" },
    { id: "medium", labelKo: "보통 (8명)" },
    { id: "bustling", labelKo: "붐빔 (14명)" },
  ]);

const FRAME_GUIDE_BOX: Readonly<Record<StageAspectRatioId, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>> =
  Object.freeze({
    "16:9": { x: 16, y: 14, w: 328, h: 184 },
    "4:5": { x: 96, y: 8, w: 168, h: 204 },
    "9:16": { x: 120, y: 6, w: 120, h: 208 },
  });

const CARD_CLS =
  "min-w-0 rounded-xl border border-line bg-panel p-2.5 text-fg [word-break:keep-all] [overflow-wrap:break-word]";
const SUBCARD_CLS =
  "min-w-0 rounded-lg border border-line bg-card p-2.5";
const BTN_CLS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

function pillClass(active: boolean): string {
  return active
    ? `${BTN_CLS} border-accent bg-accent text-[var(--color-on-accent,oklch(0.99_0.003_75))]`
    : `${BTN_CLS} border-line bg-panel text-fg hover:border-accent hover:bg-raised`;
}

export function Studio3dBgCharacterCompositorPanel({
  initialBackgroundId = "rofan-imperial-arch-chandelier",
  onBakeCompositeCut,
}: Studio3dBgCharacterCompositorPanelProps) {
  const t = useBilingual("studio-3d-layout-preview");
  const [state, setState] = useState<StageCompositeState>(() =>
    createInitialStageCompositeState(initialBackgroundId),
  );
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>("stage-char-1");
  const [notice, setNotice] = useState<{ state: StageCompositeState; message: string; failed?: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const pending = useRef(false);

  const background = useMemo(
    () => getStageBackgroundSlot(state.backgroundId),
    [state.backgroundId],
  );
  const framing = useMemo(
    () => getWebtoonCompositeFramingPreset(state.framingId),
    [state.framingId],
  );
  const harmony = useMemo(
    () =>
      harmonizeStageLightingAndInk({
        background,
        characters: state.characters,
        timeOfDay: state.timeOfDay,
        celPresetId: state.celPresetId,
        inkPx: state.inkPx,
        aspectRatio: state.aspectRatio,
      }),
    [background, state.characters, state.timeOfDay, state.celPresetId, state.inkPx, state.aspectRatio],
  );
  const crowdExtras = useMemo(
    () =>
      generateStageCrowdExtras({
        background,
        characters: state.characters,
        framingId: state.framingId,
        density: state.crowdDensity,
      }),
    [background, state.characters, state.framingId, state.crowdDensity],
  );
  const bakePlan = useMemo(
    () => buildCompositeCutLayerPlan({ state, harmony, crowdExtras }),
    [state, harmony, crowdExtras],
  );

  const activeCharacter =
    state.characters.find((c) => c.id === selectedCharacterId) ?? state.characters[0];
  const frameGuide = FRAME_GUIDE_BOX[state.aspectRatio];
  const inkStrokePx = Math.max(0.8, Math.min(3.2, harmony.inkContract.inkPx * 0.95));

  const handleSmartAutoHarmonize = () => {
    const next = applySmartAutoHarmonize(state);
    setState(next);
    setNotice({
      state: next,
      message: t("예시 인원수에 맞춰 구도와 조명을 조정했어요.", "Adjusted the sample framing and lighting for this cast."),
    });
  };

  const handleTogglePass = (passCode: CompositeBakePassCode) => {
    setState((prev) => ({
      ...prev,
      enabledPasses: {
        ...prev.enabledPasses,
        [passCode]: !prev.enabledPasses[passCode],
      },
    }));
  };

  const sendPlan = async () => {
    if (!onBakeCompositeCut || pending.current || !bakePlan.enabledCount) return;
    pending.current = true;
    setSending(true);
    setNotice(null);
    try {
      const result = await onBakeCompositeCut(bakePlan);
      if (result === false) setNotice({ state, failed: true, message: t("레이어 구성을 전달하지 못했어요. 다시 시도해 주세요.", "Couldn’t send the layer plan. Try again.") });
      else setNotice({ state, message: t("예시 레이어 구성을 전달했어요.", "Sent the sample layer plan.") });
    } catch {
      setNotice({ state, failed: true, message: t("레이어 구성을 전달하지 못했어요. 다시 시도해 주세요.", "Couldn’t send the layer plan. Try again.") });
    } finally {
      pending.current = false;
      setSending(false);
    }
  };

  return (
    <section
      className={`${CARD_CLS} flex flex-col gap-3`}
      aria-label={t("예시 장면 구도 미리보기", "Sample scene composition preview")}
      data-testid="studio-3d-bg-char-compositor-panel"
    >
      <header className="space-y-1.5">
        <h4 className="flex items-center gap-2 text-sm font-semibold">
          <Layers size={16} className="shrink-0 text-accent" aria-hidden />
          {t("예시 장면으로 구도 잡기", "Frame a sample scene")}
        </h4>
        <p className="text-xs leading-relaxed text-fg-2">
          {t(
            "예시 배경과 인물로 위치와 조명을 비교해요. 현재 3D 장면과 원고에는 반영되지 않아요.",
            "Compare positions and lighting with sample backgrounds and characters. Your 3D scene and page stay unchanged.",
          )}
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${pillClass(true)} flex-1`}
          onClick={handleSmartAutoHarmonize}
        >
          <Wand2 size={14} className="shrink-0" aria-hidden />
          {t("예시 구도·조명 맞추기", "Fit sample framing and lighting")}
        </button>
        {onBakeCompositeCut ? (
          <button type="button" className={pillClass(false)} disabled={sending || !bakePlan.enabledCount}
            aria-busy={sending} onClick={() => { void sendPlan(); }}>
            <Compass size={14} className="shrink-0" aria-hidden />
            {sending ? t("전달 중…", "Sending…") : t("레이어 구성 전달", "Send layer plan")}
          </button>
        ) : null}
      </div>

      {notice?.state === state ? (
        <p role={notice.failed ? "alert" : "status"}
          className={`rounded-lg bg-raised px-2.5 py-2 text-xs ${notice.failed ? "text-bad" : "text-fg"}`}>
          {notice.message}
        </p>
      ) : null}

      {/* ── 인터랙티브 SVG 스테이지 프리뷰 ─────────────────────────────────── */}
      <div className={`${SUBCARD_CLS} flex flex-col gap-2`}>
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-fg-2">
          <span className="font-medium text-fg [word-break:keep-all]">
            {framing.labelKo}
          </span>
          <span className="tabular-nums">
            {framing.focalLengthMm}mm · {state.aspectRatio} · 인물 {state.characters.length}명 · 군중 {crowdExtras.length}명
          </span>
        </div>

        <svg
          viewBox="0 0 360 220"
          role="img"
          aria-label={`${background.titleKo} · ${t("예시 인물", "Sample cast")} ${state.characters.length} · ${framing.labelKo}`}
          data-testid="stage-3d-compositor-preview"
          className="w-full rounded-lg border border-line bg-canvas"
        >
          {state.enabledPasses["10_BG_3D_LT"] ? (
            <g data-testid="preview-pass-10_BG_3D_LT">
              <rect x={0} y={0} width={360} height={84} fill={harmony.atmosphereOklchCss} fillOpacity={0.38} />
              <rect x={0} y={84} width={360} height={136} fill={harmony.floorBounceOklchCss} fillOpacity={0.28} />
              <line x1={0} y1={84} x2={360} y2={84} stroke="var(--color-fg-2)" strokeOpacity={0.65} strokeWidth={inkStrokePx * 0.75} />
              <path d="M180 84 0 193M180 84 80 220M180 84V220M180 84 280 220M180 84 360 193M0 105H360M0 135H360M0 180H360"
                fill="none" stroke="var(--color-fg-2)" strokeOpacity={0.18} strokeWidth={0.75} />
              {background.elevationZones.map((zone) => {
                const pt = projectStagePointToPreview(zone.centerX, zone.elevationY, zone.centerZ, background.footprintMeters);
                const rw = Math.max(36, zone.halfWidthX * 30 * pt.scale);
                const rh = Math.max(12, zone.halfDepthZ * 16 * pt.scale);
                return (
                  <rect
                    key={zone.id}
                    x={pt.cx - rw * 0.5}
                    y={pt.cy - rh * 0.4}
                    width={rw}
                    height={rh}
                    rx={4}
                    fill={formatStageOklch(background.floorBounceOklch, 0.52)}
                    stroke="var(--color-fg-2)"
                    strokeOpacity={0.7}
                    strokeWidth={inkStrokePx * 0.65}
                  />
                );
              })}
              {crowdExtras.map((extra) => {
                const pt = projectStagePointToPreview(extra.positionM[0], extra.positionM[1], extra.positionM[2], background.footprintMeters);
                const hPx = extra.heightM * 24 * pt.scale;
                return (
                  <ellipse
                    key={extra.id}
                    cx={pt.cx}
                    cy={pt.cy - hPx * 0.45}
                    rx={5.5 * pt.scale}
                    ry={hPx * 0.46}
                    fill={harmony.atmosphereOklchCss}
                    fillOpacity={extra.silhouetteOpacity}
                  />
                );
              })}
            </g>
          ) : null}

          {state.enabledPasses["40_CONTACT_SHADOW"] ? (
            <g data-testid="preview-pass-40_CONTACT_SHADOW">
              {harmony.contactShadows.map((shadow) => {
                const pt = projectStagePointToPreview(
                  shadow.anchorM[0] + shadow.offsetXM,
                  shadow.anchorM[1],
                  shadow.anchorM[2] + shadow.offsetZM,
                  background.footprintMeters,
                );
                return (
                  <ellipse
                    key={shadow.characterId}
                    cx={pt.cx}
                    cy={pt.cy}
                    rx={Math.max(12, shadow.ellipseRadiusXM * 46 * pt.scale)}
                    ry={Math.max(5, shadow.ellipseRadiusZM * 14 * pt.scale)}
                    fill={shadow.shadowOklchCss}
                  />
                );
              })}
            </g>
          ) : null}

          {[...state.characters].sort((a, b) => a.positionM[2] - b.positionM[2]).map((char) => {
            const footY = char.positionM[1] + char.footSoleLocalY;
            const pt = projectStagePointToPreview(char.positionM[0], footY, char.positionM[2], background.footprintMeters);
            const hPx = char.heightM * 36 * pt.scale;
            const wPx = char.shoulderRadiusM * 56 * pt.scale;
            const heads = KWEBTOON_ARCHETYPE_STAGE_BRIDGE.find((entry) => entry.archetypeId === char.archetypeId)?.headsTall ?? 7;
            const headR = hPx * 0.5 / heads;
            const rimX = pt.cx + (harmony.rimAzimuthDeg > 180 ? -wPx * 0.48 : wPx * 0.48);
            const isSelected = activeCharacter?.id === char.id;
            return (
              <g key={char.id} data-character-id={char.id}>
                {state.enabledPasses["30_CHAR_FLAT"] || state.enabledPasses["20_CHAR_LINEART"] ? (
                  <g
                    fill={state.enabledPasses["30_CHAR_FLAT"] ? formatStageOklch(char.accentOklch, 0.95) : "none"}
                    stroke={state.enabledPasses["20_CHAR_LINEART"] ? "var(--color-fg)" : "none"}
                    strokeWidth={inkStrokePx * 0.72} strokeLinejoin="round"
                  >
                    <path
                      d="M-3-85L-3-81 -11-78Q-14-77-14-70L-16-45 -13-44 -9-66 -7-57 -10-44 -7-5 -10-2 -10 0 -3 0 0-37 4 0 11 0 11-2 8-5 10-44 7-57 9-66 14-44 17-45 14-70Q14-77 11-78L3-81 3-85Z"
                      transform={`translate(${pt.cx} ${pt.cy}) scale(${wPx / 27} ${(hPx - 1.85 * headR) / 85})`}
                      vectorEffect="non-scaling-stroke"
                    />
                    <ellipse cx={pt.cx} cy={pt.cy - hPx + headR} rx={headR * 0.83} ry={headR} />
                  </g>
                ) : null}
                {state.enabledPasses["50_RIM_ATMOSPHERE"] ? (
                  <line
                    x1={rimX}
                    y1={pt.cy - hPx * 0.94}
                    x2={rimX}
                    y2={pt.cy - hPx * 0.08}
                    stroke={harmony.rimLightOklchCss}
                    strokeWidth={inkStrokePx * 1.15}
                    strokeLinecap="round"
                  />
                ) : null}
                {isSelected ? (
                  <ellipse cx={pt.cx} cy={pt.cy} rx={wPx * 0.8} ry={3} stroke="var(--color-accent)" strokeWidth={1.5} fill="none" />
                ) : null}
              </g>
            );
          })}

          {/* 카메라 화각 크롭 프레임 가이드 */}
          <rect
            x={frameGuide.x}
            y={frameGuide.y}
            width={frameGuide.w}
            height={frameGuide.h}
            rx={4}
            fill="none"
            stroke={harmony.keyLightOklchCss}
            strokeWidth={1.4}
            strokeDasharray="5 4"
          />
        </svg>

        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-line" style={{ backgroundColor: harmony.keyLightOklchCss }} aria-hidden />
            주광 {harmony.kelvin}K
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-line" style={{ backgroundColor: harmony.rimLightOklchCss }} aria-hidden />
            림라이트 {Math.round(harmony.rimIntensity * 100)}%
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-line" style={{ backgroundColor: harmony.floorBounceOklchCss }} aria-hidden />
            바닥 바운스 {Math.round(harmony.floorBounceStrength * 100)}%
          </span>
        </div>
      </div>

      {/* ── 필수 선택 ① 3D 배경 고르기 ─────────────────────────────────────── */}
      <div className={`${SUBCARD_CLS} flex flex-col gap-2`}>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-semibold [word-break:keep-all]">{t("① 예시 배경", "① Sample background")} ({STAGE_BACKGROUND_SLOTS.length})</span>
          <select
            aria-label="3D 배경 고르기"
            value={state.backgroundId}
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent"
            onChange={(event) => {
              const nextId = event.target.value as StageBackgroundSlotId;
              setState((prev) => switchStageBackground(prev, nextId));
            }}
          >
            <optgroup label={t("배경과 소품", "Scenes and props")}>
              {STAGE_BACKGROUND_SLOTS.filter((s) => s.sourceKind === "blender-hero-glb").map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.titleKo} · 단차 {slot.elevationZones.length}곳
                </option>
              ))}
            </optgroup>
            <optgroup label={t("웹툰 배경", "Webtoon backgrounds")}>
              {STAGE_BACKGROUND_SLOTS.filter((s) => s.sourceKind === "bg3d-rich-preset").map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.titleKo} · 단차 {slot.elevationZones.length}곳
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <p className="text-xs text-fg-2 [word-break:keep-all]">
          {background.genreKo} · {background.subtitleKo}
        </p>

        {/* 시간대 빠른 선택 */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="배경 시간대 조명 선택">
          <Sun size={13} className="text-fg-2" aria-hidden />
          {STAGE_TIME_OF_DAY_LIST.map((profile) => (
            <button
              key={profile.id}
              type="button"
              aria-pressed={state.timeOfDay === profile.id}
              className={pillClass(state.timeOfDay === profile.id)}
              onClick={() => setState((prev) => ({ ...prev, timeOfDay: profile.id as StageTimeOfDayId }))}
            >
              {profile.labelKo.split(" ")[0]}
            </button>
          ))}
        </div>
      </div>

      {/* ── 필수 선택 ② 캐릭터 배치 (1~3인) ────────────────────────────────── */}
      <div className={`${SUBCARD_CLS} flex flex-col gap-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-xs font-semibold [word-break:keep-all]">
            ② 캐릭터 배치 ({state.characters.length}/{MAX_STAGE_CHARACTERS}인)
          </strong>
          <button
            type="button"
            className={pillClass(false)}
            disabled={state.characters.length >= MAX_STAGE_CHARACTERS}
            onClick={() => {
              const next = addStageCharacter(state);
              setState(next);
              const added = next.characters.at(-1);
              if (added) setSelectedCharacterId(added.id);
            }}
          >
            <UserPlus size={14} aria-hidden />
            인물 추가
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {state.characters.map((char, idx) => (
            <div
              key={char.id}
              className={`flex flex-col gap-1.5 rounded-lg border p-2 ${
                activeCharacter?.id === char.id ? "border-accent bg-raised" : "border-line bg-panel"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <button
                  type="button"
                  className="min-h-11 rounded px-2 text-left text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]"
                  aria-pressed={activeCharacter?.id === char.id}
                  onClick={() => setSelectedCharacterId(char.id)}
                >
                  슬롯 {idx + 1} · {char.displayNameKo}
                </button>
                <button
                  type="button"
                  aria-label={`슬롯 ${idx + 1} 삭제`}
                  className={pillClass(false)}
                  disabled={state.characters.length <= MIN_STAGE_CHARACTERS}
                  onClick={() => setState((prev) => removeStageCharacter(prev, char.id))}
                >
                  <UserX size={14} aria-hidden />
                </button>
              </div>

              <label className="flex flex-col gap-1 text-xs text-fg-2">
                <span>슬롯 {idx + 1} 캐릭터 유형</span>
                <select
                  aria-label={`슬롯 ${idx + 1} 캐릭터 유형`}
                  value={char.archetypeId}
                  className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-xs text-fg"
                  onChange={(event) =>
                    setState((prev) =>
                      updateStageCharacterSlot(prev, char.id, {
                        archetypeId: event.target.value as KWebtoonArchetypeBridgeId,
                      }),
                    )
                  }
                >
                  {KWEBTOON_ARCHETYPE_STAGE_BRIDGE.map((item) => (
                    <option key={item.archetypeId} value={item.archetypeId}>
                      {item.shortLabelKo} ({item.genreKo} · {item.headsTall}등신)
                    </option>
                  ))}
                </select>
              </label>

              {activeCharacter?.id === char.id && ([0, 2] as const).map((axis) => {
                const extent = Math.max(1.2, background.footprintMeters[axis] * 0.44);
                const label = axis === 0 ? t("좌우 위치", "Left / right") : t("앞뒤 위치", "Depth");
                return (
                  <label key={axis} className="flex min-w-0 flex-col text-xs">
                    <span className="flex flex-wrap justify-between gap-1">
                      <span>{label}</span><span className="tabular-nums">{char.positionM[axis].toFixed(2)} m</span>
                    </span>
                    <input type="range" className="min-h-11 w-full min-w-0 accent-accent"
                      min={-extent} max={extent} step={0.01} value={char.positionM[axis]}
                      aria-label={`${char.displayNameKo} ${label}`} aria-valuetext={`${char.positionM[axis].toFixed(2)} m`}
                      onChange={(event) => {
                        const value = event.currentTarget.valueAsNumber;
                        setState((prev) => updateStageCharacterSlot(prev, char.id, {
                          positionXZ: axis === 0 ? [value, char.positionM[2]] : [char.positionM[0], value],
                        }));
                      }}
                    />
                  </label>
                );
              })}
              <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
                {char.groundedZoneLabelKo} · {t("발 높이", "Foot height")} {(char.positionM[1] + char.footSoleLocalY).toFixed(2)} m
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* ── 8종 한국 웹툰 대표 구도 원클릭 프리셋 ───────────────────────────── */}
      <div className={`${SUBCARD_CLS} flex flex-col gap-2`}>
        <strong className="text-xs font-semibold [word-break:keep-all]">
          {t("웹툰 구도", "Webtoon framing")} ({WEBTOON_COMPOSITE_FRAMING_PRESETS.length})
        </strong>
        <div className="grid grid-cols-2 gap-1.5">
          {WEBTOON_COMPOSITE_FRAMING_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={state.framingId === preset.id}
              className={`${pillClass(state.framingId === preset.id)} flex-col items-start text-left [word-break:keep-all]`}
              onClick={() => setState((prev) => applyCompositeFramingPreset(prev, preset.id))}
            >
              <span className="font-semibold">{preset.labelKo}</span>
              <span className="text-xs opacity-80 tabular-nums">
                {preset.focalLengthMm}mm · {preset.recommendedActorCount}인 · {preset.recommendedAspectRatio}
              </span>
            </button>
          ))}
        </div>
      </div>

      <Stage3dActionForeshorteningSection
        state={state}
        background={background}
        framing={framing}
        harmony={harmony}
      />

      {/* ── 점진적 공개: 상세 설정 (<details>) ─────────────────────────────── */}
      <details
        className="rounded-lg border border-line bg-card p-2.5"
        data-testid="stage-3d-compositor-advanced"
      >
        <summary className="min-h-11 cursor-pointer py-2 text-xs font-semibold text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-accent">
          {t("상세 설정 · 발 높이, 선 굵기, 레이어, 군중", "Details · height, line weight, layers and crowds")}
        </summary>
        <div className="mt-2 flex flex-col gap-3 border-t border-line pt-2.5">
          {/* 접지 오프셋 */}
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-xs">
              <span className="flex justify-between">
                <span>바닥 접지 높이 오프셋</span>
                <strong className="tabular-nums">{state.manualGroundOffsetM.toFixed(2)} m</strong>
              </span>
              <input
                type="range"
                min={-0.2}
                max={0.3}
                step={0.02}
                value={state.manualGroundOffsetM}
                aria-label="바닥 접지 높이 오프셋"
                className="min-h-11 w-full"
                onChange={(e) => setState((prev) => setStageManualGroundOffset(prev, Number(e.target.value)))}
              />
            </label>
            <button
              type="button"
              className={pillClass(state.manualGroundOffsetM === 0)}
              onClick={() => setState((prev) => setStageManualGroundOffset(prev, 0))}
            >
              바닥 자동 잠금 복원 (0.00m)
            </button>
          </div>

          {/* 단일 잉크 굵기 & 화면비 */}
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-xs">
              <span className="flex justify-between">
                <span>배경·캐릭터 단일 잉크 굵기</span>
                <strong className="tabular-nums">{state.inkPx.toFixed(1)} px</strong>
              </span>
              <input
                type="range"
                min={0.8}
                max={3.2}
                step={0.1}
                value={state.inkPx}
                aria-label="배경·캐릭터 단일 잉크 굵기"
                className="min-h-11 w-full"
                onChange={(e) => setState((prev) => ({ ...prev, inkPx: Number(e.target.value) }))}
              />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="출력 화면비 선택">
              {ASPECT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={state.aspectRatio === opt.id}
                  className={pillClass(state.aspectRatio === opt.id)}
                  onClick={() => setState((prev) => ({ ...prev, aspectRatio: opt.id }))}
                >
                  {opt.labelKo}
                </button>
              ))}
            </div>
            <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
              등방성 검증: 배경 {harmony.backgroundMeasuredInkPx.toFixed(2)}px = 캐릭터{" "}
              {harmony.characterMeasuredInkPx.toFixed(2)}px (비율 {harmony.isotropicRatio.toFixed(3)}x)
            </p>
          </div>

          {/* 5개 분리 레이어 토글 */}
          <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="text-xs font-semibold [word-break:keep-all]">
              {t("미리보기 레이어", "Preview layers")} ({bakePlan.enabledCount}/{bakePlan.layers.length})
            </legend>
            {bakePlan.layers.map((layer) => (
              <label
                key={layer.passCode}
                className="flex min-h-11 min-w-0 cursor-pointer flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={layer.enabled}
                    onChange={() => handleTogglePass(layer.passCode)}
                  />
                  <span className="flex flex-col">
                    <strong className="break-all font-mono text-xs">{layer.passCode}</strong>
                    <span className="text-xs text-fg-2 [word-break:keep-all]">
                      {layer.labelKo} · {layer.cspRoleKo}
                    </span>
                  </span>
                </span>
                <span className="text-xs uppercase text-fg-2">{layer.blendMode}</span>
              </label>
            ))}
          </fieldset>

          {/* Z-Depth 깊이 감쇠 LT 프리셋 · 6패스 자동 그룹 & 알파 컷아웃 마스크 보호 */}
          <div className="flex flex-col gap-2 border-t border-line pt-2.5">
            <strong className="text-xs font-semibold [word-break:keep-all]">
              Z-Depth 깊이 감쇠 LT (근경 1.8px · 중경 1.1px · 원경 0.5px)
            </strong>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Z-Depth LT 프리셋 선택">
              {LT_DEPTH_PRESET_LIST.map((preset) => {
                const active = (state.ltDepthPreset ?? "character-focus") === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    className={pillClass(active)}
                    onClick={() =>
                      setState((prev) => ({ ...prev, ltDepthPreset: preset.id as LtDepthAttenuationPresetId }))
                    }
                  >
                    {preset.labelKo}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
              6패스 자동 그룹({bakePlan.ltSixPassBundle.group.passes.map((p) => p.labelKo.split(" ")[0]).join("·")}) · 유리/철망 알파 컷아웃 노멀 분리{" "}
              {bakePlan.ltSixPassBundle.alphaCutoutMaterials.length}종 보호
            </p>
          </div>

          {/* 자동 3D 군중 엑스트라 밀도 */}
          <div className="flex flex-col gap-1.5">
            <strong className="text-xs font-semibold [word-break:keep-all]">
              자동 3D 군중 엑스트라 밀도
            </strong>
            <div className="grid grid-cols-2 gap-1.5">
              {CROWD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={state.crowdDensity === opt.id}
                  className={pillClass(state.crowdDensity === opt.id)}
                  onClick={() => setState((prev) => ({ ...prev, crowdDensity: opt.id }))}
                >
                  {opt.labelKo}
                </button>
              ))}
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}

export default Studio3dBgCharacterCompositorPanel;
