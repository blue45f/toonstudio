/**
 * StudioBg3dFantasyRigsSection.tsx
 *
 * BG3D 3D 장면·선화·룩데브 작업대의 3(판타지 무기 포지)·4(몬스터 다관절 IK)·5(대규모 군단)
 * 컨트롤 섹션을 분리해 `StudioBg3dBlenderFantasyWebtoonPanel` 파일 크기를 안전 상한 내로 유지한다.
 */
import { Shield, Swords, Users } from "lucide-react";

import {
  BLENDER_FANTASY_CROWD_PRESETS,
  BLENDER_FANTASY_MONSTER_PRESETS,
  BLENDER_FANTASY_WEAPON_PRESETS,
  type BlenderFantasyCrowdPreset,
  type BlenderFantasyMonsterPreset,
  type BlenderFantasyWeaponPreset,
  type BlenderGeometryNodesCrowdResult,
  type BlenderMonsterItascSolveResult,
  type BlenderMonsterPoseMode,
  type BlenderWeaponRigSolveResult,
  type BlenderWeaponSocketSlot,
} from "../scene-3d/studio-3d-blender-fantasy-weapon-monster-crowd";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const MONSTER_POSE_MODES: readonly {
  readonly id: BlenderMonsterPoseMode;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "roar-intimidation", labelKo: "포효·위협" },
  { id: "pounce-strike", labelKo: "돌진·내려찍기" },
  { id: "wing-buffet-breath", labelKo: "용익 전개·브레스" },
  { id: "idle-menace", labelKo: "경계 대기" },
]);

const WEAPON_SOCKET_OPTIONS: readonly {
  readonly id: BlenderWeaponSocketSlot;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "right-hand", labelKo: "오른손 그립" },
  { id: "left-hand", labelKo: "왼손 그립" },
  { id: "back-sheath", labelKo: "등집 납도" },
  { id: "floating-halo-orbit", labelKo: "배후 부유 어검진" },
]);

export interface StudioBg3dFantasyRigsSectionProps {
  readonly disabled?: boolean;
  readonly activeWeaponPreset: BlenderFantasyWeaponPreset;
  readonly weaponSocket: BlenderWeaponSocketSlot;
  readonly weaponAwakening: number;
  readonly weaponSolveResult: BlenderWeaponRigSolveResult;
  readonly activeMonsterPreset: BlenderFantasyMonsterPreset;
  readonly monsterPose: BlenderMonsterPoseMode;
  readonly monsterSolveResult: BlenderMonsterItascSolveResult;
  readonly activeCrowdPreset: BlenderFantasyCrowdPreset;
  readonly crowdAgentCount: number;
  readonly crowdResult: BlenderGeometryNodesCrowdResult;
  readonly onSelectWeapon: (weapon: BlenderFantasyWeaponPreset) => void;
  readonly onSelectWeaponSocket: (socket: BlenderWeaponSocketSlot) => void;
  readonly onChangeWeaponAwakening: (value: number) => void;
  readonly onSelectMonster: (monster: BlenderFantasyMonsterPreset) => void;
  readonly onSelectMonsterPose: (pose: BlenderMonsterPoseMode) => void;
  readonly onSelectCrowd: (crowd: BlenderFantasyCrowdPreset) => void;
  readonly onChangeCrowdAgentCount: (count: number) => void;
}

