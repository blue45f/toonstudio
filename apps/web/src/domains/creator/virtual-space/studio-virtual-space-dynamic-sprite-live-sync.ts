import type { StudioVirtualCharacterCustomization } from "./studio-virtual-space-customization";
import type { StudioSpaceEmoteId } from "./studio-virtual-space-emote-catalog";
import {
  PRACTICAL_COLLAB_ZONES,
  getDynamicCreatorPersonaSpec,
  type DynamicSpriteDirection,
  type PracticalCollabZoneId,
  type PracticalCollaboratorLiveUnit,
  type StudioFullSpritePersonaId,
} from "./studio-virtual-space-dynamic-sprite-engine";

export interface DynamicSpriteLiveStudioSyncPayload {
  readonly personaId: StudioFullSpritePersonaId;
  readonly customization: StudioVirtualCharacterCustomization;
  readonly emoteId: StudioSpaceEmoteId;
  readonly summaryKo: string;
}

export const DYNAMIC_SPRITE_FACING_CONTROLS: readonly {
  readonly key: DynamicSpriteDirection;
  readonly label: string;
}[] = [
  { key: "down", label: "↓ 정면" },
  { key: "left", label: "← 좌측" },
  { key: "right", label: "→ 우측" },
  { key: "up", label: "↑ 후면" },
];

export const DYNAMIC_TASK_STATUS_BADGE_KO = {
  todo: { label: "대기", cls: "border-line bg-card text-fg-2" },
  "in-progress": { label: "작화·조형 중", cls: "border-accent bg-accent-soft text-accent" },
  "review-ready": { label: "검수 대기", cls: "border-warn bg-raised text-warn" },
  approved: { label: "승인 완료", cls: "border-good bg-good-soft text-good" },
} as const;

export function resolveDynamicZoneAtFloorPoint(xPct: number, yPct: number): PracticalCollabZoneId {
  for (const zone of PRACTICAL_COLLAB_ZONES) {
    const r = zone.floorRect;
    if (xPct >= r.xPct && xPct <= r.xPct + r.widthPct && yPct >= r.yPct && yPct <= r.yPct + r.heightPct) {
      return zone.id;
    }
  }
  return xPct < 50
    ? yPct < 50
      ? "zone-line-atelier"
      : "zone-color-sound-stage"
    : yPct < 50
      ? "zone-3d-blender-sketchup"
      : "zone-pd-storyboard-warroom";
}

export function buildDynamicSynergyPairs(
  collaborators: readonly PracticalCollaboratorLiveUnit[],
): readonly {
  readonly key: string;
  readonly from: PracticalCollaboratorLiveUnit;
  readonly to: PracticalCollaboratorLiveUnit;
}[] {
  const seen = new Set<string>();
  const pairs: {
    readonly key: string;
    readonly from: PracticalCollaboratorLiveUnit;
    readonly to: PracticalCollaboratorLiveUnit;
  }[] = [];
  for (const unit of collaborators) {
    if (!unit.pairedWithPersonaId) continue;
    const partner = collaborators.find((c) => c.personaId === unit.pairedWithPersonaId);
    if (!partner) continue;
    const pairKey = [unit.personaId, partner.personaId].sort().join("--");
    if (seen.has(pairKey)) continue;
    seen.add(pairKey);
    pairs.push({ key: pairKey, from: unit, to: partner });
  }
  return pairs;
}

/**
 * 8프레임 다이내믹 스프라이트 스튜디오에서 조합한 캐릭터·VFX·동작을
 * 실제 2D 가상 스튜디오 아바타의 액세서리·오라·트레일·명찰 및 실시간 이모트 동작으로 매핑한다.
 */
export function mapDynamicSpriteToLiveStudioSync(
  unit: Pick<PracticalCollaboratorLiveUnit, "personaId" | "actionId" | "vfxId" | "headTallUnits">,
): DynamicSpriteLiveStudioSyncPayload {
  const persona = getDynamicCreatorPersonaSpec(unit.personaId);

  const personaAccessoryMap: Partial<
    Record<StudioFullSpritePersonaId, StudioVirtualCharacterCustomization["accessoryKey"]>
  > = {
    "line-artist": "pen-wing",
    "studio-cat-mascot": "cat-ears",
    "cgi-director": "vr-visor",
    "action-mocap-actor": "deadline-fire",
    colorist: "beret",
    "sound-letterer": "music-beam",
    "story-writer": "coffee-cup",
    "chief-pd": "headset",
    "bg-architect": "glasses",
    "editorial-chief": "crown",
    "junior-inker": "pen-wing",
    "lighting-director": "star",
  };

  const personaNameplateMap: Partial<
    Record<StudioFullSpritePersonaId, StudioVirtualCharacterCustomization["nameplateKey"]>
  > = {
    "line-artist": "amber",
    "studio-cat-mascot": "sky",
    "cgi-director": "cyber",
    "action-mocap-actor": "rose",
    colorist: "emerald",
    "sound-letterer": "gold",
    "story-writer": "obsidian",
    "chief-pd": "cyber",
    "bg-architect": "sky",
    "editorial-chief": "gold",
    "junior-inker": "amber",
    "lighting-director": "emerald",
  };

  const vfxAuraMap: Readonly<
    Record<
      PracticalCollaboratorLiveUnit["vfxId"],
      Pick<StudioVirtualCharacterCustomization, "auraKey" | "trailKey">
    >
  > = {
    "crimson-ink-slash": { auraKey: "flame", trailKey: "ink-drop" },
    "biophilic-sakura-wind": { auraKey: "lotus", trailKey: "petal" },
    "holo-floating-monitors": { auraKey: "neon", trailKey: "pixel" },
    "fever-lightning-flames": { auraKey: "flame", trailKey: "star" },
    "prism-stardust-burst": { auraKey: "prism", trailKey: "rainbow" },
    "neon-magic-circle": { auraKey: "aurora", trailKey: "music-note" },
    "manga-speedlines": { auraKey: "focus", trailKey: "ink-drop" },
    "collab-tether-beam": { auraKey: "sparkle", trailKey: "star" },
  };

  const actionEmoteMap: Partial<Record<PracticalCollaboratorLiveUnit["actionId"], StudioSpaceEmoteId>> = {
    "victory-jump-cheer": "party",
    "highfive-team-sync": "cheers",
    "awakening-skill-burst": "fireworks",
    "espresso-power-charge": "coffee",
    "whiteboard-laser-pitch": "idea",
    "tablet-combo-draw": "sparkles",
    "dcc-3d-sculpt": "think",
    "sprint-afterimage": "shuffle",
    "walk-stride": "wave",
  };

  const auraTrail = vfxAuraMap[unit.vfxId] ?? { auraKey: "sparkle", trailKey: "star" };
  const customization: StudioVirtualCharacterCustomization = {
    accessoryKey: personaAccessoryMap[unit.personaId] ?? "star",
    auraKey: auraTrail.auraKey,
    trailKey: auraTrail.trailKey,
    nameplateKey: personaNameplateMap[unit.personaId] ?? "emerald",
  };
  const emoteId = actionEmoteMap[unit.actionId] ?? "sparkles";

  return {
    personaId: unit.personaId,
    customization,
    emoteId,
    summaryKo: `${persona.characterNameKo} 프리셋(${customization.accessoryKey} · ${customization.auraKey})과 ${emoteId} 모션을 내 아바타에 동기화했어요.`,
  };
}
