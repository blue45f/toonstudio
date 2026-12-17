import { useEffect, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { office2dCharacterForAvatarSkin } from "./office2d/office2d-avatar-role";
import { office2dCharacterUrl, office2dLegacyCharacterUrl } from "./office2d/office2d-sprite-catalog";
import { STUDIO_CHARACTER_SKINS } from "./studio-virtual-space-character-skins";
import { isStudioCrewKey, STUDIO_CREW_KEYS } from "./studio-virtual-space-crew-characters";
import "./studio-crew-walk-picker.css";

interface WalkTile { readonly index: number; readonly sheet: string; readonly labelKo: string; readonly labelEn: string }

/** 항구 출연진 17명 + 직군 원화 8종. 칸마다 128×192 걷기 시트(9열×4행)의 아래 방향 줄을 그대로 돌린다. */
export function studioCrewWalkTiles(identity: string): readonly WalkTile[] {
  const tiles: WalkTile[] = [];
  for (const key of STUDIO_CREW_KEYS) {
    const index = STUDIO_CHARACTER_SKINS.findIndex((skin) => skin.key === key);
    const skin = STUDIO_CHARACTER_SKINS[index];
    if (skin) tiles.push({ index, sheet: office2dCharacterUrl(key), labelKo: skin.labelKo, labelEn: skin.labelEn });
  }
  const roles = new Set<string>();
  STUDIO_CHARACTER_SKINS.forEach((skin, index) => {
    if (skin.selectionOnly || isStudioCrewKey(skin.key)) return;
    const role = office2dCharacterForAvatarSkin(index, identity);
    if (isStudioCrewKey(role) || roles.has(role)) return;
    roles.add(role);
    tiles.push({ index, sheet: office2dLegacyCharacterUrl(role), labelKo: skin.labelKo, labelEn: skin.labelEn });
  });
  return tiles;
}

/** 이름 대신 걷는 모습으로 고른다. 한 번 누르면 바로 바뀌고 내 캐릭터가 한 걸음 걷는다. */
export function StudioCrewWalkPicker({ identity, avatarIndex, onSelect, onStep }: {
  readonly identity: string;
  readonly avatarIndex: number;
  readonly onSelect: (index: number) => void;
  readonly onStep?: () => void;
}) {
  const bt = useBilingual("StudioCrewWalkPicker");
  const tiles = useMemo(() => studioCrewWalkTiles(identity), [identity]);
  const [stepping, setStepping] = useState<number | null>(null);
  useEffect(() => {
    if (stepping === null) return undefined;
    const timer = window.setTimeout(() => setStepping(null), 700);
    return () => window.clearTimeout(timer);
  }, [stepping]);
  return <div className="crew-walk-picker" role="group" aria-label={bt("걷는 모습으로 캐릭터 고르기", "Pick a character by their walk")}>
    {tiles.map((tile) => {
      const name = bt(tile.labelKo, tile.labelEn);
      return <button key={tile.index} type="button" className="crew-walk-picker__tile" aria-pressed={tile.index === avatarIndex} aria-label={name} title={name}
        data-stepping={stepping === tile.index || undefined}
        onClick={() => { onSelect(tile.index); setStepping(tile.index); onStep?.(); }}>
        <span className="crew-walk-picker__sprite" style={{ backgroundImage: `url("${tile.sheet}")` }} aria-hidden />
      </button>;
    })}
  </div>;
}
