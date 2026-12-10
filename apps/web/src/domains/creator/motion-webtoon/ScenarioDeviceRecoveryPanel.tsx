import { useEffect, useState } from "react";
import type { ScenarioNodeGraphDocument } from "@toonstudio/contracts/scenario-node-pipeline";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useScenarioDeviceScope } from "./scenario-device-store";
import { downloadScenarioTextBlob } from "./scenario-motion-srt-cuesheet-sync";
import { listScenarioRecoveryCandidates, readScenarioRecoveryCandidate,
  type ScenarioRecoveryCandidate, type ScenarioRecoveryPreview } from "./scenario-storage-recovery";

interface Props {
  readonly actorId: string; readonly disabled: boolean;
  readonly onRestore: (preview: ScenarioRecoveryPreview) => Promise<ScenarioNodeGraphDocument | null>;
  readonly onRestored: (graph: ScenarioNodeGraphDocument) => void;
}
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg disabled:opacity-50";

/** 저장본을 먼저 확인한다. 현재 원고와 원본의 보관 ACK가 있어야 교체한다. */
export function ScenarioDeviceRecoveryPanel({ actorId, disabled, onRestore, onRestored }: Props) {
  const bt = useBilingual("ScenarioDeviceRecoveryPanel");
  const { epoch, capture } = useScenarioDeviceScope(actorId);
  const [items, setItems] = useState<readonly ScenarioRecoveryCandidate[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [preview, setPreview] = useState<(ScenarioRecoveryPreview & { readonly scopeCurrent: () => boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setItems([]); setCursor(null); setPreview(null); setLoaded(false); setError(""); setBusy(false); }, [epoch]);
  const run = async (work: (current: () => boolean) => Promise<void>) => {
    if (busy || disabled) return;
    const current = capture();
    if (!current()) return;
    setBusy(true); setError("");
    try { await work(current); }
    catch (cause) { if (current()) setError(cause instanceof Error ? cause.message : bt("기기 원본을 확인하지 못했어요.", "Could not read the device original.")); }
    finally { if (current()) setBusy(false); }
  };
  const list = (more = false) => void run(async (current) => {
    const page = await listScenarioRecoveryCandidates(actorId, current, more ? cursor : null);
    if (!current()) return;
    setItems((previous) => more ? [...previous, ...page.items] : page.items);
    setCursor(page.nextCursor); setLoaded(true); setPreview(null);
  });
  const read = (id: string) => void run(async (current) => {
    const next = await readScenarioRecoveryCandidate(actorId, id, current);
    if (current()) setPreview({ ...next, scopeCurrent: current });
  });
  return <details className="mt-3 min-w-0 rounded-xl border border-line p-3 text-xs [word-break:keep-all]">
    <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{bt("기기 원고·문체 복구", "Recover device manuscripts and styles")}</summary>
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => list()}>{bt("보존된 원본 확인", "Find preserved originals")}</button>
      {items.length > 0 ? <select aria-label={bt("복구할 기기 원본", "Device original to recover")} value={preview?.candidate.id ?? ""}
        disabled={busy || disabled} className="min-h-11 min-w-0 max-w-full flex-1 rounded-xl border border-line bg-panel px-3"
        onChange={(event) => { if (event.target.value) read(event.target.value); }}>
        <option value="">{bt("원본 선택", "Select an original")}</option>
        {items.map((item, index) => <option key={item.id} value={item.id}>{`${index + 1}. ${item.title} · ${item.source === "current"
          ? bt("현재 저장본", "Current save") : item.source === "project" ? bt("작품 저장본", "Project save") : bt("복구 사본", "Recovery copy")}`}</option>)}
      </select> : null}
      {cursor ? <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => list(true)}>{bt("더 보기", "Show more")}</button> : null}
    </div>
    {busy ? <p role="status" className="mt-2">{bt("원본을 확인하고 있어요…", "Checking the original…")}</p> : null}
    {loaded && items.length === 0 ? <p className="mt-2">{bt("이 계정의 기기 복구본이 없어요.", "There are no device recovery copies for this account.")}</p> : null}
    {preview ? <section aria-label={bt("기기 원본 확인", "Review device original")} className="mt-3 space-y-2">
      <p className="break-words font-semibold">{preview.candidate.title}</p>
      <p>{preview.draft
        ? bt("확인하면 이 원고를 열어요. 현재 저장본과 선택한 원본은 복구 사본으로 보존해요.", "Confirm to open this manuscript. The current save and selected original remain available as recovery copies.")
        : bt("이 원본은 원고로 열 수 없어요. 원문 파일을 내려받아 보관할 수 있어요.", "This original cannot be opened as a manuscript. Download its unchanged contents to keep them.")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={() => {
          if (!preview.scopeCurrent()) { setError(bt("계정이 바뀌었어요. 원본을 다시 확인해 주세요.", "The account changed. Review the original again.")); return; }
          downloadScenarioTextBlob("scenario-device-original.json", preview.raw);
        }}>{bt("원문 다운로드", "Download original")}</button>
        {preview.draft ? <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void run(async (current) => {
          const { scopeCurrent, ...verifiedPreview } = preview;
          if (!scopeCurrent()) throw new Error(bt("계정이 바뀌었어요. 원본을 다시 확인해 주세요.", "The account changed. Review the original again."));
          const graph = await onRestore(verifiedPreview);
          if (current() && graph) { onRestored(graph); setPreview(null); setLoaded(false); setItems([]); setCursor(null); }
        })}>{bt("사본 보존 후 원고 열기", "Preserve copies and open")}</button> : null}
      </div>
    </section> : null}
    {error ? <p role="alert" className="mt-2 text-bad">{error}</p> : null}
  </details>;
}
