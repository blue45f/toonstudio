import { useEffect, useRef, useState } from "react";
import type { StudioComicWorldDocument } from "@toonstudio/contracts/studio-comic-world";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioWorldLore } from "../../planning/studio-world-lore";
import type { StudioLoreStarterPack } from "../../planning/studio-world-lore-starter-packs";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { readStudioComicWorldLibrary } from "./studio-comic-world-store";
import { comicWorldLoreCandidates, importStudioComicWorldDevice, importStudioComicWorldLore, readStudioComicWorldProjectLore } from "./studio-comic-world-import";
import type { StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
type Source = { readonly kind: "device"; readonly document: StudioComicWorldDocument }
  | { readonly kind: "lore"; readonly lore: StudioWorldLore };

export function StudioComicWorldImports({ library, nativeProjectId, workId }: {
  readonly library: StudioComicWorldLibraryController;
  readonly nativeProjectId?: string | null;
  readonly workId?: string | null;
}) {
  const bt = useBilingual("StudioComicWorldImports");
  const [source, setSource] = useState<Source | null>(null);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [packs, setPacks] = useState<readonly StudioLoreStarterPack[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const latest = useRef(library); latest.current = library;
  const choices = source?.kind === "device"
    ? [...source.document.places.map(place => ({ id: place.id, label: place.name })), ...source.document.rules.map(rule => ({ id: rule.id, label: rule.text }))]
    : source ? comicWorldLoreCandidates(source.lore, workId).map(entry => ({ id: entry.id, label: entry.name })) : [];

  async function run(action: () => Promise<Source | null>) {
    if (pending.current) return;
    const scope = captureStudioComicAuthScope();
    pending.current = true; setBusy(true); setError(null);
    try {
      const next = await action();
      if (!mounted.current || !studioComicAuthScopeIsCurrent(scope)) return;
      if (next) { setSource(next); setSelected([]); }
    } catch (cause) { if (mounted.current && studioComicAuthScopeIsCurrent(scope)) setError(cause instanceof Error ? cause.message : bt("자료를 불러오지 못했어요.", "Could not load the materials.")); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }

  async function apply() {
    if (!source || !selected.length) return;
    await run(async () => {
      const current = latest.current;
      const next = source.kind === "lore" ? importStudioComicWorldLore(current.state.document, source.lore, selected, workId)
        : importStudioComicWorldDevice(current.state.document, { version: 1,
          places: source.document.places.filter(place => selected.includes(place.id)), rules: source.document.rules.filter(rule => selected.includes(rule.id)) });
      await current.saveDocument(next, current.state.localRevision);
      if (mounted.current) { setSource(null); setSelected([]); }
      return null;
    });
  }

  return <section className="space-y-3 rounded-lg border border-line p-3 [word-break:keep-all]" aria-label={bt("장소와 규칙 가져오기", "Import places and rules")}>
    <h4 className="text-sm font-semibold">{bt("장소와 규칙 가져오기", "Import places and rules")}</h4>
    <div className="flex flex-wrap gap-2">
      {library.state.ownerId !== null && <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => ({ kind: "device", document: (await readStudioComicWorldLibrary(null)).document }))}>{bt("이 기기의 자료 확인", "Review device materials")}</button>}
      {nativeProjectId && <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => ({ kind: "lore", lore: await readStudioComicWorldProjectLore(nativeProjectId) }))}>{bt("현재 기획 프로젝트의 세계관 확인", "Review this planning project's world")}</button>}
      <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
        const module = await import("../../planning/studio-world-lore-starter-packs");
        if (mounted.current) setPacks(module.STUDIO_LORE_STARTER_PACKS);
        return null;
      })}>{bt("장르별 세계관 예시 보기", "Browse genre world examples")}</button>
    </div>
    {packs.length > 0 && <div className="flex flex-wrap gap-2">{packs.map(pack => <button type="button" key={pack.id} className={BUTTON} disabled={busy} onClick={() => void run(async () => {
      const module = await import("../../planning/studio-world-lore-starter-packs");
      return { kind: "lore", lore: { projectId: "comic-world-starter", entries: module.createLoreStarterPackEntries(pack.id) } };
    })}>{bt(pack.genre.ko, pack.genre.en)}</button>)}</div>}
    {source && <div className="space-y-2">
      {choices.length === 0 && <p className="text-sm text-fg-2">{bt("가져올 장소나 규칙이 없어요.", "There are no places or rules to import.")}</p>}
      {choices.map(choice => <label key={choice.id} className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="h-11 w-11 shrink-0 accent-accent" checked={selected.includes(choice.id)} disabled={busy}
        onChange={event => setSelected(current => event.target.checked ? [...current, choice.id] : current.filter(id => id !== choice.id))} /><span className="min-w-0 break-words py-2">{choice.label}</span></label>)}
      <p className="text-xs text-fg-2">{bt("선택한 항목의 사본을 만들어요. 장소의 사용 권한과 규칙 활성화는 가져온 뒤 확인해 주세요. 기존 기획 자료는 유지돼요.", "Creates copies of the selected items. Review place permissions and activate rules after import. Existing planning materials stay intact.")}</p>
      <button type="button" className={BUTTON} disabled={busy || !selected.length} onClick={() => void apply()}>{bt("선택한 자료 가져오기", "Import selected materials")}</button>
    </div>}
    {busy && <p role="status" className="text-sm text-fg-2">{bt("자료 처리 중…", "Processing materials…")}</p>}
    {error && <p role="alert" className="break-words text-sm text-bad">{error}</p>}
  </section>;
}
