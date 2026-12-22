"use client";

import { useMemo, useState } from "react";
import { Compass, Flame, Layers, Lock, Pause, Play, RefreshCw, Unlock, Wand2 } from "lucide-react";

import {
  StudioVirtualDynamicSpriteAvatar,
  StudioVirtualDynamicSpriteSheetStrip,
} from "./StudioVirtualDynamicSpriteAvatar";
import {
  StudioVirtualDynamicSpriteCollabWorkbench,
  StudioVirtualDynamicSpriteStageFloor,
} from "./StudioVirtualDynamicSpriteCollabPanels";
import {
  DYNAMIC_CREATOR_SPRITE_CAST,
  DYNAMIC_SPRITE_ACTIONS,
  DYNAMIC_SPRITE_EXPRESSIONS,
  DYNAMIC_SPRITE_VFX_PRESETS,
  PRACTICAL_COLLAB_ZONES,
  addPracticalCollabPinNote,
  createInitialPracticalSpriteWorkspaceState,
  getDynamicCreatorPersonaSpec,
  toggleCollaboratorSynergyPair,
  triggerCollaboratorTaskAction,
  triggerWorkspaceFeverAwakening,
  updateCollaboratorSpriteConfig,
  type DynamicSpriteDirection,
} from "./studio-virtual-space-dynamic-sprite-engine";
import {
  DYNAMIC_SPRITE_FACING_CONTROLS,
  buildDynamicSynergyPairs,
  mapDynamicSpriteToLiveStudioSync,
  resolveDynamicZoneAtFloorPoint,
  type DynamicSpriteLiveStudioSyncPayload,
} from "./studio-virtual-space-dynamic-sprite-live-sync";

export { type DynamicSpriteLiveStudioSyncPayload };

export interface StudioVirtualDynamicSpriteWorkspaceProps {
  readonly onBannerChange?: (messageKo: string) => void;
  readonly onApplyToLiveStudio?: (payload: DynamicSpriteLiveStudioSyncPayload) => void;
}

