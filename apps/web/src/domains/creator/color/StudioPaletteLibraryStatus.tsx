import { frozenStatusText } from "../studio-library-export-status-i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioPaletteLibraryPlaceholder({ loading }: { readonly loading: boolean }) {
  return (
    <p role={loading ? "status" : undefined} className="rounded-lg border border-dashed border-line px-3 py-5 text-center text-xs leading-relaxed text-fg-3">
      {loading ? frozenStatusText("studio.frozenStatus.palette.storageChecking", "저장된 팔레트를 불러오는 중이에요") : (
        <>
          {frozenStatusText("studio.frozenStatus.palette.emptyTitle", "아직 저장된 팔레트가 없어요.")}
          <br />
          {frozenStatusText("studio.frozenStatus.palette.emptyDesc", "GPL, Adobe, JASC, CSS, JSON 파일을 가져오거나 최근 색으로 시작하세요.")}
        </>
      )}
    </p>
  );
}

export function StudioPaletteLibrarySearchEmpty({ onReset }: { readonly onReset: () => void }) {
  const bt = useBilingual("studio.paletteLibrary");
  return (
    <p className="px-3 py-5 text-center text-xs leading-relaxed text-fg-3">
      {bt("검색 결과가 없어요.", "No palettes found.")}{" "}
      <button type="button" onClick={onReset} className="font-semibold text-accent underline underline-offset-2 pointer-coarse:min-h-11">{bt("검색 초기화", "Clear the search")}</button>
    </p>
  );
}
