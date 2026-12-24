import "../localization/creator-media-i18n";
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, listeners } from "@/domains/auth/public/session/auth-session-state";
import { generativeAiOffMessage, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";
import { getUnifiedAiAuxSnapshot, useUnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";
import { useT } from "@/shared/lib/i18n";
import { personalInferenceScope } from "../ai/personal-inference-client";
import { CreatorMediaLocaleBoundary } from "../localization/CreatorMediaLocaleBoundary";
import { promoMaxPanels, type PromoProject } from "./promo-model";
import { promoJobActive, promoJobComplete, promoSynopsisScenes, PromoJobError, type PromoJobReceipt } from "./promo-image-job-contract";
import { createPromoJobStorage } from "./promo-image-job-storage";
import { createPromoImageJobManager } from "./promo-image-job-manager";

interface Props {
  readonly project: PromoProject;
  readonly disabled: boolean;
  readonly onApply: (expected: PromoProject, next: PromoProject, message: string, guard: () => boolean) => boolean;
}
interface Session { readonly scope: string; readonly auth: number; readonly revision: number }
type Preview = { receipt: PromoJobReceipt; source: PromoProject; next: PromoProject; kind: "source" | "generated" };
type Manager = ReturnType<typeof createPromoImageJobManager>;
const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; };
const BUTTON = "min-h-11 min-w-11 max-w-full whitespace-normal rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";
const PREFIX = "creatorMedia.promoJob.";
const OFF = "turned-off";

export function PromoImageJobControls(props: Props) {
  const auth = useSyncExternalStore(subscribe, getAuthSessionRevision, getAuthSessionRevision);
  const { revision } = useUnifiedAiAuxSettings(); const scope = personalInferenceScope();
  return <CreatorMediaLocaleBoundary>
    <SessionControls key={JSON.stringify([auth, revision, scope])} {...props} scope={scope} auth={auth} revision={revision} />
  </CreatorMediaLocaleBoundary>;
}

function SessionControls({ project, disabled, onApply, scope, auth, revision }: Props & Session) {
  const t = useT(); const label = useId();
  const [text, setText] = useState(""); const [consentFor, setConsentFor] = useState<string | null>(null);
  const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<PromoJobReceipt[]>([]); const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [alert, setAlert] = useState(""); const [status, setStatus] = useState("");
  const [removal, setRemoval] = useState("");
  const storage = useMemo(() => createPromoJobStorage(scope), [scope]);
  const operation = useRef<AbortController | null>(null);
  const row = rows.find((value) => value.id === selected) ?? rows[0];
  const room = promoMaxPanels(project.seconds) - project.panels.length;
  const locked = disabled || busy;

  useLayoutEffect(() => {
    setPreview(null); setRemoval(""); setConsentFor(null); setBusy(false); setAlert(""); setStatus("");
    return () => { operation.current?.abort(); operation.current = null; };
  }, [project, disabled]);

  function stop() {
    operation.current?.abort(); operation.current = null;
    setBusy(false); setStatus("stopped"); setAlert(""); setConsentFor(null);
  }
  function resetReview() { setPreview(null); setConsentFor(null); setAlert(""); setStatus(""); setRemoval(""); }
  async function run(action: (manager: Manager, current: () => boolean) => Promise<string>) {
    if (disabled || operation.current) return;
    const controller = new AbortController(); operation.current = controller;
    const current = () => operation.current === controller && !controller.signal.aborted && getAuthSessionRevision() === auth
      && getUnifiedAiAuxSnapshot().revision === revision && personalInferenceScope() === scope;
    const manager = createPromoImageJobManager({ scope, storage, current, signal: controller.signal, onSaved: (items) => {
      if (current()) { setRows(items); setReady(true); }
    } });
    setBusy(true); setStatus(""); setAlert(""); setRemoval("");
    try { const message = await action(manager, current); if (current()) setStatus(message); }
    catch (cause) {
      if (current()) { setPreview(null); setAlert(isGenerativeAiOffError(cause) ? OFF : cause instanceof PromoJobError ? cause.code : "failed"); }
    } finally {
      if (operation.current === controller) { operation.current = null; setBusy(false); setConsentFor(null); }
    }
  }
  function review(entry: PromoJobReceipt, kind: Preview["kind"]) {
    resetReview();
    void run(async (manager, current) => {
      const next = await manager.preview(entry, project, kind);
      if (current()) setPreview({ receipt: entry, source: project, next, kind });
      return "reviewReady";
    });
  }
  function apply(reviewed: Preview) {
    void run(async (manager, current) => {
      await manager.find(reviewed.receipt);
      const message = reviewed.kind === "source" ? "restored" : "applied";
      if (!current() || reviewed.source !== project || !onApply(reviewed.source, reviewed.next, t(PREFIX + message), current)) throw new PromoJobError("changed");
      setPreview(null);
      return message;
    });
  }
  function fromSynopsis() {
    resetReview();
    try { setText(promoSynopsisScenes(project)); setStatus("excerpt"); }
    catch { setAlert("plan"); }
  }
  const consentLabel = (id: string, value: string) => <label htmlFor={id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 text-sm leading-6">
    <input id={id} type="checkbox" checked={consentFor === value} disabled={locked} className="size-5 shrink-0"
      onChange={(event) => { setConsentFor(event.target.checked ? value : null); setPreview(null); setRemoval(""); }} />
    <span>{t(PREFIX + (value ? "retryConsent" : "consentLabel"))}</span>
  </label>;

  return <section aria-labelledby={label} data-testid="promo-image-jobs" className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 text-fg [overflow-wrap:anywhere] [word-break:keep-all] sm:p-4">
    <h3 id={label} className="text-lg font-bold">{t("creatorMedia.promoJob.title")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("creatorMedia.promoJob.description")}</p>
    <button type="button" className={BUTTON} disabled={locked} data-action="read" onClick={() => {
      resetReview(); void run(async (manager) => { const existing = await manager.read(); return existing.length ? "loaded" : "empty"; });
    }}>{t("creatorMedia.promoJob.read")}</button>
    {ready ? <>
      <div className="space-y-2">
        <label htmlFor={label + "-scenes"} className="block text-sm font-semibold">{t("creatorMedia.promoJob.scenes", { count: room })}</label>
        <p id={label + "-help"} className="text-sm leading-6 text-fg-2">{t("creatorMedia.promoJob.format")}</p>
        <textarea id={label + "-scenes"} rows={4} maxLength={7600} disabled={locked} value={text} aria-describedby={label + "-help"}
          className="min-h-28 w-full min-w-0 rounded-xl border border-line bg-card p-3 text-sm text-fg"
          onChange={(event) => { resetReview(); setText(event.target.value); }} />
        <button type="button" className={BUTTON} disabled={locked || !room || !project.synopsis.trim()} data-action="excerpt" onClick={fromSynopsis}>{t("creatorMedia.promoJob.shorten")}</button>
        {consentLabel(label + "-new", "")}
        <button type="button" className={BUTTON} disabled={locked || consentFor !== "" || !room || !text.trim() || rows.some(promoJobActive)}
          data-action="submit" onClick={() => {
            setPreview(null); void run(async (manager, current) => {
              const saved = await manager.submit(project, text, consentFor === ""); if (current()) setSelected(saved.id); return "submitted";
            });
          }}>{t("creatorMedia.promoJob.submit")}</button>
      </div>
      {row ? <div className="min-w-0 space-y-3 rounded-xl border border-line p-3">
        <label htmlFor={label + "-jobs"} className="block text-sm font-semibold">{t("creatorMedia.promoJob.history")}</label>
        <select id={label + "-jobs"} value={row.id} disabled={locked} className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-2 text-sm text-fg"
          onChange={(event) => { resetReview(); setSelected(event.target.value); }}>
          {rows.map((entry) => <option key={entry.id} value={entry.id}>{entry.title || t("creatorMedia.promoJob.untitled")} · {new Date(entry.createdAt).toLocaleString()}</option>)}
        </select>
        <p className="text-sm leading-6">{t("creatorMedia.promoJob.progress", {
          state: t(PREFIX + "state." + (row.job?.state ?? row.submission)), percent: Math.round(row.job?.progress ?? 0),
          saved: Math.max(0, row.files.length - 1), total: row.scenes.length,
        })}</p>
        <ol className="list-decimal space-y-1 ps-5 text-sm leading-6">{row.scenes.map((item, index) => <li key={row.id + "-" + index}>{item.description} · {item.caption}</li>)}</ol>
        <div className="flex flex-wrap gap-2">
          {(!row.job || promoJobActive(row)) ? <button type="button" className={BUTTON} disabled={locked} data-action="refresh" onClick={() => {
            resetReview(); void run(async (manager) => { await manager.refresh(row); return "checked"; });
          }}>{t("creatorMedia.promoJob.refresh")}</button> : null}
          {row.submission === "prepared" && !row.job ? <button type="button" className={BUTTON} disabled={locked} data-action="park" onClick={() => {
            resetReview(); void run(async (manager) => { const parked = await manager.park(row); return parked.submission === "parked" ? "parked" : "checked"; });
          }}>{t("creatorMedia.promoJob.park")}</button> : null}
          {promoJobActive(row) ? <button type="button" className={BUTTON} disabled={locked} data-action="cancel-job" onClick={() => {
            resetReview(); void run(async (manager) => { await manager.cancel(row); return "checked"; });
          }}>{t("creatorMedia.promoJob.cancelJob")}</button> : null}
          {row.job?.state === "succeeded" && !promoJobComplete(row) ? <button type="button" className={BUTTON} disabled={locked} data-action="collect" onClick={() => {
            resetReview(); void run(async (manager) => { await manager.collect(row); return "collected"; });
          }}>{t("creatorMedia.promoJob.collect")}</button> : null}
          <button type="button" className={BUTTON} disabled={locked} data-action="source" onClick={() => review(row, "source")}>{t("creatorMedia.promoJob.source")}</button>
          {promoJobComplete(row) ? <button type="button" className={BUTTON} disabled={locked} data-action="preview" onClick={() => review(row, "generated")}>{t("creatorMedia.promoJob.preview")}</button> : null}
        </div>
        {!row.job ? <>
          {consentLabel(label + "-retry", row.id)}
          <button type="button" className={BUTTON} disabled={locked || consentFor !== row.id} data-action="retry" onClick={() => {
            setPreview(null); void run(async (manager) => { await manager.retry(row, consentFor === row.id); return "checked"; });
          }}>{t("creatorMedia.promoJob.retry")}</button>
        </> : null}
        {preview?.receipt.id === row.id && preview.source === project ? <div className="space-y-2">
          <p className="text-sm font-semibold">{t("creatorMedia.promoJob.previewSummary", { title: preview.next.title, count: preview.next.panels.length, seconds: preview.next.seconds })}</p>
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
            {preview.next.panels.map((panel, index) => <figure key={panel.id} className="min-w-0">
              <img src={panel.src} className="max-h-52 w-full rounded-lg object-contain" alt={panel.description || t("creatorMedia.promoJob.sceneAlt", { number: index + 1 })} />
              <figcaption className="text-sm leading-6">{panel.caption}</figcaption>
            </figure>)}
          </div>
          {preview.kind === "source" ? <p className="text-sm leading-6">{t("creatorMedia.promoJob.restoreWarning")}</p> : null}
          <button type="button" className={BUTTON} disabled={locked} data-action="apply" onClick={() => apply(preview)}>{t(PREFIX + (preview.kind === "source" ? "restore" : "apply"))}</button>
          <button type="button" className={BUTTON} disabled={locked} onClick={resetReview}>{t("creatorMedia.promoJob.dismiss")}</button>
        </div> : null}
        {!promoJobActive(row) ? <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} disabled={locked} onClick={() => {
            if (removal !== row.id) { resetReview(); setRemoval(row.id); return; }
            void run(async (manager, current) => { await manager.forget(row); if (current()) setSelected(""); return "forgotten"; });
          }}>{t(PREFIX + (removal === row.id ? "confirmForget" : "forget"))}</button>
          {removal === row.id ? <button type="button" className={BUTTON} disabled={locked} onClick={resetReview}>{t("creatorMedia.promoJob.dismiss")}</button> : null}
        </div> : null}
      </div> : null}
    </> : null}
    {busy ? <button type="button" className={BUTTON} data-action="stop" onClick={stop}>{t("creatorMedia.promoJob.stop")}</button> : null}
    {alert ? <p role="alert" className="text-sm leading-6">{alert === OFF ? generativeAiOffMessage() : t(PREFIX + alert)}</p> : null}
    {busy || status ? <p role="status" className="text-sm leading-6 text-fg-2">{t(PREFIX + (busy ? "working" : status))}</p> : null}
  </section>;
}
