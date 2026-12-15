import { useEffect, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryImageTrashControlsState } from "./use-story-image-trash";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
export function StoryImageTrashControls({ trash, disabled = false }: { readonly trash: StoryImageTrashControlsState; readonly disabled?: boolean }) {
  const bt = useBilingual("studio.story.imageTrashControls");
  const [count, setCount] = useState(20);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const expiry = Math.min(...trash.entries.map((entry) => Date.parse(entry.expiresAtIso)).filter((value) => value > now));
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1, Math.min(60_000, expiry - Date.now())));
    return () => clearTimeout(timer);
  }, [trash.entries, now]);
  const blocked = disabled || trash.busy || trash.loading || !trash.enabled;
  return <details className="min-w-0 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent">{bt("생성·소재 이미지 30일 복원함", "Recover generated and asset images for 30 days")} · {trash.entries.length}</summary>
    <div className="min-w-0 space-y-3 pt-2">
      <p className="text-sm leading-6 text-fg-2">{bt("교체하거나 지우기 전에 생성 원본·생성 정보와 직접 첨부한 소재 참조를 이 기기에 보관합니다. 보관 시각부터 30일 뒤 복원 기한이 끝나며, 목록을 읽을 때 만료 항목을 정리합니다. 복원하면 새 컷·소재가 추가되고 현재 항목은 유지됩니다.", "Generated originals, their metadata and uploaded asset references are stored on this device before replacement or removal. Recovery expires 30 days after archiving; expired items are cleaned up when the list is read. Recovery adds a new panel or asset and preserves current items.")}</p>
      <p className="text-sm leading-6 text-fg-2">{bt("계정·프로젝트별 최대 200장, 원본과 문서 정보 합계 512MiB입니다. 다른 기기에는 동기화되지 않으며 사이트 데이터를 지우면 복원할 수 없습니다.", "Each account and project can retain 200 images and 512 MiB of originals and document metadata. The archive does not sync to another device and cannot survive clearing site data.")}</p>
      <button type="button" className={BUTTON} disabled={blocked} onClick={() => void trash.reload()}>{bt("보관함 다시 읽기", "Reload archive")}</button>
      {(trash.loading || trash.busy) && <p role="status" className="text-sm">{bt(trash.busy ? "원본을 확인하고 있어요…" : "보관 기록을 읽고 있어요…", trash.busy ? "Verifying originals…" : "Reading the archive…")}</p>}
      {trash.error && <p role="alert" className="break-words text-sm">{trash.error}</p>}
      {trash.notice && <p role="status" className="text-sm">{trash.notice}</p>}
      {trash.cleanupPending && <p role="status" className="text-sm">{bt("원본 보관은 확인됐지만 만료 자산의 참조 정리를 마치지 못했어요. 보관함을 다시 읽어 주세요.", "Original retention was verified, but expired asset references could not be cleaned up. Reload the archive.")}</p>}
      {!trash.loading && !trash.error && !trash.entries.length && <p className="text-sm text-fg-2">{bt("아직 보관한 생성 이미지가 없어요.", "There are no archived generated images yet.")}</p>}
      <ul className="min-w-0 space-y-2">{trash.entries.slice(0, count).map((entry) => {
        const expired = now >= Date.parse(entry.expiresAtIso);
        return <li key={entry.id} className="min-w-0 space-y-2 rounded-lg border border-line bg-card p-3">
          <p className="break-words text-sm font-semibold">{entry.label || bt(entry.kind === "cut" ? "컷 원본" : "소재 원본", entry.kind === "cut" ? "Panel original" : "Asset original")}</p>
          <p className="break-words text-xs text-fg-2">{entry.model ?? bt(entry.slot === "asset-original" ? "이전 소재 외형 참조" : "직접 첨부한 소재 참조", entry.slot === "asset-original" ? "Previous asset appearance reference" : "Uploaded asset reference")} · {bt(entry.reason === "removed" ? "삭제 전 보관" : "교체 전 보관", entry.reason === "removed" ? "Archived before removal" : "Archived before replacement")}</p>
          <p className="text-xs text-fg-2">{bt("복원 만료", "Recovery expires")}: <time dateTime={entry.expiresAtIso}>{new Date(entry.expiresAtIso).toLocaleString()}</time></p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={blocked || expired} onClick={() => void trash.previewImage(entry.id)}>{bt("원본·생성 정보 보기", "View original and metadata")}</button>
            <button type="button" className={BUTTON} disabled={blocked || expired} onClick={() => void trash.restore(entry.id)}>{bt("새 항목으로 복원", "Restore as a new item")}</button>
          </div>
        </li>;
      })}</ul>
      {trash.entries.length > count && <button type="button" className={BUTTON} disabled={blocked} onClick={() => setCount((value) => value + 20)}>{bt("20개 더 보기", "Show 20 more")}</button>}
      {trash.preview && <section aria-label={bt("보관 원본 미리보기", "Archived original preview")} className="min-w-0 space-y-2 rounded-lg border border-line bg-card p-3">
        <img src={trash.preview.raster.dataUrl} alt={bt("보관한 원본 이미지", "Archived original image")} className="max-h-80 w-full rounded object-contain" />
        <p className="break-words text-sm">{trash.preview.raster.width} × {trash.preview.raster.height}{trash.preview.image ? ` · ${trash.preview.image.model}${trash.preview.image.provider ? ` · ${trash.preview.image.provider}` : ""}` : ` · ${bt("직접 첨부한 소재 참조", "Uploaded asset reference")}`}</p>
        {trash.preview.image ? <>
          <p className="text-xs text-fg-2"><time dateTime={trash.preview.image.createdAtIso}>{new Date(trash.preview.image.createdAtIso).toLocaleString()}</time></p>
          <textarea readOnly tabIndex={0} aria-label={bt("원본 생성 프롬프트", "Original generation prompt")} value={trash.preview.image.prompt} className="block h-48 min-h-11 w-full min-w-0 max-w-full resize-y overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-card p-2 font-mono text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent" />
          <p className="break-all text-xs text-fg-2">{bt("생성 입력 식별자", "Generation input fingerprint")}: {trash.preview.image.inputFingerprint}</p>
        </> : <p className="text-xs text-fg-2">{bt("직접 첨부한 원본이므로 생성 모델·프롬프트 정보는 없습니다.", "This is an uploaded original and has no generation model or prompt metadata.")}</p>}
        <p className="text-xs text-fg-2">{bt("원래 대사·구도·참조 정보를 함께 복원합니다. 다른 컷을 가리키던 참조는 현재 원고에서 다시 확인해 주세요.", "Original dialogue, composition and references are restored together. Review references to other panels in the current document.")}</p>
        <button type="button" className={BUTTON} onClick={trash.closePreview}>{bt("원본 보기 닫기", "Close original preview")}</button>
      </section>}
    </div>
  </details>;
}
