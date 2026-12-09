import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, type StudioProjectLibraryEntry } from "../../studio-project-library-reader";
import { loadPlotrDocument } from "./plotr-device-store";
import type { PlotrDocumentState } from "./plotr-types";
import { storyAssetImage } from "./story-image-generation";
import { mergeStoryProjectAssets } from "./story-project-assets";

export function StoryProjectAssetImport({ document, onChange, disabled = false }: {
  readonly document: PlotrDocumentState; readonly onChange: (document: PlotrDocumentState) => void; readonly disabled?: boolean;
}) {
  const bt = useBilingual("studio.story.projectAssets");
  const latest = useRef({ document, onChange, disabled }); latest.current = { document, onChange, disabled };
  const sequence = useRef(0);
  const mounted = useRef(true);
  const [projects, setProjects] = useState<readonly StudioProjectLibraryEntry[]>([]);
  const [selectedProject, setSelectedProject] = useState("");
  const [source, setSource] = useState<PlotrDocumentState | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    mounted.current = true;
    const refresh = () => {
      try { setProjects(readStudioProjectLibrary(window.localStorage).projects.filter((project) => project.status === "active")); }
      catch (cause) { setError(cause instanceof Error ? cause.message : bt("기기 작품 목록을 읽지 못했어요.", "Could not read the device project list.")); }
    };
    refresh(); window.addEventListener("storage", refresh); window.addEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh);
    return () => { mounted.current = false; window.removeEventListener("storage", refresh); window.removeEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh); };
  }, [bt]);
  useEffect(() => { sequence.current++; setSource(null); setSelectedIds(new Set()); setBusy(false); }, [document.projectId]);
  const load = async () => {
    if (busy || disabled || !selectedProject || selectedProject === document.projectId) return;
    const request = ++sequence.current; const targetProject = document.projectId;
    setBusy(true); setError(null); setNotice(null); setSource(null);
    try {
      const loaded = await loadPlotrDocument(selectedProject);
      if (!mounted.current || sequence.current !== request || latest.current.document.projectId !== targetProject || latest.current.disabled) return;
      setSource(loaded); setSelectedIds(new Set(loaded.assets.map((asset) => asset.id)));
      if (!loaded.assets.length) setNotice(bt("이 작품에 저장된 콘티 소재가 없어요.", "This project has no saved storyboard assets."));
    } catch (cause) { if (mounted.current && sequence.current === request) setError(cause instanceof Error ? cause.message : bt("다른 작품의 소재를 읽지 못했어요.", "Could not read the other project's assets.")); }
    finally { if (mounted.current && sequence.current === request) setBusy(false); }
  };
  const importSelected = () => {
    if (!source || disabled || busy || !selectedIds.size || source.projectId === document.projectId) return;
    setError(null); setNotice(null);
    try {
      const current = latest.current.document;
      const available = readStudioProjectLibrary(window.localStorage).projects.some((project) => project.id === source.projectId && project.status === "active");
      if (!available) throw new Error(bt("원본 작품이 보관되거나 삭제되었어요. 작품 목록을 확인해 주세요.", "The source project was archived or deleted. Check the project list."));
      const assets = source.assets.filter((asset) => selectedIds.has(asset.id));
      const nextAssets = mergeStoryProjectAssets(current.assets, assets, source.title);
      latest.current.onChange({ ...current, assets: nextAssets, updatedAtIso: new Date().toISOString() });
      setNotice(bt(`${assets.length}개 소재를 가져왔어요. 같은 종류·이름의 기존 소재는 빈 정보만 채웠어요.`, `Imported ${assets.length} assets. Existing assets with the same category and name only had empty fields filled.`));
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("소재 가져오기에 실패했어요.", "Asset import failed.")); }
  };
  const availableProjects = projects.filter((project) => project.id !== document.projectId);
  return <section aria-label={bt("다른 작품의 소재 가져오기", "Import assets from another project")} className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <p className="text-xs leading-relaxed text-fg-2">{bt("이 기기에 저장된 다른 작품의 실제 콘티 소재를 선택해요. 같은 종류·이름의 소재는 기존 이미지와 편집 내용을 유지해요.", "Choose actual storyboard assets saved in another project on this device. Existing images and edits are retained for matching categories and names.")}</p>
    <label className="grid gap-1">{bt("원본 작품", "Source project")}<select value={selectedProject} disabled={disabled || busy} className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 text-fg" onChange={(event) => { sequence.current++; setSelectedProject(event.target.value); setSource(null); setSelectedIds(new Set()); }}>
      <option value="">{bt("작품 선택", "Choose a project")}</option>{availableProjects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
    </select></label>
    {!availableProjects.length && <p className="text-xs text-fg-2">{bt("가져올 수 있는 다른 작품이 기기 목록에 없어요.", "There are no other available projects in this device's library.")}</p>}
    <button type="button" disabled={disabled || busy || !selectedProject} onClick={() => void load()} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold disabled:opacity-50">{busy ? bt("소재 읽는 중…", "Loading assets…") : bt("저장된 소재 불러오기", "Load saved assets")}</button>
    {source && <div className="grid max-h-80 gap-1 overflow-y-auto rounded-lg border border-line p-2">{source.assets.map((asset) => <label key={asset.id} className="flex min-h-11 min-w-0 items-center gap-2 text-xs">
      <input type="checkbox" checked={selectedIds.has(asset.id)} disabled={disabled || busy} className="size-11 shrink-0 accent-accent" onChange={() => setSelectedIds((previous) => { const next = new Set(previous); if (next.has(asset.id)) next.delete(asset.id); else next.add(asset.id); return next; })} />
      <span className="min-w-0 break-words">{asset.name} · {asset.category === "character" ? bt("인물", "Character") : asset.category === "location" ? bt("장소", "Location") : bt("소품", "Prop")}{storyAssetImage(asset) ? bt(" · 이미지 있음", " · has image") : ""}</span>
    </label>)}</div>}
    {source && <button type="button" disabled={disabled || busy || !selectedIds.size} onClick={importSelected} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold disabled:opacity-50">{bt(`선택한 ${selectedIds.size}개 소재 가져오기`, `Import ${selectedIds.size} selected assets`)}</button>}
    {notice && <p role="status" className="text-xs text-fg-2">{notice}</p>}{error && <p role="alert" className="break-words text-xs">{error}</p>}
  </section>;
}
