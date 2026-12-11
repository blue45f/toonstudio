import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Download, FolderOpen, ImagePlus, LayoutDashboard, LoaderCircle, Network, Paintbrush, Redo2, RefreshCw, Search, Star, Trash2, Undo2 } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { CreativeGenerationForm } from "./CreativeGenerationForm";
import { CreativeImageEditor } from "./CreativeImageEditor";
import { CreativeRecipeEditor } from "./CreativeRecipeEditor";
import { CreativeBoard } from "./CreativeBoard";
import { prepareIncomingBoardImage, verifyCreativeBoardImage, withIncomingBoardImage, type IncomingBoardImage } from "./creative-board-handoff";
import {
  addCreativeAsset, CREATIVE_BOARD_FILE_BYTE_LIMIT, createCreativeBoardItem, creativeImageBytes, creativeScopeKey, downloadCreativeFile, emptyCreativeWorkspace,
  mergeCreativeWorkspace, parseCreativeWorkspace, workspaceText, type CreativeScope, type CreativeWorkspace, type IncomingCreativeAsset,
} from "./creative-workspace-model";
import { creativeWorkspaceRepository, type CreativeWorkspaceRepository } from "./creative-workspace-storage";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";
const INPUT = "min-h-11 min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg";
const BOARD_FILE_LIMIT_MIB = CREATIVE_BOARD_FILE_BYTE_LIMIT / (1024 * 1024);
const TABS = ["create", "edit", "board", "recipes", "library"] as const;
type Tab = typeof TABS[number];
interface Props {
  scope: CreativeScope;
  repository?: CreativeWorkspaceRepository;
  incomingImage?: IncomingBoardImage | undefined;
  onImageHandled?: ((id: string) => void) | undefined;
}

async function verifyImportedImages(value: CreativeWorkspace, signal: AbortSignal): Promise<void> {
  for (const asset of value.assets) {
    signal.throwIfAborted();
    await verifyCreativeBoardImage(creativeImageBytes(asset.dataUrl), asset, signal);
  }
}

