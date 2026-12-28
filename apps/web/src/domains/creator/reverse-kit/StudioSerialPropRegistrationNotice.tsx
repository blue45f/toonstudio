import { useEffect, useRef, useState } from "react";
import { listSerialReverseAssetMetadata, type SerialReverseAssetMetadata, type SerialReverseAssetWriteDatabase } from "../assets/serial-reverse-asset-store";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { recoverExtractedSerialPropMetadata, type ExtractedPropResult } from "./slimsam-prop-extractor";

type SerialStore = StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase;

export function StudioSerialPropRegistrationNotice({ stamps, stampStore, serialStore }: {
  readonly stamps: readonly ExtractedPropResult[];
  readonly stampStore?: StudioAsyncKeyValueStore;
  readonly serialStore?: SerialStore;
}) {
  const [refresh, setRefresh] = useState(0);
  const [receipt, setReceipt] = useState<{
    stamps: typeof stamps; stampStore: typeof stampStore; store: typeof serialStore;
    refresh: number; records: readonly SerialReverseAssetMetadata[] | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ stampStore: typeof stampStore; serialStore: typeof serialStore; message: string } | null>(null);
  const errorMessage = error && error.stampStore === stampStore && error.serialStore === serialStore ? error.message : null;
  const inFlight = useRef(false);
  const props = stamps.filter(stamp => stamp.role === "serial-prop");
  useEffect(() => {
    if (!stamps.some(stamp => stamp.role === "serial-prop")) return;
    let current = true;
    const finish = (records: readonly SerialReverseAssetMetadata[] | null) => {
      if (current) setReceipt({ stamps, stampStore, store: serialStore, refresh, records });
    };
    void listSerialReverseAssetMetadata(undefined, serialStore).then(finish, () => finish(null));
    return () => { current = false; };
  }, [stamps, stampStore, serialStore, refresh]);

  if (!props.length) return null;
  const current = receipt && receipt.stamps === stamps && receipt.stampStore === stampStore
    && receipt.store === serialStore && receipt.refresh === refresh
    ? receipt : null;
  if (!current) return <p className="text-fg-3" data-testid="serial-prop-registration-checking">연재 소재 등록 기록을 확인하고 있어요.</p>;
  if (!current.records) return (
    <div className="rounded-lg border border-warn/40 p-2" data-testid="serial-prop-registration-unavailable">
      연재 소재 등록 기록을 읽지 못했어요. 로컬 스탬프는 그대로 보관돼요.
      <button type="button" disabled={busy} onClick={() => setRefresh(value => value + 1)}>다시 확인</button>
    </div>
  );
  const pending = props.flatMap(stamp => {
    const existing = current.records!.find(item => item.assetId === stamp.stampId);
    if (existing?.role === "serial-prop" && existing.contentHash === stamp.contentHash) return [];
    return [{ stamp, conflict: Boolean(existing) }];
  });
  if (!pending.length && !errorMessage) return null;

  async function repair(stamp: ExtractedPropResult) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await recoverExtractedSerialPropMetadata(stamp.stampId, stamp.contentHash, { store: stampStore, serialStore });
    } catch (cause) {
      setError({ stampStore, serialStore, message: cause instanceof Error ? cause.message : "연재 소재 등록을 복구하지 못했어요." });
    } finally {
      inFlight.current = false;
      setBusy(false);
      setRefresh(value => value + 1);
    }
  }

  return (
    <div className="space-y-1 rounded-lg border border-warn/40 p-2" data-testid="serial-prop-registration-pending">
      {pending.length > 0 && <p>로컬 저장 완료 · 연재 소재 등록 기록 확인 필요 ({pending.length}개)</p>}
      {pending.map(({ stamp, conflict }) => <div key={stamp.stampId} className="flex items-center justify-between gap-2">
        <span>{stamp.name}{conflict ? " — 기존 등록 내용 불일치" : " — 등록 기록 없음"}</span>
        {!conflict && <button type="button" disabled={busy} className="min-h-11 rounded border border-line px-2"
          onClick={() => void repair(stamp)}>연재 소재 등록 복구</button>}
      </div>)}
      {errorMessage && <p role="alert">{errorMessage}</p>}
    </div>
  );
}
