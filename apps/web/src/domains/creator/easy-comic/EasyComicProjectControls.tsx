import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createEasyComicArtworkAsset, easyComicAssetDataUrl } from "./easy-comic-artwork-assets";
import { easyComicFailureMessage } from "./easy-comic-project-model";
import type { EasyComicLibraryController, EasyComicLibrarySnapshot } from "./easy-comic-project-controller";
import { renderEasyComicScenePng } from "./easy-comic-scene-export";
import { isEasyComicArtworkStorageAvailable, listEasyComicPendingResults, readEasyComicArtworkHandoff, stageEasyComicArtworkHandoff } from "./easy-comic-project-storage";

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";
type Incoming = Awaited<ReturnType<typeof readEasyComicArtworkHandoff>>;

export function EasyComicProjectControls({ controller, state, editing, locked: externalBusy, selectedPanelId, assetDataUrls, onBusyChange, onArtworkApplied }: {
  readonly controller: EasyComicLibraryController;
  readonly state: EasyComicLibrarySnapshot;
  /** 컷을 고치는 중일 때만 그 컷의 작화 단추를 보인다. */
  readonly editing: boolean;
  readonly locked: boolean;
  readonly selectedPanelId: string;
  readonly assetDataUrls: Readonly<Record<string, string>>;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onArtworkApplied: (panelId: string, acknowledged: boolean) => void;
}) {
  const bt = useBilingual("EasyComicProjectControls");
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const resultId = search.get("project") === state.project.id ? search.get("result") : null;
  const actorId = controller.actorId;
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef(true);
  const working = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (state.revision === null || (!resultId && !isEasyComicArtworkStorageAvailable())) return;
    let cancelled = false;
    const access = { ...controller.artworkAccess, canAccess: () => !cancelled && controller.isActive() };
    void (async () => {
      const id = resultId ?? (await listEasyComicPendingResults(actorId, state.project.id, access))[0]?.id;
      if (!id || cancelled) return;
      const candidate = await readEasyComicArtworkHandoff(actorId, id, access);
      if (candidate.packet.direction !== "to-comic" || candidate.packet.origin.projectId !== state.project.id) throw new Error(bt("현재 작품으로 돌아오는 그림이 아니에요.", "This artwork belongs to a different comic."));
      if (!cancelled) setIncoming(candidate.packet.status === "pending" ? candidate : null);
    })().catch((cause: unknown) => { if (!cancelled && controller.isActive()) setError(easyComicFailureMessage(cause)); });
    return () => { cancelled = true; };
  }, [actorId, controller, resultId, state.revision, state.project.id, attempt, bt]);

  async function run(operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setBusy(true); onBusyChange(true); setError(null);
    try { await operation(); }
    catch (cause) { if (active.current) setError(easyComicFailureMessage(cause)); }
    finally { working.current = false; if (active.current) { setBusy(false); onBusyChange(false); } }
  }
  const current = () => active.current && controller.isActive() && controller.getSnapshot().project === state.project;
  const assertCurrent = () => {
    if (!current()) throw new Error(bt("작품 또는 계정이 바뀌어 인계를 멈췄어요. 최신 컷으로 다시 시도해 주세요.", "The comic or account changed. Retry with the current panel."));
  };
  const locked = externalBusy || busy || state.switching;
  const selectedArtwork = state.project.panels.find(panel => panel.id === selectedPanelId)?.artwork;

  if (!editing && !incoming && !error) return null;
  return <section aria-label={bt("원고 작화 인계", "Artwork handoff")} className="space-y-3 [word-break:keep-all]">
    {editing ? <div className="flex flex-wrap gap-2">
      <button type="button" data-testid="easy-comic-open-artwork" className={BUTTON} disabled={locked || state.error === "conflict"} onClick={() => void run(async () => {
        if (!await controller.save()) throw new Error(bt("작품을 저장하지 못해 인계를 멈췄어요.", "The comic could not be saved. Handoff stopped."));
        assertCurrent();
        const snapshot = controller.getSnapshot();
        if (snapshot.revision === null || snapshot.dirty) throw new Error(bt("저장한 작품을 먼저 확인해 주세요.", "Check the saved project first."));
        const png = await renderEasyComicScenePng(snapshot.project, selectedPanelId, assetDataUrls);
        const asset = await createEasyComicArtworkAsset(png); assertCurrent();
        const id = crypto.randomUUID(); const documentId = `easy-comic-cut-${id}`;
        const packet = await stageEasyComicArtworkHandoff({ schemaVersion: 1, id, actorId, direction: "to-artwork", assetId: asset.id,
          documentId, origin: { handoffId: id, projectId: snapshot.project.id, panelId: selectedPanelId, projectRevision: String(snapshot.revision) },
          status: "pending", createdAtIso: new Date().toISOString() }, asset, { ...controller.artworkAccess, canAccess: current });
        assertCurrent();
        navigate(`/studio/generate?document=${encodeURIComponent(documentId)}&comicHandoff=${encodeURIComponent(packet.id)}`);
      })}>{bt("이 컷 직접 그리기", "Open selected panel as artwork")}</button>
      {selectedArtwork ? <button type="button" className={BUTTON} disabled={locked} onClick={() => {
        controller.editProject((project) => ({ ...project, panels: project.panels.map((panel) => {
          if (panel.id !== selectedPanelId) return panel;
          const { artwork: _artwork, ...original } = panel; return original;
        }) }));
      }}>{bt("원래 그림으로", "Restore original scene art")}</button> : null}
    </div> : null}
    {editing && selectedArtwork ? <p className="text-xs leading-5 text-fg-2">{bt("작화 그림을 표시하고 있어요. 대사와 말풍선은 계속 편집할 수 있어요. 인물·포즈·배경 설정을 그림에 반영하려면 원래 장면 그림으로 되돌려 주세요.", "Artwork is displayed. Dialogue and balloons remain editable. Restore the original scene to display changes to cast, poses, or backgrounds.")}</p> : null}
    {incoming ? <div data-testid="easy-comic-incoming-artwork" className="space-y-2 rounded-xl border border-accent/40 p-3">
      <h2 className="text-sm font-semibold text-fg">{bt("원고에서 돌아온 그림 확인", "Review returned artwork")}</h2>
      <img src={easyComicAssetDataUrl(incoming.asset)} alt={bt("컷에 적용하기 전 작화 그림", "Artwork preview before applying")} className="max-h-64 max-w-full rounded-lg object-contain" />
      <p className="text-xs text-fg-2">{bt("원본 컷의 그림만 바뀌며 대사·출연진·다른 컷은 유지돼요.", "Only the source panel artwork changes. Dialogue, cast, and other panels are preserved.")}</p>
      <a className={BUTTON} href={easyComicAssetDataUrl(incoming.asset)} download={`${incoming.asset.id}.png`}>{bt("반환 그림 다운로드", "Download returned artwork")}</a>
      <button type="button" data-testid="easy-comic-apply-artwork" className={BUTTON} disabled={locked || state.error === "conflict"} onClick={() => void run(async () => {
        const panelId = incoming.packet.origin.panelId;
        // 주소가 바뀌면 편집기가 다시 마운트될 수 있으므로 원본 컷과 인계 기록을 먼저 저장한다.
        const acknowledged = await controller.applyArtwork(incoming.packet.id, state.project);
        if (!controller.isActive()) return;
        onArtworkApplied(panelId, acknowledged);
        if (active.current) setIncoming(null);
      })}>{bt("이 그림을 원본 컷에 적용하고 저장", "Apply artwork to the source panel and save")}</button>
    </div> : null}
    {error ? <div role="alert" className="space-y-2 text-xs text-fg"><p>{error}</p><button type="button" className={BUTTON} disabled={busy} onClick={() => { setError(null); setAttempt((value) => value + 1); }}>{bt("인계 상태 다시 읽기", "Reload handoff status")}</button></div> : null}
  </section>;
}