function IncomingImageBanner({ image, disabled, onAccept, onDismiss }: {
  readonly image: IncomingBoardImage;
  readonly disabled: boolean;
  readonly onAccept: (asset: IncomingCreativeAsset, signal: AbortSignal) => Promise<void>;
  readonly onDismiss: () => void;
}) {
  const bt = useBilingual("StudioCreativeWorkspace.incoming");
  const controller = useRef<AbortController | null>(null);
  const { id, blob, name, prompt, model, provider } = image;
  const source = useMemo(() => ({ id, blob, name, prompt, model, provider }), [id, blob, name, prompt, model, provider]);
  const [result, setResult] = useState<{ source: IncomingBoardImage; asset?: IncomingCreativeAsset; error?: string }>();
  const verified = result?.source === source ? result.asset : undefined;
  const validationError = result?.source === source ? result.error : undefined;
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  useLayoutEffect(() => {
    const task = new AbortController();
    controller.current = task;
    void prepareIncomingBoardImage(source, task.signal).then((asset) => {
      if (!task.signal.aborted) setResult({ source, asset });
    }).catch((cause: unknown) => {
      if (!task.signal.aborted) {
        setResult({ source, error: cause instanceof Error ? cause.message : workspaceText("원본을 확인하지 못했어요.", "The original could not be verified.") });
      }
    });
    return () => { task.abort(); };
  }, [source]);
  const accept = async () => {
    const signal = controller.current?.signal;
    if (!verified || disabled || submitting.current || !signal || signal.aborted) return;
    submitting.current = true;
    setSaving(true);
    try { await onAccept(verified, signal); }
    finally { submitting.current = false; setSaving(false); }
  };
  return <section aria-label={bt("제작 도구에서 보낸 이미지", "Image from creative tools")} className="grid min-w-0 gap-3 rounded-2xl border border-line bg-panel p-4">
    <div className="flex flex-wrap items-center gap-3">
      {verified ? <img src={verified.dataUrl} alt={verified.name} className="size-20 rounded-xl bg-card object-contain" /> : null}
      <div className="min-w-0 flex-1 space-y-1 text-sm text-fg">
        <h3 className="font-semibold">{bt("이 이미지를 보드에 추가할까요?", "Add this image to your board?")}</h3>
        <p className="[overflow-wrap:anywhere]">{name}</p>
        {verified ? <p className="text-xs leading-5 text-fg-2">{verified.width} × {verified.height} · {bt("원본은 보관함에도 저장돼요.", "The original will also be saved in the library.")}</p>
          : validationError ? <p role="alert" className="text-sm [overflow-wrap:anywhere]">{validationError}</p>
            : <p role="status">{bt("원본 이미지 확인 중…", "Checking the original image…")}</p>}
      </div>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || !verified} onClick={() => void accept()}>{bt("원본과 함께 보드에 추가", "Add image and original to board")}</button>
      <button type="button" className={BUTTON} disabled={saving} onClick={() => {
        if (submitting.current) return;
        controller.current?.abort();
        onDismiss();
      }}>{bt("전달 취소", "Dismiss image")}</button>
    </div>
  </section>;
}
/** 생성·편집 결과는 별도 자산으로 보관하며 원고의 document authority를 직접 수정하지 않는다. */
export function StudioCreativeWorkspace({ scope, repository = creativeWorkspaceRepository, incomingImage, onImageHandled }: Props) {
  const scopeKey = creativeScopeKey(scope);
  return <CreativeWorkspaceSession key={scopeKey} scope={scope} repository={repository} incomingImage={incomingImage} onImageHandled={onImageHandled} />;
}
function CreativeWorkspaceSession({ scope, repository, incomingImage, onImageHandled }: Props & { repository: CreativeWorkspaceRepository }) {
  const bt = useBilingual("StudioCreativeWorkspace"); const formId = useId();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [handledId, setHandledId] = useState<string | null>(null);
  const workspaceLink = (view: "layers" | "media") => { const query = new URLSearchParams(searchParams); query.set("view", view); return "/studio/generate?" + query.toString(); };
  const selectedScope = useMemo(() => ({ ownerId: scope.ownerId, projectId: scope.projectId }), [scope.ownerId, scope.projectId]);
  const [tab, setTab] = useState<Tab>("create"); const [visited, setVisited] = useState<Tab[]>(["create"]);
  const [value, setValue] = useState<CreativeWorkspace>(emptyCreativeWorkspace); const valueRef = useRef(value);
  const [loading, setLoading] = useState(true); const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false); const importTask = useRef<AbortController | null>(null);
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [reload, setReload] = useState(0);
  const [query, setQuery] = useState(""); const [favorites, setFavorites] = useState(false);
  const [deleteAssetId, setDeleteAssetId] = useState<string | null>(null);
  const revision = useRef<string | null>(null); const busyRef = useRef(false); const lifetime = useRef<AbortController | null>(null);
  const history = useRef<CreativeWorkspace[]>([]); const future = useRef<CreativeWorkspace[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); lifetime.current = controller;
    importTask.current = null; setImporting(false); setLoading(true); setReady(false); setError("");
    void repository.load(selectedScope, controller.signal).then((loaded) => {
      if (controller.signal.aborted) return;
      const next = loaded?.value ?? emptyCreativeWorkspace();
      valueRef.current = next; setValue(next); revision.current = loaded?.revision ?? null; setReady(true);
      history.current = []; future.current = []; setHistoryVersion((previous) => previous + 1);
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : workspaceText("보드를 불러오지 못했어요.", "The board could not be loaded.")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selectedScope, repository, reload]);
  const commit = useCallback(async (input: CreativeWorkspace, mode: "edit" | "undo" | "redo" = "edit", handoff?: AbortSignal) => {
    const controller = lifetime.current;
    if (!ready || !controller || controller.signal.aborted) throw new Error(bt("보관함을 불러온 뒤 저장할 수 있어요.", "Load the library before saving."));
    if (busyRef.current) throw new Error(bt("현재 저장이 끝난 뒤 다시 시도해 주세요.", "Wait for the current save to finish."));
    const next = parseCreativeWorkspace(input); const before = valueRef.current;
    busyRef.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const signal = handoff ? AbortSignal.any([controller.signal, handoff]) : controller.signal;
      signal.throwIfAborted();
      const receipt = await repository.save(selectedScope, next, revision.current, signal);
      controller.signal.throwIfAborted();
      revision.current = receipt.revision;
      if (mode === "edit") { history.current = [...history.current, before].slice(-24); future.current = []; }
      else if (mode === "undo") { history.current = history.current.slice(0, -1); future.current = [...future.current, before].slice(-24); }
      else { future.current = future.current.slice(0, -1); history.current = [...history.current, before].slice(-24); }
      valueRef.current = next; setValue(next); setHistoryVersion((previous) => previous + 1);
      setNotice(receipt.cleanupPending ? bt("저장됐어요. 이전 파일 정리는 다음에 다시 확인해요.", "Saved. Previous-file cleanup needs a later check.") : bt("이 기기에 저장됐어요.", "Saved on this device."));
    } catch (cause) {
      if (!controller.signal.aborted && !handoff?.aborted) setError(cause instanceof Error ? cause.message : bt("저장하지 못했어요. 원본을 보존했어요.", "Saving failed. Originals were retained."));
      throw cause;
    } finally { busyRef.current = false; if (!controller.signal.aborted) setBusy(false); }
  }, [ready, repository, selectedScope, bt]);
  const onSave = useCallback(async (asset: IncomingCreativeAsset) => { await commit(addCreativeAsset(valueRef.current, asset)); }, [commit]);
  const deleteAsset = async (assetId: string) => {
    const current = valueRef.current;
    if (!current.assets.some((asset) => asset.id === assetId)) return;
    try {
      await commit({ ...current, assets: current.assets.filter((asset) => asset.id !== assetId), items: current.items.filter((item) => item.assetId !== assetId) });
      setDeleteAssetId((previous) => previous === assetId ? null : previous);
    } catch (cause) {
      if (!lifetime.current?.signal.aborted) setError(cause instanceof Error ? cause.message : bt("이미지를 삭제하지 못했어요. 보관함과 보드 배치는 그대로 남아 있어요.", "The image could not be removed. The library and board placements are retained."));
    }
  };
  const selectTab = (next: Tab) => { setTab(next); setVisited((previous) => previous.includes(next) ? previous : [...previous, next]); };
  const action = async (next: CreativeWorkspace, mode: "edit" | "undo" | "redo" = "edit") => {
    try { await commit(next, mode); } catch (cause) { if (!lifetime.current?.signal.aborted) setError(cause instanceof Error ? cause.message : bt("작업을 저장하지 못했어요.", "The change could not be saved.")); }
  };
  const label = (name: Tab) => name === "create" ? bt("생성", "Generate") : name === "edit" ? bt("편집", "Edit") : name === "board" ? bt("보드", "Board") : name === "recipes" ? bt("일괄 작업", "Recipes") : bt("보관함", "Library");
  const icons = { create: ImagePlus, edit: Paintbrush, board: LayoutDashboard, recipes: Network, library: FolderOpen };
  const filteredAssets = value.assets.filter((asset) => (!favorites || asset.favorite) && (asset.name + " " + (asset.prompt ?? "")).toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  function exportBoard() {
    setError("");
    try {
      const file = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
      if (file.size > CREATIVE_BOARD_FILE_BYTE_LIMIT) throw new Error(bt(
        `내보낼 보드가 ${BOARD_FILE_LIMIT_MIB}MiB 가져오기 한도를 넘어요. 이미지나 댓글을 줄인 뒤 다시 시도해 주세요.`,
        `The board exceeds the ${BOARD_FILE_LIMIT_MIB} MiB import limit. Reduce the images or comments and try again.`,
      ));
      downloadCreativeFile(file, "toonstudio-creative-board.json");
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("보드를 내보내지 못했어요.", "The board could not be exported.")); }
  }
  async function importBoard(file: File) {
    const controller = lifetime.current;
    if (!ready || !controller || controller.signal.aborted || importTask.current) return;
    importTask.current = controller; setImporting(true); setError("");
    try {
      if (file.size > CREATIVE_BOARD_FILE_BYTE_LIMIT) throw new Error(bt(`보드 파일은 ${BOARD_FILE_LIMIT_MIB}MiB 이하여야 해요.`, `Board files must be no larger than ${BOARD_FILE_LIMIT_MIB} MiB.`));
      const input: unknown = JSON.parse(await file.text()); controller.signal.throwIfAborted();
      const incoming = parseCreativeWorkspace(input);
      await verifyImportedImages(incoming, controller.signal); controller.signal.throwIfAborted();
      await commit(mergeCreativeWorkspace(valueRef.current, incoming)); selectTab("board");
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("보드를 가져오지 못했어요.", "The board could not be imported.")); }
    finally {
      if (importTask.current === controller) { importTask.current = null; if (!controller.signal.aborted) setImporting(false); }
    }
  }
  return <section data-testid="creative-workspace" className="min-w-0 space-y-5 break-keep">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-bold text-fg">{bt("창작 작업실", "Creative workspace")}</h2><p className="mt-1 text-sm leading-6 text-fg-2">{bt("만들고, 다듬고, 보드에 모으세요.", "Create, refine, and collect on a board.")}</p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={busy || !ready || !history.current.length} data-history-version={historyVersion}
          onClick={() => { const previous = history.current.at(-1); if (previous) void action(previous, "undo"); }}><Undo2 size={16} />{bt("되돌리기", "Undo")}</button>
        <button type="button" className={BUTTON} disabled={busy || !ready || !future.current.length}
          onClick={() => { const next = future.current.at(-1); if (next) void action(next, "redo"); }}><Redo2 size={16} />{bt("다시 실행", "Redo")}</button>
        <button type="button" className={BUTTON} disabled={!ready || busy} onClick={exportBoard}><Download size={16} />{bt("보드 내보내기", "Export board")}</button>
        <label className={BUTTON + (busy || importing || !ready ? " cursor-not-allowed opacity-40" : " cursor-pointer")}><FolderOpen size={16} />{bt("보드 가져오기", "Import board")}<input className="sr-only" type="file" accept=".json,application/json" disabled={busy || importing || !ready} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importBoard(file); }} /></label>
      </div>
    </header>
    <div aria-live="polite" className="text-sm text-fg-2">
      {loading ? <span className="inline-flex items-center gap-2"><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" />{bt("보관함을 불러오는 중이에요.", "Loading your library.")}</span>
        : busy ? bt("원본과 보드를 저장하는 중이에요.", "Saving originals and the board.")
        : importing ? bt("가져올 보드의 이미지를 확인하는 중이에요.", "Checking images in the imported board.")
        : notice || (ready ? bt("보드는 이 기기에 저장돼요. 파일로 내보내 다른 기기로 옮길 수 있어요.", "Boards are stored on this device. Export a file to move them to another device.") : "")}
    </div>
    {error ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-fg">
      <p className="min-w-0 flex-1 break-words">{error}</p><button type="button" className={BUTTON} disabled={busy || loading} onClick={() => setReload((previous) => previous + 1)}><RefreshCw size={16} />{bt("저장본 다시 읽기", "Reload saved board")}</button>
    </div> : null}
    {incomingImage && incomingImage.id !== handledId && (!searchParams.has("view") || searchParams.get("view") === "creative") ?
      <IncomingImageBanner key={JSON.stringify([incomingImage.id, location.key, reload])} image={incomingImage} disabled={busy || !ready || importing}
        onDismiss={() => { setHandledId(incomingImage.id); onImageHandled?.(incomingImage.id); }}
        onAccept={async (asset, signal) => {
          if (signal.aborted || busyRef.current || importTask.current) return;
          try {
            await commit(withIncomingBoardImage(valueRef.current, asset), "edit", signal);
          } catch (cause) {
            if (!signal.aborted) setError(cause instanceof Error ? cause.message : bt("원본을 보드에 저장하지 못했어요.", "The original could not be saved to the board."));
            return;
          }
          // 저장소가 이미 완료한 작업은 화면을 옮겼더라도 중복 제출하지 않는다.
          setHandledId(incomingImage.id);
          if (signal.aborted) return;
          selectTab("board");
          onImageHandled?.(incomingImage.id);
        }} /> : null}
    <div role="tablist" aria-label={bt("창작 도구", "Creative tools")} className="grid grid-cols-5 gap-1 rounded-2xl bg-panel p-1 sm:gap-2 sm:p-2">
      {TABS.map((name, index) => { const Icon = icons[name]; return <button key={name} type="button" id={formId + "-" + name} role="tab" aria-selected={tab === name} aria-controls={formId + "-" + name + "-panel"} tabIndex={tab === name ? 0 : -1}
        onClick={() => selectTab(name)} onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault();
          const next = event.key === "Home" ? "create" : event.key === "End" ? "library" : TABS[(index + (event.key === "ArrowLeft" ? -1 : 1) + TABS.length) % TABS.length];
          if (next) { selectTab(next); document.getElementById(formId + "-" + next)?.focus(); }
        }} className={cn("flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-accent sm:flex-row sm:gap-2 sm:text-sm", tab === name ? "bg-card text-fg shadow-sm" : "text-fg-2 hover:bg-raised")}><Icon size={18} aria-hidden="true" />{label(name)}</button>; })}
    </div>
    <div role="tabpanel" id={formId + "-create-panel"} aria-labelledby={formId + "-create"} hidden={tab !== "create"}><CreativeGenerationForm onSave={onSave} /></div>
    <div role="tabpanel" id={formId + "-edit-panel"} aria-labelledby={formId + "-edit"} hidden={tab !== "edit"}>{visited.includes("edit") ? <CreativeImageEditor onSave={onSave} /> : null}</div>
    <div role="tabpanel" id={formId + "-board-panel"} aria-labelledby={formId + "-board"} hidden={tab !== "board"}>{visited.includes("board") ? <CreativeBoard value={value} busy={busy || !ready} onChange={commit} /> : null}</div>
    <div role="tabpanel" id={formId + "-recipes-panel"} aria-labelledby={formId + "-recipes"} hidden={tab !== "recipes"}>{visited.includes("recipes") ? <CreativeRecipeEditor assets={value.assets} onSave={onSave} scope={selectedScope} /> : null}</div>
    <div role="tabpanel" id={formId + "-library-panel"} aria-labelledby={formId + "-library"} hidden={tab !== "library"} className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2"><Search size={18} className="text-fg-2" aria-hidden="true" /><input className={INPUT + " w-full"} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={bt("이름·프롬프트 검색", "Search names and prompts")} aria-label={bt("결과 검색", "Search results")} /></label>
        <button className={BUTTON} aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Star size={16} />{bt("즐겨찾기", "Favorites")}</button>
      </div>
      {!filteredAssets.length ? <div className="rounded-2xl border border-dashed border-line p-8 text-center text-fg-2"><ImagePlus className="mx-auto mb-2" aria-hidden="true" /><p>{bt("생성하거나 편집한 이미지를 보관함에 저장해 보세요.", "Save generated or edited images to your library.")}</p></div> : null}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filteredAssets.map((asset) => <li key={asset.id} className="min-w-0 overflow-hidden rounded-2xl border border-line bg-card">
          <img src={asset.dataUrl} alt={asset.name} loading="lazy" className="aspect-square w-full bg-panel object-contain" />
          <div className="space-y-3 p-3"><p className="break-words text-sm font-semibold text-fg">{asset.name}</p><p className="text-xs text-fg-2">{asset.width} × {asset.height}{asset.model ? " · " + asset.model : ""}</p>
            {asset.prompt ? <details className="text-xs text-fg-2"><summary className="flex min-h-11 cursor-pointer items-center">{bt("프롬프트", "Prompt")}</summary><p className="whitespace-pre-wrap break-words">{asset.prompt}</p></details> : null}
            <div className="flex flex-wrap gap-2">
              <button className={BUTTON} disabled={busy || !ready} onClick={() => { const item = createCreativeBoardItem("image", asset); void action({ ...valueRef.current, items: [...valueRef.current.items, item] }); selectTab("board"); }}><LayoutDashboard size={16} />{bt("보드에 추가", "Add to board")}</button>
              <button className={BUTTON} aria-pressed={asset.favorite} aria-label={bt("즐겨찾기 전환", "Toggle favorite")} disabled={busy || !ready} onClick={() => void action({ ...valueRef.current, assets: valueRef.current.assets.map((item) => item.id === asset.id ? { ...item, favorite: !item.favorite } : item) })}><Star size={16} fill={asset.favorite ? "currentColor" : "none"} /></button>
              <button className={BUTTON} aria-label={bt("이미지 다운로드", "Download image")} onClick={() => { const image = creativeImageBytes(asset.dataUrl); downloadCreativeFile(new Blob([image.bytes], { type: image.mime }), asset.name); }}><Download size={16} /></button>
              <button type="button" className={BUTTON} aria-label={bt("이미지 삭제", "Delete image")} aria-expanded={deleteAssetId === asset.id} aria-controls={formId + "-delete-" + asset.id} disabled={busy || !ready} onClick={() => setDeleteAssetId(asset.id)}><Trash2 size={16} aria-hidden="true" />{bt("삭제", "Delete")}</button>
            </div>
            {deleteAssetId === asset.id ? <div role="group" aria-label={bt("이미지 삭제 확인", "Confirm image removal")} id={formId + "-delete-" + asset.id} className="space-y-3 rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-fg">
              <p className="break-words font-semibold">{asset.name}</p>
              <p>{bt("연결된 보드 배치", "Linked board placements")}: <strong>{value.items.filter((item) => item.assetId === asset.id).length}</strong></p>
              <p>{bt("이 이미지와 연결된 보드 배치를 제거해요. 되돌리기로 복원할 수 있어요.", "Remove this image and its board placements. Undo can restore them.")}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={BUTTON} disabled={busy || !ready} onClick={() => void deleteAsset(asset.id)}>{bt("삭제 확인", "Confirm removal")}</button>
                <button type="button" className={BUTTON} disabled={busy} onClick={() => setDeleteAssetId(null)}>{bt("취소", "Cancel")}</button>
              </div>
            </div> : null}
          </div>
        </li>)}
      </ul>
    </div>
    <nav aria-label={bt("다음 제작 도구", "Continue creating")} className="grid gap-2 border-t border-line pt-4 sm:grid-cols-3">
      {[
        { href: workspaceLink("layers"), ko: "레이어 작화", en: "Layered artwork" },
        { href: workspaceLink("media"), ko: "영상·타임라인·3D", en: "Video, timeline and 3D" },
        { href: "/studio/assets/audio", ko: "음악·오디오 소재", en: "Music and audio" },
        { href: "/studio/motion-webtoon", ko: "대사·음성·모션", en: "Speech and motion" },
        { href: "/studio/ai-lab", ko: "AI 제작 도구", en: "AI creation tools" },
        { href: "/settings/ai", ko: "모델 연결 설정", en: "Model connections" },
      ].map((item) => <Link key={item.href} to={item.href} className={BUTTON + " justify-between"}>{bt(item.ko, item.en)}<ArrowRight size={16} aria-hidden="true" /></Link>)}
    </nav>
  </section>;
}

