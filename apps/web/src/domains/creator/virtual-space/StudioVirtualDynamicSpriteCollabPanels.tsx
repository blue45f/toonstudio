import { CheckCircle2, Link2, Pin, Users, Zap } from "lucide-react";

import { StudioSpaceScrollRegion } from "./StudioSpaceScrollRegion";
import { StudioVirtualDynamicSpriteAvatar } from "./StudioVirtualDynamicSpriteAvatar";
import {
  DYNAMIC_CREATOR_SPRITE_CAST,
  PRACTICAL_COLLAB_ZONES,
  getDynamicCreatorPersonaSpec,
  type DynamicSpriteDirection,
  type PracticalCollabZoneId,
  type PracticalCollaboratorLiveUnit,
  type PracticalSpriteWorkspaceState,
  type StudioFullSpritePersonaId,
} from "./studio-virtual-space-dynamic-sprite-engine";
import { DYNAMIC_TASK_STATUS_BADGE_KO } from "./studio-virtual-space-dynamic-sprite-live-sync";

export interface StudioVirtualDynamicSpriteStageFloorProps {
  readonly ws: PracticalSpriteWorkspaceState;
  readonly activePersonaId: StudioFullSpritePersonaId;
  readonly facing: DynamicSpriteDirection;
  readonly synergyPairs: readonly {
    readonly key: string;
    readonly from: PracticalCollaboratorLiveUnit;
    readonly to: PracticalCollaboratorLiveUnit;
  }[];
  readonly onFloorClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  readonly onSelectZone: (zoneId: PracticalCollabZoneId, xPct: number, yPct: number, titleKo: string) => void;
  readonly onSelectUnit: (personaId: StudioFullSpritePersonaId, zoneId: PracticalCollabZoneId) => void;
}

