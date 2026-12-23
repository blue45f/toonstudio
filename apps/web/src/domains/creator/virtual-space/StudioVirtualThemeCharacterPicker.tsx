import { Check, Search, Compass } from "lucide-react";
import { useState } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioVirtualCharacterPortrait } from "./StudioVirtualCharacterPreview";
import { STUDIO_VIRTUAL_ART_STYLES, type StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import { STUDIO_CHARACTER_SKINS, studioCharacterSkinForArtStyle } from "./studio-virtual-space-character-skins";
import { STUDIO_VIRTUAL_SPACE_AUTO_AVATAR } from "./studio-virtual-space-model";
import { studioSpaceTheme, type StudioSpaceThemeKey } from "./studio-virtual-space-theme";
import { Office2dAvatarPreview } from "./office2d/Office2dAvatarPreview";
import type { StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";

type CharacterFilter = "all" | "theme-match" | "base" | StudioVirtualArtStyleKey;

const CHARACTERS = STUDIO_CHARACTER_SKINS.map((skin, index) => ({ skin, index }));
const THEME_CHARACTERS = CHARACTERS.filter(({ skin }) => skin.selectionOnly && skin.nativeArtStyle);

/**
 * 캐릭터 선택기.
 * - theme: 테마별 대표 캐릭터 6종(추천은 선택을 바꾸지 않는다).
 * - all: 기본·테마 캐릭터를 한 격자에 모으고 스타일 필터 칩으로 좁힌다. 로비와 꾸미기 탭이 같은 선택기를 쓴다.
 * 선택은 사용자의 명시적 클릭만 onSelect(avatarIndex)로 알린다.
 */
export function StudioVirtualThemeCharacterPicker({ artStyle, spaceTheme, stageKind, identity = "preview", avatarIndex, onSelect, mode = "theme", includeAuto = false, compactFilters = false, onPreview }: {
  readonly artStyle: StudioVirtualArtStyleKey;
  readonly spaceTheme?: StudioSpaceThemeKey;
  readonly stageKind?: StudioVirtualStageKind;
  readonly identity?: string;
  readonly avatarIndex: number;
  readonly onSelect: (index: number) => void;
  readonly mode?: "theme" | "all";
  /** 접속 이름으로 캐릭터를 자동 배정하는 선택지를 함께 보여 준다. */
  readonly includeAuto?: boolean;
  /** 스타일 필터 칩을 이름표 하나로 접는다. */
  readonly compactFilters?: boolean;
  /** 손을 올리거나 초점이 간 캐릭터를 알린다. 벗어나면 null. 고르는 것은 아니다. */
  readonly onPreview?: (index: number | null) => void;
}) {
  const bt = useBilingual("StudioVirtualThemeCharacterPicker");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CharacterFilter>("all");
  const activeSpaceTheme = spaceTheme ? studioSpaceTheme(spaceTheme) : null;
  const recommendedKeys = new Set<string>(activeSpaceTheme?.recommendedCharacterKeys ?? []);

  if (mode === "theme") {
    if (!THEME_CHARACTERS.length) return null;
    return <fieldset className="studio-vspace-theme-characters">
      <legend>{bt("테마별 대표 캐릭터", "Characters for each theme")}</legend>
      <p>{bt("마음에 드는 캐릭터를 직접 선택하세요. 배경 테마를 바꿔도 선택한 캐릭터는 유지돼요.", "Choose your character explicitly. Your choice stays when you change the background theme.")}</p>
      <div className="studio-vspace-theme-characters__grid">
        {THEME_CHARACTERS.map(({ skin, index }) => {
          const theme = STUDIO_VIRTUAL_ART_STYLES.find((item) => item.key === skin.nativeArtStyle);
          const matchesTheme = skin.nativeArtStyle === artStyle || recommendedKeys.has(skin.key);
          return <button type="button" key={skin.key} className="studio-vspace-theme-character" aria-pressed={avatarIndex === index}
            aria-label={bt(`${skin.labelKo} 테마 캐릭터 선택`, `Select ${skin.labelEn} theme character`)} onClick={() => onSelect(index)}>
            <span className="studio-vspace-theme-character__preview">{stageKind === "office2d" ? <Office2dAvatarPreview avatarIndex={index} identity={identity} /> : <StudioVirtualCharacterPortrait skin={skin} />}</span>
            <strong>{bt(skin.labelKo, skin.labelEn)}</strong>
            {theme ? <small>{bt(theme.labelKo, theme.labelEn)}</small> : null}
            {matchesTheme ? <em>{bt("현재 테마와 어울려요", "Matches your theme")}</em> : null}
          </button>;
        })}
      </div>
    </fieldset>;
  }
  const filters: readonly { readonly id: CharacterFilter; readonly ko: string; readonly en: string }[] = [
    { id: "all", ko: "전체", en: "All" },
    ...(activeSpaceTheme ? [{ id: "theme-match" as const, ko: `${activeSpaceTheme.labelKo} 추천`, en: `${activeSpaceTheme.labelEn} picks` }] : []),
    { id: "base", ko: "기본", en: "Base" },
    ...STUDIO_VIRTUAL_ART_STYLES.filter((style) => THEME_CHARACTERS.some(({ skin }) => skin.nativeArtStyle === style.key))
      .map((style) => ({ id: style.key, ko: style.labelKo, en: style.labelEn })),
  ];
  const term = query.trim().normalize("NFKC").toLowerCase();
  const shown = CHARACTERS.filter(({ skin }) => filter === "all"
    || (filter === "theme-match" ? recommendedKeys.has(skin.key)
      : filter === "base" ? !skin.nativeArtStyle : skin.nativeArtStyle === filter))
    .filter(({ skin }) => `${skin.labelKo} ${skin.labelEn}`.normalize("NFKC").toLowerCase().includes(term));
  return <fieldset className="studio-vspace-character-picker">
    <legend className={compactFilters ? "sr-only" : undefined}>{bt("내 캐릭터", "My character")}</legend>
    <div className="studio-vspace-character-picker__tools" data-compact={compactFilters || undefined}>
    <label className="studio-vspace-character-picker__search">
      <Search size={16} aria-hidden />
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        aria-label={bt("캐릭터 이름 또는 직무 검색", "Search characters by name or role")}
        placeholder={bt("이름 또는 직무 검색", "Search name or role")} />
    </label>
    {compactFilters ? <MoreMenu label={bt("캐릭터 스타일", "Character style")} text={(() => {
      const current = filters.find((item) => item.id === filter);
      return current ? bt(current.ko, current.en) : bt("전체", "All");
    })()} items={filters.map((item) => ({ id: item.id, label: bt(item.ko, item.en), active: filter === item.id, onSelect: () => setFilter(item.id) }))} />
    : <div className="studio-vspace-character-picker__filters" role="group" aria-label={bt("캐릭터 스타일", "Character style")}>
      {filters.map((item) => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>
        {bt(item.ko, item.en)}
      </button>)}
    </div>}
    </div>
    <div className="studio-vspace-character-picker__grid">
      {includeAuto && filter === "all" && !term ? <button type="button" className="studio-vspace-character-picker__item" data-auto="true"
        aria-pressed={avatarIndex === STUDIO_VIRTUAL_SPACE_AUTO_AVATAR} aria-label={bt("자동 캐릭터 선택", "Select automatic character")}
        onClick={() => onSelect(STUDIO_VIRTUAL_SPACE_AUTO_AVATAR)}>
        <span className="studio-vspace-character-picker__preview"><Compass size={22} aria-hidden /></span>
        <strong>{bt("자동", "Auto")}</strong>
      </button> : null}
      {shown.map(({ skin, index }) => {
        const presented = skin.nativeArtStyle ? skin : studioCharacterSkinForArtStyle(skin, artStyle);
        const selected = avatarIndex === index;
        const recommended = recommendedKeys.has(skin.key);
        return <button key={skin.key} type="button" className="studio-vspace-character-picker__item"
          data-theme-recommended={recommended || undefined} aria-pressed={selected}
          aria-label={bt(`${skin.labelKo} 캐릭터 선택`, `Select ${skin.labelEn} character`)} title={bt(skin.labelKo, skin.labelEn)} data-tooltip-description={bt("누르면 이 캐릭터로 골라요", "Press to choose this character")} onClick={() => onSelect(index)}
          onPointerEnter={() => onPreview?.(index)} onPointerLeave={() => onPreview?.(null)} onFocus={() => onPreview?.(index)} onBlur={() => onPreview?.(null)}>
          <span className="studio-vspace-character-picker__preview">{stageKind === "office2d" ? <Office2dAvatarPreview avatarIndex={index} identity={identity} /> : <StudioVirtualCharacterPortrait skin={presented} />}</span>
          <strong>{bt(skin.labelKo, skin.labelEn)}</strong>
          {recommended ? <small className="studio-vspace-character-picker__badge">{bt("테마 추천", "Theme pick")}</small> : null}
          {selected ? <b className="studio-vspace-character-picker__check" aria-hidden><Check size={12} /></b> : null}
        </button>;
      })}
    </div>
    {!shown.length ? <p role="status" className="studio-vspace-character-picker__empty">
      {bt("조건에 맞는 캐릭터가 없어요.", "No characters match.")}
      <button type="button" onClick={() => { setFilter("all"); setQuery(""); }}>{bt("전체 보기", "Show all")}</button>
    </p> : null}
  </fieldset>;
}
