import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";
import { exportWorkbenchPng, layerFromRoundtripDataUrl } from "../generative/layered-stage-image-assets";
import type { LayeredStageDocumentSession } from "../generative/use-layered-stage-document";
import { createEasyComicArtworkAsset, easyComicAssetDataUrl, type EasyComicArtworkAsset } from "./easy-comic-artwork-assets";
import { assertEasyComicArtworkDestination, createEasyComicLayeredDocument, hasEasyComicArtworkReceipt } from "./easy-comic-layered-document";
import { easyComicFailureMessage } from "./easy-comic-project-model";
import { acknowledgeEasyComicArtwork, readEasyComicArtworkHandoff, stageEasyComicArtworkHandoff } from "./easy-comic-project-storage";

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";
type Incoming = Awaited<ReturnType<typeof readEasyComicArtworkHandoff>>;
interface PreparedResult {
  readonly asset: EasyComicArtworkAsset;
  readonly identity: string;
  readonly revision: number;
  readonly storageRevision: string;
}

export function LayeredStageEasyComicHandoff({ actorId, handoffId, session, locked, onBusyChange }: {
  readonly actorId: string | null;
  readonly handoffId?: string;
  readonly session: LayeredStageDocumentSession;
  readonly locked: boolean;
  readonly onBusyChange: (busy: boolean) => void;
}) {
  const bt = useBilingual("LayeredStageEasyComicHandoff");
  const navigate = useNavigate();
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [prepared, setPrepared] = useState<PreparedResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef(true);
  const working = useRef(false);
  const doc = session.document;
  const origin = doc.easyComicOrigin;
  const currentDocument = useRef(doc);
  useLayoutEffect(() => { currentDocument.current = doc; }, [doc]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!handoffId || session.hydrating || session.loadFailed) return;
    let cancelled = false;
    void readEasyComicArtworkHandoff(actorId, handoffId).then((value) => {
      if (cancelled) return;
      assertEasyComicArtworkDestination(currentDocument.current, value.packet, actorId);
      setIncoming(value.packet.status === "applied" && hasEasyComicArtworkReceipt(currentDocument.current, value.packet) ? null : value);
    }).catch((cause: unknown) => { if (!cancelled) setError(easyComicFailureMessage(cause)); });
    return () => { cancelled = true; };
    // 원고 편집마다 디스크의 같은 패킷을 다시 읽지 않는다. 적용 시 최신 문서를 다시 검사한다.
  }, [actorId, handoffId, session.hydrating, session.loadFailed, doc.documentId, attempt]);

  async function run(operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setBusy(true); onBusyChange(true); setError(null); setNotice(null);
    try { await operation(); }
    catch (cause) { if (active.current) setError(easyComicFailureMessage(cause)); }
    finally { working.current = false; if (active.current) { setBusy(false); onBusyChange(false); } }
  }
  const assertCurrent = (identity: string, revision: number) => {
    if (!active.current || !session.isCurrentRevision(identity, revision)) throw new Error(bt("원고 또는 계정이 바뀌어 인계를 멈췄어요. 최신 원고로 다시 준비해 주세요.", "The artwork or account changed. Prepare a new handoff from the current document."));
  };
  const disabled = locked || busy || session.hydrating || session.loadFailed;
  const preparedIsCurrent = prepared && session.documentIdentity === prepared.identity && session.revision === prepared.revision;

  return <section aria-label={bt("쉬운 웹툰 원고 인계", "Easy comic artwork handoff")} className="mt-3 space-y-3 rounded-xl border border-accent/40 p-3 [word-break:keep-all]">
    {incoming ? <div data-testid="layered-easy-comic-incoming" className="space-y-2">
      <h3 className="text-sm font-semibold text-fg">{bt("선택 컷의 장면 그림 확인", "Review the selected panel artwork")}</h3>
      <img src={easyComicAssetDataUrl(incoming.asset)} alt={bt("원고에 적용하기 전 컷 그림", "Panel artwork preview before applying")} className="max-h-56 max-w-full rounded-lg object-contain" />
      <p className="text-xs leading-5 text-fg-2">{bt("대사와 말풍선은 쉬운 웹툰에 남아 있어요. 이 컷 전용 원고에 그림을 적용하고 저장한 뒤 편집할 수 있어요.", "Dialogue and balloons stay in Easy Comic. Apply and save the art in this dedicated document to edit it.")}</p>
      <button type="button" data-testid="layered-easy-comic-apply" className={BUTTON} disabled={disabled} onClick={() => void run(async () => {
        assertEasyComicArtworkDestination(doc, incoming.packet, actorId);
        const identity = session.documentIdentity; const revision = session.revision;
        const alreadyApplied = hasEasyComicArtworkReceipt(doc, incoming.packet);
        if (!alreadyApplied) {
          const empty = { ...createInitialWorkbenchState(incoming.asset.width, incoming.asset.height), documentId: doc.documentId };
          const layer = await layerFromRoundtripDataUrl({ dataUrl: easyComicAssetDataUrl(incoming.asset), mime: incoming.asset.mime,
            targetStage: "coloring", layerName: "쉬운 웹툰 원본 장면", state: empty });
          assertCurrent(identity, revision);
          session.replace(createEasyComicLayeredDocument(doc, incoming.packet, incoming.asset, layer, actorId), revision);
        }
        const saved = await session.flush(alreadyApplied ? revision : revision + 1);
        // replace는 원고 식별자를 바꾼다. 전달 큐를 갱신할 때도 저장된 원고와 편집 번호가 최신이어야 한다.
        assertCurrent(saved.identity, saved.revision);
        if (!hasEasyComicArtworkReceipt(saved.document, incoming.packet)) throw new Error(bt("원고 저장 증거를 확인하지 못했어요.", "The saved artwork receipt could not be verified."));
        await acknowledgeEasyComicArtwork(actorId, incoming.packet.id, saved.document.documentId,
          { canAccess: () => active.current && session.isCurrentRevision(saved.identity, saved.revision) });
        if (active.current) { setIncoming(null); setNotice(bt("컷 전용 원고에 그림을 저장했어요. 선화 레이어에서 이어 그릴 수 있어요.", "Artwork saved. Continue drawing on the line-art layer.")); }
      })}>{bt("이 그림을 컷 전용 원고에 적용하고 저장", "Apply and save to the panel document")}</button>
    </div> : null}
    {origin ? <div className="space-y-2">
      <p className="text-xs leading-5 text-fg-2">{bt("편집한 그림을 원본 컷으로 돌려보낼 수 있어요. 원고 레이어와 원래 대사는 각각 보존돼요.", "Return the edited artwork to its source panel. Document layers and the original dialogue remain intact.")}</p>
      <button type="button" data-testid="layered-easy-comic-prepare-return" className={BUTTON} disabled={disabled || !!incoming} onClick={() => void run(async () => {
        const identity = session.documentIdentity; const revision = session.revision;
        const saved = await session.flush(revision); assertCurrent(identity, revision);
        const asset = await createEasyComicArtworkAsset(await exportWorkbenchPng(saved.document), `comic-result-${saved.storageRevision}`);
        assertCurrent(identity, revision);
        setPrepared({ asset, identity, revision, storageRevision: saved.storageRevision });
      })}>{bt("돌려보낼 그림 미리보기", "Preview artwork to return")}</button>
      {prepared ? <div className="space-y-2" data-testid="layered-easy-comic-return-preview">
        <img src={easyComicAssetDataUrl(prepared.asset)} alt={bt("쉬운 웹툰으로 돌려보낼 그림", "Artwork to return to Easy Comic")} className="max-h-56 max-w-full rounded-lg object-contain" />
        <a className={BUTTON} href={easyComicAssetDataUrl(prepared.asset)} download={`${prepared.asset.id}.png`}>{bt("그림 다운로드", "Download artwork")}</a>
        {!preparedIsCurrent ? <p role="status" className="text-xs text-fg-2">{bt("미리보기 후 원고가 바뀌었어요. 그림을 다시 준비해 주세요.", "The document changed after preview. Prepare the artwork again.")}</p> : null}
        <button type="button" data-testid="layered-easy-comic-return" className={BUTTON} disabled={disabled || !preparedIsCurrent} onClick={() => void run(async () => {
          assertCurrent(prepared.identity, prepared.revision);
          await session.flush(prepared.revision); assertCurrent(prepared.identity, prepared.revision);
          const packet = await stageEasyComicArtworkHandoff({ schemaVersion: 1, id: `comic-return-${prepared.storageRevision}`, actorId,
            direction: "to-comic", origin, documentId: doc.documentId, assetId: prepared.asset.id, status: "pending", createdAtIso: new Date().toISOString() }, prepared.asset,
          { canAccess: () => active.current && session.isCurrentRevision(prepared.identity, prepared.revision) });
          assertCurrent(prepared.identity, prepared.revision);
          navigate(`/studio/easy-comic?project=${encodeURIComponent(origin.projectId)}&panel=${encodeURIComponent(origin.panelId)}&result=${encodeURIComponent(packet.id)}`);
        })}>{bt("그림을 보관하고 원본 컷으로 돌아가기", "Save the result and return to the source panel")}</button>
      </div> : null}
    </div> : null}
    {error ? <div role="alert" className="space-y-2 text-xs text-fg"><p>{error}</p><button type="button" className={BUTTON} disabled={busy} onClick={() => { setError(null); setAttempt((value) => value + 1); }}>{bt("인계 다시 확인", "Reload handoff")}</button></div> : null}
    {notice ? <p role="status" className="text-xs text-fg-2">{notice}</p> : null}
  </section>;
}