export function StudioBg3dFantasyRigsSection({
  disabled = false,
  activeWeaponPreset,
  weaponSocket,
  weaponAwakening,
  weaponSolveResult,
  activeMonsterPreset,
  monsterPose,
  monsterSolveResult,
  activeCrowdPreset,
  crowdAgentCount,
  crowdResult,
  onSelectWeapon,
  onSelectWeaponSocket,
  onChangeWeaponAwakening,
  onSelectMonster,
  onSelectMonsterPose,
  onSelectCrowd,
  onChangeCrowdAgentCount,
}: StudioBg3dFantasyRigsSectionProps) {
  return (
    <>
      <section
        data-testid="bg3d-blender-weapon-forge-section"
        className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3 [word-break:keep-all]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-fg">
            <Swords size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            3. 판타지 무기 포지 & ChildOf·FollowPath·TrackTo 어검진 리깅
          </span>
          <span
            data-testid="bg3d-blender-weapon-readout"
            className="font-mono text-xs tabular-nums text-fg-2"
          >
            전개 {weaponSolveResult.blades.length}자루 · 룬 출력 {weaponSolveResult.totalRunePowerWatts}W · 반경 {weaponSolveResult.boundingRadiusMeters}m
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {BLENDER_FANTASY_WEAPON_PRESETS.map((weapon) => {
            const active = weapon.id === activeWeaponPreset.id;
            return (
              <button
                key={weapon.id}
                type="button"
                disabled={disabled}
                data-testid={`bg3d-blender-weapon-${weapon.id}`}
                onClick={() => onSelectWeapon(weapon)}
                className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left ${active ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"} ${MOTION_PRESS}`}
              >
                <span className="text-xs text-fg-3">{weapon.categoryKo}</span>
                <span className="text-xs font-medium text-fg">{weapon.nameKo}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>소켓(ChildOf):</span>
            {WEAPON_SOCKET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                data-testid={`bg3d-blender-weapon-socket-${opt.id}`}
                onClick={() => onSelectWeaponSocket(opt.id)}
                className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs ${weaponSocket === opt.id ? "border-accent bg-raised font-medium text-fg" : "border-line bg-panel text-fg-2"} ${MOTION_PRESS}`}
              >
                {opt.labelKo}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 tabular-nums">
            <span>진명 각성(Action): {Math.round(weaponAwakening * 100)}%</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              disabled={disabled}
              aria-label="무기 진명 각성 진행도"
              data-testid="bg3d-blender-weapon-awakening-slider"
              value={weaponAwakening}
              onChange={(e) => onChangeWeaponAwakening(Number(e.target.value))}
              className="w-24 accent-accent"
            />
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 [word-break:keep-all]">
        <div
          data-testid="bg3d-blender-monster-ik-section"
          className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-fg">
              <Shield size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
              4. 몬스터 다관절 iTaSC 야코비안 IK
            </span>
            <span
              data-testid="bg3d-blender-monster-readout"
              className="font-mono text-xs tabular-nums text-fg-2"
            >
              전고 {monsterSolveResult.silhouetteHeightMeters}m · 익폭 {monsterSolveResult.silhouetteWingspanMeters}m · 수렴 {monsterSolveResult.jacobianConverged ? "OK" : "WARN"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {BLENDER_FANTASY_MONSTER_PRESETS.map((monster) => {
              const active = monster.id === activeMonsterPreset.id;
              return (
                <button
                  key={monster.id}
                  type="button"
                  disabled={disabled}
                  data-testid={`bg3d-blender-monster-${monster.id}`}
                  onClick={() => onSelectMonster(monster)}
                  className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left ${active ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"} ${MOTION_PRESS}`}
                >
                  <span className="text-xs text-fg-3">{monster.speciesClassKo}</span>
                  <span className="truncate text-xs font-medium text-fg">{monster.nameKo}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {MONSTER_POSE_MODES.map((pose) => (
              <button
                key={pose.id}
                type="button"
                disabled={disabled}
                data-testid={`bg3d-blender-monster-pose-${pose.id}`}
                onClick={() => onSelectMonsterPose(pose.id)}
                className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs ${monsterPose === pose.id ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2"} ${MOTION_PRESS}`}
              >
                {pose.labelKo}
              </button>
            ))}
          </div>
        </div>

        <div
          data-testid="bg3d-blender-crowd-boid-section"
          className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-fg">
              <Users size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
              5. GeometryNodes & BoidBrain 대규모 군단
            </span>
            <span
              data-testid="bg3d-blender-crowd-readout"
              className="font-mono text-xs tabular-nums text-fg-2"
            >
              {crowdResult.totalAgents}기 (가시 {crowdResult.visibleAgents}) · VRAM -{crowdResult.vramReductionPercent}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {BLENDER_FANTASY_CROWD_PRESETS.map((crowd) => {
              const active = crowd.id === activeCrowdPreset.id;
              return (
                <button
                  key={crowd.id}
                  type="button"
                  disabled={disabled}
                  data-testid={`bg3d-blender-crowd-${crowd.id}`}
                  onClick={() => onSelectCrowd(crowd)}
                  className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left ${active ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"} ${MOTION_PRESS}`}
                >
                  <span className="text-xs text-fg-3">{crowd.categoryKo}</span>
                  <span className="truncate text-xs font-medium text-fg">{crowd.nameKo}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-1.5 text-xs tabular-nums">
            <span>
              LOD0 {crowdResult.lodCounts.lod0} / LOD1 {crowdResult.lodCounts.lod1} / LOD2 {crowdResult.lodCounts.lod2} · 교전 {crowdResult.stateCounts.engagedCombat}기
            </span>
            <input
              type="range"
              min={24}
              max={600}
              step={12}
              disabled={disabled}
              aria-label="대규모 군단 개체 수"
              data-testid="bg3d-blender-crowd-count-slider"
              value={crowdAgentCount}
              onChange={(e) => onChangeCrowdAgentCount(Number(e.target.value))}
              className="w-24 accent-accent"
            />
          </div>
        </div>
      </section>
    </>
  );
}
