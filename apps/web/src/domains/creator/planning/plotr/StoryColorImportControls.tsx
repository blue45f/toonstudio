import { useId, useMemo, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STORY_COLOR_BUTTON, STORY_COLOR_FIELD } from "./story-color-control-styles";
import type { StoryColorSharedAsset } from "./story-color-imports";

interface Props {
  readonly disabled: boolean; readonly assets: readonly StoryColorSharedAsset[] | null;
  readonly onClipboard: () => void; readonly onPasteFiles: (files: readonly File[]) => void;
  readonly onBrowse: () => void; readonly onAsset: (asset: StoryColorSharedAsset) => void;
}
export function StoryColorImportControls({ disabled, assets, onClipboard, onPasteFiles, onBrowse, onAsset }: Props) {
  const bt = useBilingual("studio.story.coloring"), id = useId(); const [search, setSearch] = useState("");
  const matching = useMemo(() => (assets ?? []).filter(asset => (asset.name + " " + asset.rights.licenseLabel).normalize("NFKC").toLocaleLowerCase().includes(search.normalize("NFKC").toLocaleLowerCase())), [assets, search]);
  return <details className="min-w-0 rounded-lg border border-line p-3" data-testid="story-color-import-controls">
    <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold">{bt("클립보드·기기 공용 에셋 가져오기", "Import from clipboard or shared device assets")}</summary>
    <div className="min-w-0 space-y-3 pt-2">
      <p className="text-xs leading-5 text-fg-2">{bt("클립보드가 제공한 이미지 사본이나 기기 공용 보관함의 실제 원본을 읽어요. 텍스트 주소는 가져오지 않으며, 원본 해시와 알려진 AI·라이선스 출처를 유지해요. 기기 공용 에셋은 이 브라우저의 다른 작품과 공유돼요.", "Read the image copy supplied by the clipboard or actual originals from shared device storage. Text URLs are not imported. Original hashes and known AI and license origins are retained. Device assets are shared across projects in this browser.")}</p>
      <button type="button" className={STORY_COLOR_BUTTON} disabled={disabled} onClick={onClipboard}>{bt("클립보드 이미지 읽기", "Read clipboard images")}</button>
      <label htmlFor={`${id}-paste`} className="block text-xs">{bt("이미지 붙여넣기 영역", "Image paste area")}<textarea id={`${id}-paste`} className={STORY_COLOR_FIELD + " min-h-22 py-2 placeholder:text-fg-2"} readOnly value="" disabled={disabled} placeholder={bt("이미지를 복사한 뒤 이 영역에서 Ctrl/Cmd+V", "Copy an image, then press Ctrl/Cmd+V here")} onPaste={event => { const files = Array.from(event.clipboardData.files); if (!files.length) return; event.preventDefault(); onPasteFiles(files); }} /></label>
      <button type="button" className={STORY_COLOR_BUTTON} disabled={disabled} onClick={onBrowse}>{bt("기기 공용 에셋 목록 읽기", "Read shared device asset list")}</button>
      {assets !== null && <><label htmlFor={`${id}-search`} className="block text-xs">{bt("에셋 이름·라이선스 검색", "Search asset names and licenses")}<input id={`${id}-search`} type="search" className={STORY_COLOR_FIELD} value={search} disabled={disabled} onChange={event => setSearch(event.target.value)} /></label>
        <p className="text-xs leading-5 text-fg-2">{bt(`입력 한도에 맞는 이미지 ${assets.length}개 · 검색 결과 ${matching.length}개 · 한 번에 최대 50개 표시`, `${assets.length} images fit the import limits · ${matching.length} search results · up to 50 shown at once`)}</p>
        <ul className="max-h-80 space-y-2 overflow-y-auto">{matching.slice(0, 50).map(asset => <li key={asset.id} className="min-w-0 rounded-lg border border-line bg-card p-2"><p className="break-words text-xs font-semibold">{asset.name}</p><p className="py-1 text-xs leading-5 text-fg-2">{asset.width}×{asset.height}px · {asset.rights.licenseLabel || asset.rights.licenseId} · {asset.kind === "ai" || asset.rights.sourceKind === "ai-generated" ? bt("AI 생성 출처", "AI-generated origin") : bt("AI 출처 미확인", "AI origin not established")}</p><button type="button" className={STORY_COLOR_BUTTON} disabled={disabled} onClick={() => onAsset(asset)} aria-label={bt(`${asset.name} 실제 원본 가져오기`, `Import the actual original of ${asset.name}`)}>{bt("이 에셋 원본 가져오기", "Import this asset original")}</button></li>)}</ul>
        {!matching.length && <p className="text-xs text-fg-2">{bt("가져올 수 있는 공용 이미지가 없어요. 파일 입력을 사용하거나 검색어를 바꿔 주세요.", "No eligible shared image was found. Use a file input or change the search.")}</p>}
      </>}
    </div>
  </details>;
}