export function StudioVirtualDynamicSpriteStageFloor({
  ws,
  activePersonaId,
  facing,
  synergyPairs,
  onFloorClick,
  onSelectZone,
  onSelectUnit,
}: StudioVirtualDynamicSpriteStageFloorProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="실무 협업 오피스 플로어 (클릭 또는 Enter 키로 선택 캐릭터 이동)"
      data-testid="dynamic-collab-office-stage"
      onClick={onFloorClick}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelectZone("zone-line-atelier", 50, 50, "스튜디오 중앙");
        }
      }}
      className="relative h-96 w-full cursor-pointer overflow-hidden rounded-2xl bg-panel p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 h-full w-full"
      >
        {synergyPairs.map((pair) => (
          <g key={pair.key}>
            <path
              d={`M ${pair.from.xPct} ${pair.from.yPct} Q ${(pair.from.xPct + pair.to.xPct) / 2} ${Math.min(pair.from.yPct, pair.to.yPct) - 10} ${pair.to.xPct} ${pair.to.yPct}`}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="0.6"
              strokeDasharray="1.8 1.2"
              opacity="0.85"
            />
          </g>
        ))}
      </svg>

      {PRACTICAL_COLLAB_ZONES.map((zone) => {
        const isZoneSelected = ws.selectedZoneId === zone.id;
        const selectZone = (event?: React.SyntheticEvent) => {
          event?.stopPropagation();
          onSelectZone(zone.id, zone.floorRect.xPct + 20, zone.floorRect.yPct + 22, zone.titleKo);
        };
        return (
          <div
            key={zone.id}
            role="button"
            tabIndex={0}
            data-testid={`dynamic-collab-zone-${zone.id}`}
            onClick={selectZone}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                selectZone(e);
              }
            }}
            style={{
              left: `${zone.floorRect.xPct}%`,
              top: `${zone.floorRect.yPct}%`,
              width: `${zone.floorRect.widthPct}%`,
              height: `${zone.floorRect.heightPct}%`,
            }}
            className={`absolute cursor-pointer rounded-xl border p-2.5 transition ${
              isZoneSelected
                ? "border-accent bg-card/90 shadow-xs"
                : "border-line bg-card/70 hover:border-accent/60"
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <strong className="text-xs font-bold text-fg">{zone.titleKo}</strong>
              <span className="rounded bg-panel px-1.5 py-0.5 text-xs text-fg-2">클릭 시 이동·협업</span>
            </div>
            <p className="mt-0.5 text-xs text-fg-2">{zone.subtitleKo}</p>
          </div>
        );
      })}

      {ws.collaborators.map((unit) => {
        const isSelected = unit.personaId === activePersonaId;
        const badgeInfo = DYNAMIC_TASK_STATUS_BADGE_KO[unit.taskStatus];
        return (
          <div
            key={unit.personaId}
            role="button"
            tabIndex={0}
            data-testid={`dynamic-stage-unit-${unit.personaId}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectUnit(unit.personaId, unit.zoneId);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onSelectUnit(unit.personaId, unit.zoneId);
              }
            }}
            style={{
              left: `${unit.xPct}%`,
              top: `${unit.yPct}%`,
              transform: "translate3d(-50%, -50%, 0)",
            }}
            className={`absolute z-20 flex cursor-pointer flex-col items-center rounded-xl p-1 transition ${
              isSelected ? "bg-accent-soft/25 ring-2 ring-accent" : "hover:bg-card/50"
            }`}
          >
            <StudioVirtualDynamicSpriteAvatar
              personaId={unit.personaId}
              actionId={unit.actionId}
              expressionId={unit.expressionId}
              vfxId={unit.vfxId}
              facing={isSelected ? facing : "down"}
              headTallUnits={unit.headTallUnits}
              fps={ws.globalFps}
              paused={ws.animationPaused}
              sizePx={78}
              showVfx={true}
              statusBubbleKo={unit.statusBubbleKo}
              comboCount={unit.taskStatus === "approved" ? 10 : undefined}
              testId={`dynamic-stage-sprite-${unit.personaId}`}
            />
            <div className="mt-0.5 flex items-center gap-1 rounded-md border border-line bg-panel/95 px-1.5 py-0.5 text-xs shadow-xs">
              <span className="font-bold text-fg">
                {getDynamicCreatorPersonaSpec(unit.personaId).characterNameKo.split(" (")[0]}
              </span>
              <span className="font-mono text-accent">{unit.taskCode}</span>
              <span className={`rounded border px-1 text-xs tabular-nums ${badgeInfo.cls}`}>
                {unit.progressPercent}%
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface StudioVirtualDynamicSpriteCollabWorkbenchProps {
  readonly ws: PracticalSpriteWorkspaceState;
  readonly activeUnit: PracticalCollaboratorLiveUnit;
  readonly pinDraft: string;
  readonly onPinDraftChange: (next: string) => void;
  readonly onAddPin: () => void;
  readonly onTaskAction: (action: "advance-progress" | "request-review" | "approve-cut") => void;
  readonly onToggleSynergyPartner: (partnerId: StudioFullSpritePersonaId) => void;
}

