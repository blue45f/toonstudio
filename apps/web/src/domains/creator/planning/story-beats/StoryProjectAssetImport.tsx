import { useEffect, useMemo, useRef, useState } from "react";
import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_UPDATED_EVENT } from "../../project/project-library-reader";
import { listOpenStorySources, loadPlotrDocument, STUDIO_PLOTR_UPDATED_EVENT } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import { readStoryDocumentIndex, type StoryDocumentSource } from "./story-document-index";
import { storyAssetImage } from "./story-image-generation";
import { canFillStoryAsset, mergeStoryProjectAssets, storyAssetMatches } from "./story-project-assets";

interface SourceProject {
  readonly id: string;
  readonly title: string;
  readonly legacy: boolean;
}

function isSourceAvailable(source: SourceProject): boolean {
  const library = readStudioProjectLibrary(window.localStorage);
  const project = library.projects.find((candidate) => candidate.id === source.id);
  return project ? project.status === "active" : source.legacy && !library.removedProjectIds?.includes(source.id);
}

export function StoryProjectAssetImport({ document, onChange, disabled = false }: {
  readonly document: PlotrDocumentState; readonly onChange: (document: PlotrDocumentState, guard: () => boolean) => void | boolean | Promise<void | boolean>; readonly disabled?: boolean;
}) {
  const bt = useBilingual("studio.story.projectAssets");
  const unavailableSource = () => new Error(bt("원본 작품을 가져올 수 없어요. 작품 목록을 확인해 주세요.", "The source project is unavailable. Check the project list."));
  const latest = useRef({ document, onChange, disabled }); latest.current = { document, onChange, disabled };
  const sequence = useRef(0);
  const mounted = useRef(true);
  const revision = getAuthSessionRevision();
  const [projects, setProjects] = useState<readonly SourceProject[]>([]);
  const [indexError, setIndexError] = useState(false);
  const [selectedProject, setSelectedProject] = useState("");
  const [source, setSource] = useState<{ document: PlotrDocumentState; project: SourceProject } | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [review, setReview] = useState<{
    readonly target: PlotrDocumentState["assets"];
    readonly choices: ReadonlyMap<string, "copy" | "fill">;
  } | null>(null);
  const choices = review?.target === document.assets ? review.choices : undefined;
  const matches = useMemo(() => storyAssetMatches(document.assets), [document.assets]);
  const selected = source?.document.assets.filter((asset) => selectedIds.has(asset.id)) ?? [];
  const unresolved = selected.filter((asset) => matches(asset).length && !choices?.has(asset.id));
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    mounted.current = true;
    let current = true;
    let version = 0;
    const updateProjects = (indexed: readonly StoryDocumentSource[]) => {
      const library = readStudioProjectLibrary(window.localStorage);
      const candidates = new Map<string, SourceProject>();
      const blocked = new Set(library.removedProjectIds);
      for (const project of library.projects) {
        if (project.status === "active") candidates.set(project.id, { id: project.id, title: project.title, legacy: false });
        else blocked.add(project.id);
      }
      const latestByProject = new Map<string, StoryDocumentSource>();
      for (const entry of [...indexed, ...listOpenStorySources()]) {
        const previous = latestByProject.get(entry.projectId);
        if (!previous || Date.parse(previous.updatedAtIso) <= Date.parse(entry.updatedAtIso)) latestByProject.set(entry.projectId, entry);
      }
      for (const entry of latestByProject.values()) {
        if (blocked.has(entry.projectId) || candidates.get(entry.projectId)?.legacy === false) continue;
        if (entry.assetCount > 0) candidates.set(entry.projectId, { id: entry.projectId, title: entry.title || entry.projectId, legacy: true });
      }
      candidates.delete(document.projectId.trim() || "default");
      setProjects([...candidates.values()]);
    };
    let indexed: readonly StoryDocumentSource[] = [];
    const refresh = async () => {
      const request = ++version;
      try {
        updateProjects(indexed);
        const found = await readStoryDocumentIndex();
        if (!current || request !== version) return;
        indexed = found;
        updateProjects(indexed);
        setIndexError(false);
      } catch {
        if (current && request === version) setIndexError(true);
      }
    };
    const refreshAfterSave = (event: Event) => {
      if ((event as CustomEvent<PlotrDocumentState>).detail?.projectId !== document.projectId) void refresh();
    };
    void refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh);
    window.addEventListener(STUDIO_PLOTR_UPDATED_EVENT, refreshAfterSave);
    return () => {
      current = false;
      mounted.current = false;
      window.removeEventListener("storage", refresh);
      window.removeEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh);
      window.removeEventListener(STUDIO_PLOTR_UPDATED_EVENT, refreshAfterSave);
    };
  }, [document.projectId, revision]);
  useEffect(() => {
    sequence.current++;
    setReview(null); setSelectedProject(""); setSource(null); setSelectedIds(new Set()); setBusy(false); setError(null); setNotice(null);
  }, [document.projectId, revision]);
  const load = async () => {
    const project = projects.find(({ id }) => id === selectedProject);
    if (busy || disabled || !project || project.id === document.projectId) return;
    const request = ++sequence.current; const targetProject = document.projectId;
    setBusy(true); setError(null); setNotice(null); setSource(null); setReview(null);
    try {
      if (!isSourceAvailable(project)) throw unavailableSource();
      const loaded = await loadPlotrDocument(project.id);
      if (!mounted.current || sequence.current !== request || latest.current.document.projectId !== targetProject || latest.current.disabled || getAuthSessionRevision() !== revision) return;
      if (loaded.projectId !== project.id || !isSourceAvailable(project)) throw unavailableSource();
      setSource({ document: loaded, project }); setSelectedIds(new Set(loaded.assets.map((asset) => asset.id)));
      if (!loaded.assets.length) setNotice(bt("이 작품에 저장된 콘티 소재가 없어요.", "This project has no saved storyboard assets."));
    } catch (cause) { if (mounted.current && sequence.current === request) setError(cause instanceof Error ? cause.message : bt("다른 작품의 소재를 읽지 못했어요.", "Could not read the other project's assets.")); }
    finally { if (mounted.current && sequence.current === request) setBusy(false); }
  };
  const cancel = () => {
    sequence.current++;
    setBusy(false); setSource(null); setSelectedIds(new Set()); setReview(null); setError(null); setNotice(null);
  };
  const importSelected = async () => {
    if (!source || disabled || busy || !selected.length || unresolved.length || source.document.projectId === document.projectId) return;
    const request = ++sequence.current;
    const active = () => mounted.current && request === sequence.current && getAuthSessionRevision() === revision &&
      latest.current.document.projectId === document.projectId && !latest.current.disabled;
    setError(null); setNotice(null); setBusy(true);
    try {
      if (!isSourceAvailable(source.project)) throw unavailableSource();
      const fresh = await loadPlotrDocument(source.project.id);
      if (!active()) return;
      if (fresh.projectId !== source.project.id || !isSourceAvailable(source.project)) throw unavailableSource();
      const current = latest.current.document;
      if (fresh.updatedAtIso !== source.document.updatedAtIso || fresh.title !== source.document.title ||
          current.assets !== document.assets || JSON.stringify(fresh.assets) !== JSON.stringify(source.document.assets)) {
        setReview(null); setSource(null);
        throw new Error(bt("소재가 변경됐어요. 다시 불러와서 확인해 주세요.", "Assets changed. Reload them and check your choices."));
      }
      const fillTargets = new Map<string, string>();
      for (const asset of selected) {
        const match = matches(asset)[0];
        if (match && choices?.get(asset.id) === "fill") fillTargets.set(asset.id, match.id);
      }
      const nextAssets = mergeStoryProjectAssets(current.assets, selected, fresh.title, fillTargets);
      const changed = nextAssets.filter((asset, index) => asset !== current.assets[index]).length;
      if (!changed) {
        setNotice(bt("기존 소재에 새로 채울 정보가 없어요.", "There are no missing details to fill."));
        return;
      }
      const applied = await latest.current.onChange({ ...current, assets: nextAssets, updatedAtIso: new Date().toISOString() }, active);
      if (!active()) return;
      if (applied === false) throw new Error(bt("가져오지 못했어요. 현재 소재를 확인해 주세요.", "Import failed. Check the current assets."));
      setSource(null); setReview(null); setSelectedIds(new Set());
      setNotice(bt(`${changed}개 소재를 가져왔어요. 기존 컷의 참조는 그대로예요.`, `Imported ${changed} assets. Existing cut references are unchanged.`));
    } catch (cause) {
      if (active()) setError(cause instanceof Error ? cause.message : bt("소재 가져오기에 실패했어요.", "Asset import failed."));
    } finally {
      if (mounted.current && sequence.current === request) setBusy(false);
    }
  };
  const availableProjects = projects.filter((project) => project.id !== document.projectId);
  return <section aria-label={bt("다른 작품의 소재 가져오기", "Import assets from another project")} className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <p className="text-xs leading-relaxed text-fg-2">{bt("다른 작품에서 가져올 소재를 선택해 주세요. 이름이 같으면 별도로 복사하거나 기존 소재의 빈 정보만 채울 수 있어요.", "Choose assets from another project. For matching names, copy separately or fill only missing details.")}</p>
    <label className="grid gap-1">{bt("원본 작품", "Source project")}<select value={selectedProject} disabled={disabled || busy} className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 text-fg" onChange={(event) => { cancel(); setSelectedProject(event.target.value); }}>
      <option value="">{bt("작품 선택", "Choose a project")}</option>{availableProjects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
    </select></label>
    {!availableProjects.length && <p className="text-xs text-fg-2">{bt("가져올 수 있는 다른 작품이 기기 목록에 없어요.", "There are no other available projects in this device's library.")}</p>}
    <button type="button" disabled={disabled || busy || !availableProjects.some(({ id }) => id === selectedProject)} onClick={() => void load()} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold disabled:opacity-50">{busy ? bt("소재 읽는 중…", "Loading assets…") : bt("저장된 소재 불러오기", "Load saved assets")}</button>
    {source && <div className="grid max-h-80 gap-1 overflow-y-auto rounded-lg border border-line p-2">{source.document.assets.map((asset) => {
      const candidates = matches(asset);
      const existing = candidates[0];
      const selectedRow = selectedIds.has(asset.id);
      return <div key={asset.id} className="min-w-0 text-xs">
        <label className="flex min-h-11 min-w-0 items-center gap-2">
          <input type="checkbox" checked={selectedRow} disabled={disabled || busy} className="size-11 shrink-0 accent-accent" onChange={() => {
            const next = new Set(selectedIds);
            if (selectedRow) next.delete(asset.id); else next.add(asset.id);
            setSelectedIds(next);
            const updated = new Map(choices); updated.delete(asset.id);
            setReview({ target: document.assets, choices: updated }); setError(null);
          }} />
          <span className="min-w-0 break-words">{asset.name} · {asset.category === "character" ? bt("인물", "Character") : asset.category === "location" ? bt("장소", "Location") : bt("소품", "Prop")}{storyAssetImage(asset) ? bt(" · 이미지 있음", " · has image") : ""}</span>
        </label>
        {selectedRow && existing && <div className="grid min-w-0 gap-1 rounded-lg bg-card p-2">
          <p className="break-words">{bt("가져올 소재", "Incoming")} · {asset.visualNote || asset.costumeOrMaterial || bt("설명 없음", "No description")}</p>
          {candidates.length === 1 && asset.name.trim() ?
            <p className="break-words">{bt("기존 소재", "Current")} · {existing.visualNote || existing.costumeOrMaterial || bt("설명 없음", "No description")}</p> :
            <p>{bt("대상을 구분할 수 없어 별도로만 복사할 수 있어요.", "The match is ambiguous. Only a separate copy is available.")}</p>}
          <label className="grid min-w-0 gap-1">{bt(`${asset.name} 처리 방법`, `How to import ${asset.name}`)}
            <select className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 text-fg" disabled={disabled || busy}
              value={choices?.get(asset.id) ?? ""} onChange={(event) => {
                const updated = new Map(choices); const value = event.target.value;
                if (value === "copy" || value === "fill") updated.set(asset.id, value); else updated.delete(asset.id);
                setReview({ target: document.assets, choices: updated }); setError(null);
              }}>
              <option value="">{bt("같은 이름의 소재 확인", "Review matching name")}</option>
              <option value="copy">{bt("이름에 번호를 붙여 별도 복사", "Copy with a numbered name")}</option>
              {candidates.length === 1 && asset.name.trim() && canFillStoryAsset(existing, asset) && <option value="fill">{bt("기존 소재의 빈 정보만 채우기", "Fill missing details only")}</option>}
            </select>
          </label>
        </div>}
      </div>;
    })}</div>}
    {unresolved.length > 0 && <p role="status" className="text-xs text-fg-2">{bt(`이름이 겹치는 소재 ${unresolved.length}개의 처리 방법을 선택하거나 체크를 해제해 주세요.`, `Choose how to handle ${unresolved.length} matching names or uncheck those items.`)}</p>}
    {source && <button type="button" disabled={disabled || busy || !selected.length || !!unresolved.length} onClick={() => void importSelected()} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold disabled:opacity-50">{bt(`선택한 ${selected.length}개 소재 가져오기`, `Import ${selected.length} selected assets`)}</button>}
    {(source || busy) && <button type="button" onClick={cancel} className="min-h-11 min-w-11 rounded-lg px-3">{bt("가져오기 취소", "Cancel import")}</button>}
    {notice && <p role="status" className="text-xs text-fg-2">{notice}</p>}{error && <p role="alert" className="break-words text-xs">{error}</p>}
    {indexError && <p className="text-xs text-fg-2">{bt("일부 기기 콘티 목록을 불러오지 못했어요.", "Some storyboard sources could not be loaded from this device.")}</p>}
  </section>;
}
