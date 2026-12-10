import { useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { StudioLocalToolImportAuthorityContext } from "../toolchain/studio-local-tool-import-authority";
import type { StudioBg3dImageFacing } from "./studio-bg3d-image-character-format";

export interface StudioBg3dImageCharacterPanelProps {
  readonly scopeKey: string; readonly rightsKey: string; readonly disabled?: boolean; readonly importing?: boolean;
  readonly onFile: (file: File, signal: AbortSignal) => Promise<boolean>; readonly onImported?: () => void;
}
const INPUT = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 text-sm text-fg";
const BUTTON = "min-h-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40";
function subscribeAuth(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

/** 이미지 변환 결과도 같은 문서·권리·편집 권한의 정규 GLB 가져오기에만 전달한다. */
export function StudioBg3dImageCharacterPanel({ scopeKey, rightsKey, disabled = false, importing = false, onFile, onImported }: StudioBg3dImageCharacterPanelProps) {
  const bt = useBilingual("StudioBg3dImageCharacterPanel"), id = useId();
  const authority = useContext(StudioLocalToolImportAuthorityContext), layout = useContext(StudioDocumentLayoutContext), runtime = useContext(StudioDocumentRuntimeContext);
  const authRevision = useSyncExternalStore(subscribeAuth, getAuthSessionRevision, getAuthSessionRevision), actor = getAuthUserId();
  const ticket = authority?.capture();
  const owner = JSON.stringify([actor, authRevision, scopeKey, layout?.documentKey, layout?.projectId, layout?.documentId, layout?.draftId, runtime?.instanceId, ticket]);
  const [file, setFile] = useState<File | null>(null), [height, setHeight] = useState("1.7");
  const [trim, setTrim] = useState(true), [facing, setFacing] = useState<StudioBg3dImageFacing>("upright");
  const [expanded, setExpanded] = useState(false), [busy, setBusy] = useState(false), [notice, setNotice] = useState<string | null>(null), [failed, setFailed] = useState(false);
  const activeRef = useRef<{ controller: AbortController; publishing: boolean; invalidated: boolean } | null>(null), mounted = useRef(false), previousOwner = useRef(owner);
  const latest = useRef({ owner, rightsKey, disabled, importing, authority }); latest.current = { owner, rightsKey, disabled, importing, authority };
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; activeRef.current?.controller.abort(); }; }, []);
  useLayoutEffect(() => {
    const active = activeRef.current;
    if (active) { active.invalidated = true; active.controller.abort(); setFailed(false); setNotice(bt("작업 대상이나 이용 권리가 바뀌어 이전 결과는 적용하지 않아요.", "The target or usage rights changed. The previous result will not be applied.")); }
    if (previousOwner.current !== owner) setFile(null);
    previousOwner.current = owner;
  }, [owner, rightsKey, disabled, authority?.locked, bt]);
  useLayoutEffect(() => { if (importing && activeRef.current && !activeRef.current.publishing) activeRef.current.controller.abort(); }, [importing]);
  const heightMetres = Number(height), validHeight = height.trim() !== "" && Number.isFinite(heightMetres) && heightMetres >= 0.01 && heightMetres <= 100;
  const locked = disabled || importing || busy || authority?.locked === true;

  const run = async () => {
    if (locked || !file || !validHeight || activeRef.current || (authority && (ticket === undefined || !authority.isCurrent(ticket)))) return;
    const active = { controller: new AbortController(), publishing: false, invalidated: false }; activeRef.current = active;
    const owns = () => mounted.current && activeRef.current === active && !active.invalidated && latest.current.owner === owner
      && latest.current.rightsKey === rightsKey && !latest.current.disabled && !latest.current.authority?.locked
      && (!latest.current.importing || active.publishing) && getAuthUserId() === actor && getAuthSessionRevision() === authRevision
      && (!authority || (ticket !== undefined && latest.current.authority === authority && authority.isCurrent(ticket)));
    setBusy(true); setFailed(false); setNotice(bt("이미지의 투명도와 크기를 확인하고 있어요.", "Checking image transparency and dimensions."));
    try {
      const { prepareStudioBg3dImageCharacter } = await import("./studio-bg3d-image-character-import");
      active.controller.signal.throwIfAborted();
      const prepared = await prepareStudioBg3dImageCharacter(file, { trim, heightMetres, facing }, active.controller.signal);
      if (!owns() || active.controller.signal.aborted) return;
      active.publishing = true;
      const accepted = await onFile(prepared, active.controller.signal);
      if (!owns()) return;
      if (accepted) setNotice(bt("이미지 캐릭터를 모델 보관함과 장면에 추가했어요.", "Added the image character to the model library and scene."));
      else if (active.controller.signal.aborted) setNotice(bt("가져오기를 취소했어요. 이미 저장된 결과는 모델 보관함에서 확인할 수 있어요.", "Import was cancelled. Any model already saved remains in the library."));
      else throw new Error(bt("모델 검증 또는 이용 권리 확인을 완료하지 못했어요.", "Model validation or rights verification could not be completed."));
    } catch (error) {
      if (!owns()) return;
      if (active.controller.signal.aborted) { setFailed(false); setNotice(bt("이미지 가져오기를 취소했어요.", "Image import was cancelled.")); }
      else { setFailed(true); setNotice(error instanceof Error
        ? bt(error.message, "The image could not be imported. Check its static PNG/JPEG/WebP format, size, visible pixels and model usage rights.")
        : bt("이미지를 가져오지 못했어요.", "The image could not be imported.")); }
    } finally {
      const consume = active.publishing && owns();
      if (activeRef.current === active) { activeRef.current = null; if (mounted.current) setBusy(false); }
      if (consume) onImported?.();
    }
  };

  return <section aria-labelledby={`${id}-title`} className="mt-3 min-w-0 rounded-xl border border-line bg-card p-3 [word-break:keep-all]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id={`${id}-title`} className="text-sm font-bold text-fg">{bt("이미지 캐릭터", "Image character")}</h4>
      <button type="button" className={BUTTON} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? bt("접기", "Collapse") : bt("이미지 열기", "Open image")}</button>
    </div>
    {expanded ? <div aria-busy={busy} className="mt-3 space-y-3">
      <p className="text-xs leading-5 text-fg-3">{bt("PNG·JPEG·정지 WebP를 3D 장면의 이미지 판으로 배치해요. 각 변 4096px·16MiB까지, 위에서 입력한 이용 권리를 적용해요.", "Place a PNG, JPEG or static WebP as an image plane. Up to 4096px per edge and 16MiB. The usage rights entered above apply.")}</p>
      <fieldset disabled={locked} className="m-0 min-w-0 space-y-3 border-0 p-0">
        <label className="block text-xs text-fg-2"><span>{bt("캐릭터 이미지", "Character image")}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className={`${INPUT} mt-1 py-2`} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setNotice(null); }} />
        </label>
        <label className="block text-xs text-fg-2"><span>{bt("키 (m)", "Height (m)")}</span>
          <input type="number" min="0.01" max="100" step="0.1" inputMode="decimal" value={height} aria-invalid={!validHeight} className={`${INPUT} mt-1`} onChange={(event) => setHeight(event.target.value)} />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2"><input type="checkbox" checked={trim} onChange={(event) => setTrim(event.target.checked)} /><span>{bt("투명 여백을 자르고 발을 바닥에 맞추기", "Trim transparent borders and place the feet on the ground")}</span></label>
        <label className="block text-xs text-fg-2"><span>{bt("표시 방향", "Facing")}</span>
          <select data-select-native className={`${INPUT} mt-1`} value={facing} onChange={(event) => { const mode = event.target.value; if (mode === "fixed" || mode === "upright" || mode === "camera") setFacing(mode); }}>
            <option value="upright">{bt("세운 채 카메라 바라보기", "Face camera while upright")}</option><option value="camera">{bt("화면 방향 따라가기", "Align with camera plane")}</option><option value="fixed">{bt("고정 방향", "Fixed orientation")}</option>
          </select>
        </label>
        <button type="button" className={`${BUTTON} w-full`} disabled={!file || !validHeight} onClick={() => { void run(); }}>{bt("이미지 캐릭터 가져오기", "Import image character")}</button>
      </fieldset>
      {busy ? <button type="button" className={`${BUTTON} w-full`} onClick={() => activeRef.current?.controller.abort()}>{bt("이미지 가져오기 취소", "Cancel image import")}</button> : null}
      {notice ? <p role={failed ? "alert" : "status"} className="text-xs leading-5 text-fg-2">{notice}</p> : null}
    </div> : null}
  </section>;
}