export function StudioVirtualDynamicSpriteWorkspace({
  onBannerChange,
  onApplyToLiveStudio,
}: StudioVirtualDynamicSpriteWorkspaceProps) {
  const [ws, setWs] = useState(createInitialPracticalSpriteWorkspaceState);
  const [pinDraft, setPinDraft] = useState("");
  const [inspectFrameIdx, setInspectFrameIdx] = useState(0);
  const [frameLocked, setFrameLocked] = useState(false);
  const [onionSkin, setOnionSkin] = useState(false);
  const [facing, setFacing] = useState<DynamicSpriteDirection>("down");

  const activeUnit = useMemo(
    () => ws.collaborators.find((c) => c.personaId === ws.selectedPersonaId) ?? ws.collaborators[0],
    [ws.collaborators, ws.selectedPersonaId],
  );
  const activePersona = useMemo(
    () => getDynamicCreatorPersonaSpec(activeUnit.personaId),
    [activeUnit.personaId],
  );
  const synergyPairs = useMemo(() => buildDynamicSynergyPairs(ws.collaborators), [ws.collaborators]);

  const applyConfigPatch = (
    patch: Parameters<typeof updateCollaboratorSpriteConfig>[2] & {
      readonly xPct?: number;
      readonly yPct?: number;
    },
  ) => {
    const next = updateCollaboratorSpriteConfig(
      ws,
      activeUnit.personaId,
      patch as Parameters<typeof updateCollaboratorSpriteConfig>[2],
    );
    setWs(next);
    onBannerChange?.(next.lastCollabEventKo);
  };

  const handleStageFloorClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPct = Math.max(8, Math.min(92, Math.round(((event.clientX - rect.left) / rect.width) * 100)));
    const yPct = Math.max(12, Math.min(88, Math.round(((event.clientY - rect.top) / rect.height) * 100)));
    const zoneId = resolveDynamicZoneAtFloorPoint(xPct, yPct);
    const zoneTitle = PRACTICAL_COLLAB_ZONES.find((z) => z.id === zoneId)?.titleKo ?? "스튜디오";
    applyConfigPatch({
      xPct,
      yPct,
      zoneId,
      statusBubbleKo: `${zoneTitle} (${xPct}%, ${yPct}%) 이동!`,
    });
  };

  const handleAddPin = () => {
    const trimmed = pinDraft.trim();
    if (!trimmed) return;
    const next = addPracticalCollabPinNote(
      ws,
      activeUnit.zoneId,
      activeUnit.personaId,
      activeUnit.taskCode,
      trimmed,
    );
    setWs(next);
    setPinDraft("");
    onBannerChange?.(next.lastCollabEventKo);
  };

  const handleSyncToLiveStudio = () => {
    if (!onApplyToLiveStudio) return;
    const payload = mapDynamicSpriteToLiveStudioSync(activeUnit);
    onApplyToLiveStudio(payload);
    setWs((prev) => ({
      ...prev,
      lastCollabEventKo: `[가상 스튜디오 동기화] ${payload.summaryKo}`,
    }));
    onBannerChange?.(payload.summaryKo);
  };

  return (
    <section
      data-testid="studio-virtual-dynamic-sprite-workspace"
      aria-label="다채로운 소두 다중프레임 캐릭터 스프라이트 및 화려한 특수효과 실무 협업 스튜디오"
      className="space-y-4 rounded-2xl border border-line bg-card/95 p-4 text-fg shadow-sm [word-break:keep-all]"
    >
      {/* 1. 상단 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
            <Wand2 className="h-4 w-4 text-accent" />
            다채로운 소두(5.8등신) 다중프레임 캐릭터 스프라이트 · 특수효과(VFX) · 실무 협업 스튜디오
          </h3>
          <p className="mt-0.5 text-xs text-fg-2">
            작은 얼굴 비율에 10종 표정 · 10종 8프레임 역동적 동작 · 8종 특수효과(VFX)를 갖춘 8인 캐릭터를 4방향과 어니언 스킨으로 검수해요.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="dynamic-workspace-team-combo"
            className="rounded-full border border-accent bg-accent-soft px-2.5 py-1 font-mono text-xs font-extrabold text-accent tabular-nums"
          >
            TEAM COMBO ×{ws.teamComboCount}
          </span>

          {(
            [
              [8, "8fps"],
              [12, "12fps"],
              [24, "24fps"],
            ] as const
          ).map(([fpsVal, label]) => (
            <button
              key={fpsVal}
              type="button"
              data-testid={`dynamic-workspace-fps-${fpsVal}-btn`}
              onClick={() => setWs((prev) => ({ ...prev, globalFps: fpsVal }))}
              className={`min-h-11 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
                ws.globalFps === fpsVal
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2"
              }`}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            data-testid="dynamic-workspace-pause-toggle-btn"
            aria-pressed={ws.animationPaused}
            onClick={() => setWs((prev) => ({ ...prev, animationPaused: !prev.animationPaused }))}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg hover:border-accent"
          >
            {ws.animationPaused ? (
              <>
                <Play className="h-3.5 w-3.5 text-good" />
                모션 재생
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5 text-warn" />
                모션 일시정지
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="dynamic-workspace-fever-btn"
            aria-pressed={ws.feverAwakeningActive}
            onClick={() => {
              const next = triggerWorkspaceFeverAwakening(ws);
              setWs(next);
              onBannerChange?.(next.lastCollabEventKo);
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-xl border px-3 py-1 text-xs font-bold shadow-xs transition-colors ${
              ws.feverAwakeningActive
                ? "border-warn bg-raised text-warn"
                : "border-accent bg-accent-soft text-accent hover:opacity-95"
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            {ws.feverAwakeningActive ? "전 팀원 마감 피버 각성 중 (24fps)" : "전 팀원 마감 피버 각성 발동"}
          </button>

          {onApplyToLiveStudio ? (
            <button
              type="button"
              data-testid="dynamic-apply-live-studio-btn"
              onClick={handleSyncToLiveStudio}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent bg-accent px-3 py-1 text-xs font-bold text-on-accent shadow-xs transition-opacity hover:opacity-95"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              가상 스튜디오 내 아바타에 즉시 동기화
            </button>
          ) : null}
        </div>
      </div>

      {/* 실시간 이벤트 배너 */}
      <div
        role="status"
        aria-live="polite"
        data-testid="dynamic-workspace-event-banner"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-panel px-3 py-2 text-xs text-fg-2"
      >
        <span>{ws.lastCollabEventKo}</span>
        <span className="font-mono text-xs text-accent tabular-nums">
          선택 캐릭터: {activePersona.characterNameKo} ({activeUnit.headTallUnits.toFixed(1)}등신 소두 · {activeUnit.expressionId} · {activeUnit.actionId})
        </span>
      </div>

      {/* 2. 실시간 2.5D 실무 협업 오피스 플로어 */}
      <StudioVirtualDynamicSpriteStageFloor
        ws={ws}
        activePersonaId={activeUnit.personaId}
        facing={facing}
        synergyPairs={synergyPairs}
        onFloorClick={handleStageFloorClick}
        onSelectZone={(zoneId, xPct, yPct, titleKo) =>
          applyConfigPatch({
            zoneId,
            xPct,
            yPct,
            statusBubbleKo: `${titleKo} 합류 완료!`,
          })
        }
        onSelectUnit={(personaId, zoneId) =>
          setWs((prev) => ({
            ...prev,
            selectedPersonaId: personaId,
            selectedZoneId: zoneId,
          }))
        }
      />

      {/* 3. 중단 2열: [좌] 소두 비율·4방향·어니언스킨·표정·동작·VFX·8프레임 시트 | [우] 실무 협업 보드 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 rounded-xl bg-panel p-3.5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="flex items-center gap-1.5 text-xs font-bold text-fg">
              <Compass className="h-4 w-4 text-accent" />
              8인 개성파 캐릭터 · 소두 비율 · 10종 표정 · 10종 역동적 동작 · 8종 특수효과(VFX) 조합기
            </strong>
            <span className="font-mono text-xs text-accent tabular-nums">
              소두 비율: {activeUnit.headTallUnits.toFixed(1)}등신 (얼굴비 {(1 / activeUnit.headTallUnits).toFixed(3)})
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {DYNAMIC_CREATOR_SPRITE_CAST.map((cast) => {
              const selected = cast.personaId === activeUnit.personaId;
              return (
                <button
                  key={cast.personaId}
                  type="button"
                  data-testid={`dynamic-cast-select-${cast.personaId}-btn`}
                  onClick={() => setWs((prev) => ({ ...prev, selectedPersonaId: cast.personaId }))}
                  className={`min-h-11 rounded-lg border p-2 text-left text-xs transition ${
                    selected
                      ? "border-accent bg-accent-soft font-bold text-accent"
                      : "border-line bg-card text-fg-2 hover:text-fg"
                  }`}
                >
                  <div className="truncate">{cast.characterNameKo}</div>
                  <div className="truncate text-xs text-fg-3">{cast.signatureWeaponKo}</div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl bg-card p-3 sm:grid-cols-12">
            <div className="flex flex-col items-center justify-center gap-2 sm:col-span-5">
              <StudioVirtualDynamicSpriteAvatar
                personaId={activeUnit.personaId}
                actionId={activeUnit.actionId}
                expressionId={activeUnit.expressionId}
                vfxId={activeUnit.vfxId}
                facing={facing}
                headTallUnits={activeUnit.headTallUnits}
                fps={ws.globalFps}
                paused={ws.animationPaused}
                lockedFrameIndex={frameLocked ? inspectFrameIdx : null}
                onionSkin={onionSkin}
                sizePx={136}
                showVfx={true}
                showBadge={true}
                comboCount={ws.teamComboCount}
                testId="dynamic-inspector-hero-sprite"
              />

              <div className="flex flex-wrap justify-center gap-1" role="group" aria-label="스프라이트 방향 전환">
                {DYNAMIC_SPRITE_FACING_CONTROLS.map((dir) => (
                  <button
                    key={dir.key}
                    type="button"
                    aria-pressed={facing === dir.key}
                    data-testid={`dynamic-facing-${dir.key}-btn`}
                    onClick={() => setFacing(dir.key)}
                    className={`min-h-11 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                      facing === dir.key
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg"
                    }`}
                  >
                    {dir.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between space-y-2 text-xs sm:col-span-7">
              <div>
                <div className="font-bold text-fg">{activePersona.characterNameKo}</div>
                <div className="text-xs text-accent">{activePersona.roleTitleKo}</div>
                <p className="mt-1 text-xs text-fg-2">{activePersona.personalityTraitKo}</p>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-fg">작은 얼굴(소두) 등신 비율 조절 (5.2 ~ 6.4등신)</span>
                  <span
                    data-testid="dynamic-head-tall-readout"
                    className="font-mono font-bold text-accent tabular-nums"
                  >
                    {activeUnit.headTallUnits.toFixed(1)}등신
                  </span>
                </div>
                <input
                  type="range"
                  min={5.2}
                  max={6.4}
                  step={0.1}
                  value={activeUnit.headTallUnits}
                  aria-label="작은 얼굴 소두 등신 비율 조절"
                  data-testid="dynamic-head-tall-slider"
                  onChange={(e) => applyConfigPatch({ headTallUnits: Number(e.target.value) })}
                  className="min-h-11 w-full accent-current"
                />
              </label>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="dynamic-onion-skin-btn"
                  aria-pressed={onionSkin}
                  onClick={() => setOnionSkin((prev) => !prev)}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    onionSkin
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  어니언 스킨
                </button>
                <button
                  type="button"
                  data-testid="dynamic-frame-lock-btn"
                  aria-pressed={frameLocked}
                  onClick={() => setFrameLocked((prev) => !prev)}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    frameLocked
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  {frameLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                  {frameLocked ? `F${inspectFrameIdx + 1} 프레임 고정 중` : "연속 재생 중"}
                </button>
              </div>

              <div className="rounded-lg bg-panel px-2.5 py-1.5 text-xs text-fg-2">
                시그니처 장비: <strong className="text-fg">{activePersona.signatureWeaponKo}</strong>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs font-bold text-fg">
              10종 다채로운 소두 표정 전환 (눈동자 하이라이트 · 눈썹 각도 · 홍조 · 립싱크)
            </div>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-5">
              {DYNAMIC_SPRITE_EXPRESSIONS.map((expr) => {
                const active = activeUnit.expressionId === expr.id;
                return (
                  <button
                    key={expr.id}
                    type="button"
                    data-testid={`dynamic-expr-${expr.id}-btn`}
                    onClick={() => applyConfigPatch({ expressionId: expr.id })}
                    className={`min-h-11 rounded-lg border px-2 py-1 text-left text-xs transition ${
                      active
                        ? "border-accent bg-accent-soft font-bold text-accent"
                        : "border-line bg-card text-fg-2 hover:text-fg"
                    }`}
                  >
                    {expr.badgeEmoji} {expr.labelKo}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs font-bold text-fg">
              10종 역동적 8프레임 연속 동작 전환 (잔상 대시 · 신티크 콤보 · 3D 조형 · 점프 환호 · 각성)
            </div>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-5">
              {DYNAMIC_SPRITE_ACTIONS.map((act) => {
                const active = activeUnit.actionId === act.id;
                return (
                  <button
                    key={act.id}
                    type="button"
                    data-testid={`dynamic-action-${act.id}-btn`}
                    onClick={() => applyConfigPatch({ actionId: act.id, vfxId: act.recommendedVfxId })}
                    className={`min-h-11 rounded-lg border px-2 py-1 text-left text-xs transition ${
                      active
                        ? "border-accent bg-accent-soft font-bold text-accent"
                        : "border-line bg-card text-fg-2 hover:text-fg"
                    }`}
                  >
                    {act.badgeEmoji} {act.labelKo}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs font-bold text-fg">8종 화려한 특수효과(VFX) 오라 레이어 전환</div>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
              {DYNAMIC_SPRITE_VFX_PRESETS.map((vfx) => {
                const active = activeUnit.vfxId === vfx.id;
                return (
                  <button
                    key={vfx.id}
                    type="button"
                    data-testid={`dynamic-vfx-${vfx.id}-btn`}
                    onClick={() => applyConfigPatch({ vfxId: vfx.id })}
                    className={`min-h-11 rounded-lg border px-2 py-1 text-left text-xs transition ${
                      active
                        ? "border-accent bg-accent-soft font-bold text-accent"
                        : "border-line bg-card text-fg-2 hover:text-fg"
                    }`}
                  >
                    {vfx.badgeEmoji} {vfx.labelKo}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-xs">
              <strong className="text-fg">실시간 8프레임 스프라이트 시트 아틀라스 스트립 (Frame 1 ~ Frame 8)</strong>
              <span className="font-mono text-xs text-fg-2">클릭 시 해당 프레임 고정 정밀 검수</span>
            </div>
            <StudioVirtualDynamicSpriteSheetStrip
              personaId={activeUnit.personaId}
              actionId={activeUnit.actionId}
              expressionId={activeUnit.expressionId}
              vfxId={activeUnit.vfxId}
              facing={facing}
              headTallUnits={activeUnit.headTallUnits}
              activeFrameIndex={inspectFrameIdx}
              onSelectFrame={(idx) => {
                setInspectFrameIdx(idx);
                setFrameLocked(true);
              }}
            />
          </div>
        </div>

        <StudioVirtualDynamicSpriteCollabWorkbench
          ws={ws}
          activeUnit={activeUnit}
          pinDraft={pinDraft}
          onPinDraftChange={setPinDraft}
          onAddPin={handleAddPin}
          onTaskAction={(action) => {
            const next = triggerCollaboratorTaskAction(ws, activeUnit.personaId, action);
            setWs(next);
            onBannerChange?.(next.lastCollabEventKo);
          }}
          onToggleSynergyPartner={(partnerId) => {
            const next = toggleCollaboratorSynergyPair(ws, activeUnit.personaId, partnerId);
            setWs(next);
            onBannerChange?.(next.lastCollabEventKo);
          }}
        />
      </div>
    </section>
  );
}