export function StudioVirtualDynamicSpriteCollabWorkbench({
  ws,
  activeUnit,
  pinDraft,
  onPinDraftChange,
  onAddPin,
  onTaskAction,
  onToggleSynergyPartner,
}: StudioVirtualDynamicSpriteCollabWorkbenchProps) {
  return (
    <div className="flex flex-col justify-between space-y-3 rounded-xl bg-panel p-3.5 lg:col-span-5">
      <div className="space-y-3">
        <div className="flex items-center justify-between border-b border-line pb-2">
          <strong className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <Users className="h-4 w-4 text-accent" />
            실용적 웹툰·3D 제작 업무 협업 워크벤치
          </strong>
          <span className="rounded border border-accent bg-accent-soft px-2 py-0.5 font-mono text-xs font-bold text-accent">
            {activeUnit.dccToolBadge}
          </span>
        </div>

        <div className="space-y-2 rounded-xl bg-card p-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-bold text-accent">{activeUnit.taskCode}</span>
            <span
              data-testid="dynamic-active-task-status"
              className={`rounded border px-2 py-0.5 text-xs font-bold tabular-nums ${
                DYNAMIC_TASK_STATUS_BADGE_KO[activeUnit.taskStatus].cls
              }`}
            >
              {DYNAMIC_TASK_STATUS_BADGE_KO[activeUnit.taskStatus].label} ({activeUnit.progressPercent}%)
            </span>
          </div>
          <div className="text-xs font-bold text-fg">{activeUnit.taskTitleKo}</div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200"
              style={{ width: `${activeUnit.progressPercent}%` }}
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <button
              type="button"
              data-testid="dynamic-task-advance-btn"
              onClick={() => onTaskAction("advance-progress")}
              className="min-h-11 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs font-semibold text-fg hover:border-accent"
            >
              <Zap className="mr-0.5 inline h-3 w-3 text-accent" />
              공정 +15% 진행
            </button>
            <button
              type="button"
              data-testid="dynamic-task-review-btn"
              onClick={() => onTaskAction("request-review")}
              className="min-h-11 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs font-semibold text-fg hover:border-accent"
            >
              합평 검수 요청
            </button>
            <button
              type="button"
              data-testid="dynamic-task-approve-btn"
              onClick={() => onTaskAction("approve-cut")}
              className="min-h-11 rounded-lg border border-accent bg-accent-soft px-2 py-1.5 text-xs font-bold text-accent"
            >
              <CheckCircle2 className="mr-0.5 inline h-3 w-3" />
              승인 (환호 VFX)
            </button>
          </div>
        </div>

        <div className="space-y-1.5 rounded-xl bg-card p-3">
          <div className="flex items-center justify-between text-xs">
            <strong className="flex items-center gap-1 text-fg">
              <Link2 className="h-3.5 w-3.5 text-accent" />
              실시간 공동작업 시너지 페어링 (레이저 빔 연결)
            </strong>
            <span className="text-xs text-fg-2">현재 파트너: {activeUnit.pairedWithPersonaId ?? "없음"}</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {DYNAMIC_CREATOR_SPRITE_CAST.filter((c) => c.personaId !== activeUnit.personaId).map((partner) => {
              const isPaired = activeUnit.pairedWithPersonaId === partner.personaId;
              return (
                <button
                  key={partner.personaId}
                  type="button"
                  data-testid={`dynamic-pair-partner-${partner.personaId}-btn`}
                  onClick={() => onToggleSynergyPartner(partner.personaId)}
                  className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs transition ${
                    isPaired
                      ? "border-accent bg-accent-soft font-bold text-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  🤝 {partner.characterNameKo.split(" (")[0]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 rounded-xl bg-card p-3">
          <strong className="flex items-center gap-1 text-xs font-bold text-fg tabular-nums">
            <Pin className="h-3.5 w-3.5 text-accent" />
            실시간 캔버스 합평 핀 & 파트 간 협업 노트 ({ws.canvasPins.length}건)
          </strong>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={pinDraft}
              aria-label="실시간 캔버스 합평 핀 코멘트 입력"
              data-testid="dynamic-pin-input"
              placeholder="예: EP43-C04 3D 성채 투시선과 캐릭터 검기 이펙트 레이어 병합 요청..."
              onChange={(e) => onPinDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  onAddPin();
                }
              }}
              className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg"
            />
            <button
              type="button"
              data-testid="dynamic-pin-submit-btn"
              onClick={onAddPin}
              className="min-h-11 rounded-lg border border-accent bg-accent-soft px-3 py-1 text-xs font-bold text-accent"
            >
              핀 등록
            </button>
          </div>

          <StudioSpaceScrollRegion aria-label="캔버스에 등록된 핀" className="max-h-36 overflow-y-auto">
            <ul className="space-y-1">
              {ws.canvasPins.map((pin) => (
                <li
                  key={pin.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-panel px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-mono font-bold text-accent">[{pin.targetTaskCode}] </span>
                    <span className="text-fg">{pin.noteKo}</span>
                  </div>
                </li>
              ))}
            </ul>
          </StudioSpaceScrollRegion>
        </div>
      </div>
    </div>
  );
}
