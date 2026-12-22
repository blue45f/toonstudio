import { useEffect, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { office2dCharacterForAvatarSkin } from "./office2d/office2d-avatar-role";
import { office2dCharacterUrl, office2dLegacyCharacterUrl } from "./office2d/office2d-sprite-catalog";
import { STUDIO_CHARACTER_SKINS } from "./studio-virtual-space-character-skins";
import { isStudioCrewKey, STUDIO_CREW_KEYS } from "./studio-virtual-space-crew-characters";
import "./studio-crew-walk-picker.css";

type CrewRoleFilter = "all" | "art" | "story-pd" | "stage-3d" | "support";

interface WalkTile {
  readonly index: number;
  readonly sheet: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly category: Exclude<CrewRoleFilter, "all">;
}

function classifyCrewRole(labelKo: string, labelEn: string): Exclude<CrewRoleFilter, "all"> {
  const text = `${labelKo} ${labelEn}`;
  if (/3d|배경|식자|타이포|model|background|letter/iu.test(text)) return "stage-3d";
  if (/pd|기획|스토리|콘티|편집|검수|감독|writer|story|editor|producer|director/iu.test(text)) return "story-pd";
  if (/작화|선화|채색|작가|아티스트|어시|artist|color|ink|illust/iu.test(text)) return "art";
  return "support";
}

/** 항구 출연진 17명 + 직군 원화 8종. 칸마다 128×192 걷기 시트(9열×4행)를 방향별로 실시간 재생한다. */
function studioCrewWalkTiles(identity: string): readonly WalkTile[] {
  const tiles: WalkTile[] = [];
  for (const key of STUDIO_CREW_KEYS) {
    const index = STUDIO_CHARACTER_SKINS.findIndex((skin) => skin.key === key);
    const skin = STUDIO_CHARACTER_SKINS[index];
    if (skin) {
      tiles.push({
        index,
        sheet: office2dCharacterUrl(key),
        labelKo: skin.labelKo,
        labelEn: skin.labelEn,
        category: classifyCrewRole(skin.labelKo, skin.labelEn),
      });
    }
  }
  const roles = new Set<string>();
  STUDIO_CHARACTER_SKINS.forEach((skin, index) => {
    if (skin.selectionOnly || isStudioCrewKey(skin.key)) return;
    const role = office2dCharacterForAvatarSkin(index, identity);
    if (isStudioCrewKey(role) || roles.has(role)) return;
    roles.add(role);
    tiles.push({
      index,
      sheet: office2dLegacyCharacterUrl(role),
      labelKo: skin.labelKo,
      labelEn: skin.labelEn,
      category: classifyCrewRole(skin.labelKo, skin.labelEn),
    });
  });
  return tiles;
}

const FACING_OPTIONS: readonly { readonly row: 0 | 1 | 2 | 3; readonly glyph: string; readonly ko: string; readonly en: string }[] = [
  { row: 0, glyph: "↓", ko: "정면 보행", en: "Front walk" },
  { row: 1, glyph: "←", ko: "좌측 보행", en: "Left walk" },
  { row: 2, glyph: "→", ko: "우측 보행", en: "Right walk" },
  { row: 3, glyph: "↑", ko: "후면 보행", en: "Back walk" },
];

const ROLE_FILTERS: readonly { readonly key: CrewRoleFilter; readonly ko: string; readonly en: string }[] = [
  { key: "all", ko: "전체", en: "All" },
  { key: "art", ko: "작화·채색", en: "Art & Color" },
  { key: "story-pd", ko: "기획·연출", en: "Story & PD" },
  { key: "stage-3d", ko: "3D·배경·식자", en: "3D & Lettering" },
  { key: "support", ko: "운영·지원", en: "Studio Ops" },
];

/** 이름 대신 걷는 모습으로 고른다. 4방향 회전 프리뷰와 직군 필터를 지원하며 한 번 누르면 즉시 바뀐다. */
export function StudioCrewWalkPicker({
  identity,
  avatarIndex,
  onSelect,
  onStep,
}: {
  readonly identity: string;
  readonly avatarIndex: number;
  readonly onSelect: (index: number) => void;
  readonly onStep?: () => void;
}) {
  const bt = useBilingual("StudioCrewWalkPicker");
  const tiles = useMemo(() => studioCrewWalkTiles(identity), [identity]);
  const [stepping, setStepping] = useState<number | null>(null);
  const [facingRow, setFacingRow] = useState<0 | 1 | 2 | 3>(0);
  const [roleFilter, setRoleFilter] = useState<CrewRoleFilter>("all");

  useEffect(() => {
    if (stepping === null) return undefined;
    const timer = window.setTimeout(() => setStepping(null), 700);
    return () => window.clearTimeout(timer);
  }, [stepping]);

  const selectedTile = useMemo(
    () => tiles.find((tile) => tile.index === avatarIndex) ?? tiles[0] ?? null,
    [avatarIndex, tiles],
  );

  const visibleTiles = useMemo(
    () => (roleFilter === "all" ? tiles : tiles.filter((tile) => tile.category === roleFilter)),
    [roleFilter, tiles],
  );

  return (
    <div className="crew-walk-picker-shell">
      <div className="crew-walk-picker__header">
        <div className="crew-walk-picker__active">
          <span className="crew-walk-picker__active-kicker">{bt("선택 캐릭터", "Active character")}</span>
          <strong className="crew-walk-picker__active-name">
            {selectedTile ? bt(selectedTile.labelKo, selectedTile.labelEn) : bt("자동 배정", "Auto")}
          </strong>
        </div>
        <div className="crew-walk-picker__facings" role="group" aria-label={bt("보행 방향 미리보기", "Walk facing preview")}>
          {FACING_OPTIONS.map((opt) => (
            <button
              key={opt.row}
              type="button"
              className="crew-walk-picker__facing-btn"
              aria-pressed={facingRow === opt.row}
              aria-label={bt(opt.ko, opt.en)}
              title={bt(opt.ko, opt.en)}
              onClick={() => setFacingRow(opt.row)}
            >
              {opt.glyph}
            </button>
          ))}
        </div>
      </div>

      <div className="crew-walk-picker__filters" role="group" aria-label={bt("직군 필터", "Role filter")}>
        {ROLE_FILTERS.map((filter) => (
          <button
            key={filter.key}
            type="button"
            className="crew-walk-picker__filter-chip"
            aria-pressed={roleFilter === filter.key}
            onClick={() => setRoleFilter(filter.key)}
          >
            {bt(filter.ko, filter.en)}
          </button>
        ))}
      </div>

      <div
        className="crew-walk-picker"
        data-facing-row={facingRow}
        role="group"
        aria-label={bt("걷는 모습으로 캐릭터 고르기", "Pick a character by their walk")}
      >
        {visibleTiles.map((tile) => {
          const name = bt(tile.labelKo, tile.labelEn);
          return (
            <button
              key={tile.index}
              type="button"
              className="crew-walk-picker__tile"
              aria-pressed={tile.index === avatarIndex}
              aria-label={name}
              title={name}
              data-stepping={stepping === tile.index || undefined}
              onClick={() => {
                onSelect(tile.index);
                setStepping(tile.index);
                onStep?.();
              }}
            >
              <span
                className="crew-walk-picker__sprite"
                style={{ backgroundImage: `url("${tile.sheet}")` }}
                aria-hidden
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
