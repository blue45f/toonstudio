import { Check, UserRound } from "lucide-react";
import { useEffect, useState } from "react";

import { characterNameMatches, movePortraitFocus } from "./character-portrait-navigation";
import { readStudioCharacterPreview, subscribeStudioCharacterPreview, type StudioCharacterAsset } from "./studio-character-asset-library";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface CharacterAssetLibraryActions {
  readonly entries: readonly StudioCharacterAsset[];
  readonly activeId?: string;
  readonly error: string | null;
  readonly busy: boolean;
  readonly create: (name: string) => Promise<boolean>;
  readonly select: (asset: StudioCharacterAsset) => Promise<boolean>;
  readonly reload: () => void;
}

function CharacterAssetThumbnail({ id }: { readonly id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      void readStudioCharacterPreview(id).then(value => {
        if (current === generation) setSrc(value);
      }).catch(() => { if (current === generation) setSrc(null); });
    };
    const unsubscribe = subscribeStudioCharacterPreview(id, refresh);
    refresh();
    return () => { ++generation; unsubscribe(); };
  }, [id]);
  return <span className="character-library__portrait">{src
    ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false}
      onError={() => setSrc(current => current === src ? null : current)} />
    : <UserRound size={25} aria-hidden />}</span>;
}

export function CharacterAssetLibraryControls({ assets, disabled, query, matches, showSave = true }: {
  readonly showSave?: boolean;
  readonly assets: CharacterAssetLibraryActions;
  readonly disabled: boolean;
  readonly query: string;
  readonly matches?: readonly StudioCharacterAsset[];
}) {
  const bt = useBilingual("CharacterAssetLibraryControls");
  const [name, setName] = useState("");
  const entries = matches ?? assets.entries.filter(asset => characterNameMatches(asset.name, query));
  const saveLabel = bt("현재 외형을 새 원고로 저장", "Save this look as a new character");
  const nameLabel = bt("새 캐릭터 이름", "New character name");
  return <section aria-label={bt("저장한 3D 캐릭터", "Saved 3D characters")} aria-busy={assets.busy}>
    {showSave && <form className="character-library__save" aria-label={saveLabel} onSubmit={async event => {
      event.preventDefault();
      if (!disabled && !assets.busy && name.trim() && await assets.create(name)) {
        setName(current => current === name ? "" : current);
      }
    }}>
      <span>{saveLabel}</span>
      <input type="text" aria-label={nameLabel} placeholder={bt("캐릭터 이름", "Character name")} maxLength={80} autoComplete="off"
        value={name} onChange={event => setName(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); }} />
      <button type="submit" className="character-library__import" aria-label={saveLabel} title={saveLabel}
        disabled={disabled || assets.busy || !name.trim()}>
        {bt("저장", "Save")}
      </button>
    </form>}
    {assets.error && <div role="alert" className="px-2 py-1 text-xs text-bad [overflow-wrap:anywhere]">{assets.error}
      <button type="button" className="block min-h-11 min-w-11 underline" disabled={assets.busy} onClick={assets.reload}>{bt("목록 다시 읽기", "Reload list")}</button>
    </div>}
    {entries.length > 0 && <>
      <h4 className="character-library__section-title">{bt("원고 이어하기", "Continue editing")}</h4>
      <ul className="character-library__list" aria-label={bt("저장한 원고", "Saved characters")}>
        {entries.map(asset => <li key={asset.documentId}>
          <button type="button" onKeyDown={movePortraitFocus} aria-pressed={assets.activeId === asset.documentId} disabled={disabled || assets.busy}
            onClick={() => void assets.select(asset)} title={asset.name}>
            <CharacterAssetThumbnail id={asset.documentId} />
            <span className="character-library__name"><strong>{asset.name}</strong></span>
            {assets.activeId === asset.documentId && <Check size={14} aria-hidden className="character-library__check" />}
          </button>
        </li>)}
      </ul>
    </>}
  </section>;
}
