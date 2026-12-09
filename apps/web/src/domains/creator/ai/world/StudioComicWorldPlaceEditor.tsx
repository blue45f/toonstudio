import { useEffect, useRef, useState } from "react";
import { COMIC_WORLD_REFERENCE_MAX_CHARS, type StudioComicWorldPlace } from "@toonstudio/contracts/studio-comic-world";
import { isPortableCanonReference } from "@toonstudio/contracts/studio-character-canon";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const FIELD = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 py-2 text-sm";
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const lines = (value: string) => value.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);

export function StudioComicWorldPlaceEditor({ place, onSave, onClose, disabled = false }: {
  readonly place: StudioComicWorldPlace;
  readonly onSave: (next: StudioComicWorldPlace) => Promise<void>;
  readonly onClose: () => void;
  readonly disabled?: boolean;
}) {
  const bt = useBilingual("StudioComicWorldPlaceEditor");
  const [draft, setDraft] = useState(place);
  const [aliases, setAliases] = useState(place.aliases.join("\n"));
  const [anchors, setAnchors] = useState(place.visualAnchors.join("\n"));
  const [busy, setBusy] = useState(false);
  const blocked = busy || disabled;
  const [error, setError] = useState<string | null>(null);
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  const reader = useRef<FileReader | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; reader.current?.abort(); }; }, []);
  const patch = (next: Partial<StudioComicWorldPlace>) => setDraft(current => ({ ...current, ...next }));

  function loadFile(file?: File) {
    if (!file || pending.current || disabled) return;
    if (!/^image\/(?:png|jpeg|webp|gif)$/u.test(file.type) || file.size > COMIC_WORLD_REFERENCE_MAX_CHARS * 0.75) {
      setError(bt("PNG·JPEG·WebP·GIF 이미지 중 1.5 MiB 이내 파일을 선택해 주세요.", "Choose a PNG, JPEG, WebP, or GIF file no larger than 1.5 MiB.")); return;
    }
    pending.current = true; setBusy(true); setError(null);
    const next = new FileReader(); reader.current = next;
    next.onload = () => {
      if (!mounted.current) return;
      if (typeof next.result === "string" && next.result.length <= COMIC_WORLD_REFERENCE_MAX_CHARS) patch({ referenceImage: next.result });
      else setError(bt("변환한 이미지가 너무 커요. 더 작은 파일을 선택해 주세요.", "The converted image is too large. Choose a smaller file."));
    };
    next.onerror = () => { if (mounted.current) setError(bt("이미지를 읽지 못했어요. 다시 선택해 주세요.", "Could not read the image. Please select it again.")); };
    next.onloadend = () => { pending.current = false; if (mounted.current) setBusy(false); };
    next.readAsDataURL(file);
  }

  async function save() {
    if (pending.current || disabled) return;
    pending.current = true; setBusy(true); setError(null);
    try { await onSave({ ...draft, aliases: lines(aliases), visualAnchors: lines(anchors) }); }
    catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : bt("장소를 저장하지 못했어요.", "Could not save the place.")); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }

  return <form className="space-y-3 rounded-xl border border-line bg-panel p-4 [word-break:keep-all]" onSubmit={event => { event.preventDefault(); void save(); }}>
    <h4 className="font-semibold">{bt("장소 설정", "Place settings")}</h4>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-11 w-11 shrink-0 accent-accent" checked={draft.locked} disabled={blocked} onChange={event => patch({ locked: event.target.checked })} />{bt("장소 묘사 고정", "Lock place description")}</label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm">{bt("장소 이름 · 80자", "Place name · 80 characters")}<input className={FIELD} value={draft.name} disabled={blocked || draft.locked} onChange={event => patch({ name: event.target.value })} required /></label>
      <label className="block text-sm">{bt("별칭 · 한 줄에 하나, 최대 8개", "Aliases · one per line, up to 8")}<textarea rows={2} className={FIELD} value={aliases} disabled={blocked || draft.locked} onChange={event => setAliases(event.target.value)} /></label>
    </div>
    <label className="block text-sm">{bt("장소 묘사 · 4,000자", "Place description · 4,000 characters")}<textarea rows={4} className={FIELD} value={draft.description} disabled={blocked || draft.locked} onChange={event => patch({ description: event.target.value })} /></label>
    <label className="block text-sm">{bt("반복해서 유지할 시각적 특징 · 한 줄에 하나, 최대 16개", "Recurring visual details · one per line, up to 16")}<textarea rows={3} className={FIELD} value={anchors} disabled={blocked || draft.locked} onChange={event => setAnchors(event.target.value)} /></label>
    <label className="block text-sm">{bt("장소 참조 이미지 파일", "Place reference image file")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className={`${FIELD} overflow-hidden file:mr-2 file:min-h-11 file:rounded file:border-0 file:bg-panel file:px-2 file:text-fg`} disabled={blocked || draft.locked} onChange={event => loadFile(event.target.files?.[0])} /></label>
    <label className="block text-sm">{bt("참조 이미지 주소 · 선택", "Reference image URL · optional")}<input className={FIELD} value={draft.referenceImage?.startsWith("data:") ? "" : draft.referenceImage ?? ""}
      placeholder={draft.referenceImage?.startsWith("data:") ? bt("업로드한 이미지 사용 중", "Using uploaded image") : "https://…"}
      disabled={blocked || draft.locked} onChange={event => patch({ referenceImage: event.target.value || null })} /></label>
    {draft.referenceImage && <div className="flex flex-wrap items-center gap-3">
      {isPortableCanonReference(draft.referenceImage) && failedPreview !== draft.referenceImage && <img src={draft.referenceImage} alt={bt("장소 참조 미리보기", "Place reference preview")} className="max-h-40 w-32 max-w-full rounded-lg object-contain" onError={() => setFailedPreview(draft.referenceImage)} />}
      <button type="button" className={BUTTON} disabled={blocked || draft.locked} onClick={() => patch({ referenceImage: null })}>{bt("참조 이미지 해제", "Clear reference image")}</button>
      {failedPreview === draft.referenceImage && <p className="text-sm text-warn">{bt("이미지를 읽지 못했어요. 주소를 확인하거나 파일을 올려 주세요.", "Could not read the image. Check the URL or upload a file.")}</p>}
    </div>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm">{bt("자료 사용 권한", "Usage rights")}<select className={FIELD} value={draft.rightsStatus} disabled={blocked} onChange={event => {
        const value = event.target.value;
        if (value === "allowed" || value === "review_required" || value === "blocked") patch({ rightsStatus: value, canSendToExternalProvider: value === "allowed" && draft.canSendToExternalProvider });
      }}><option value="review_required">{bt("확인 필요", "Needs review")}</option><option value="allowed">{bt("사용 가능", "Allowed")}</option><option value="blocked">{bt("사용 금지", "Blocked")}</option></select></label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-11 w-11 shrink-0 accent-accent" checked={draft.canSendToExternalProvider} disabled={blocked || draft.rightsStatus !== "allowed"} onChange={event => patch({ canSendToExternalProvider: event.target.checked })} />{bt("이 장소와 참조를 이미지 AI에 보내도 됨", "Allow this place and reference to be sent to image AI")}</label>
    </div>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-11 w-11 shrink-0 accent-accent" checked={draft.active} disabled={blocked} onChange={event => patch({ active: event.target.checked })} />{bt("장소 사용 중", "Place is active")}</label>
    <div className="flex flex-wrap gap-2"><button type="submit" className={BUTTON} disabled={blocked}>{busy ? bt("저장 중…", "Saving…") : bt("장소 저장", "Save place")}</button>
      <button type="button" className={BUTTON} disabled={busy} onClick={onClose}>{bt("닫기", "Close")}</button></div>
    {error && <p role="alert" className="break-words text-sm text-bad">{error}</p>}
  </form>;
}
