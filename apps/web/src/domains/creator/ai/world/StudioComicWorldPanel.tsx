import { useEffect, useMemo, useRef, useState } from "react";
import type { OrgWorldviewDetail } from "@toonstudio/contracts/org-worldview";
import type { StudioComicWorldPlace, StudioComicWorldRule, StudioComicWorldSelection } from "@toonstudio/contracts/studio-comic-world";

import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { listWorkOrgWorldviews } from "../../production-hub/org-worldview-api";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { createStudioComicWorldPlace } from "./studio-comic-world-import";
import type { StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";
import { StudioComicWorldPlaceEditor } from "./StudioComicWorldPlaceEditor";
import { StudioComicWorldImports } from "./StudioComicWorldImports";
import { StudioComicWorldSelectionPanel } from "./StudioComicWorldSelectionPanel";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
interface Props { readonly library: StudioComicWorldLibraryController; readonly nativeProjectId?: string | null; readonly workId?: string | null; readonly disabled?: boolean;
  readonly selection?: StudioComicWorldSelection; readonly onSelectionChange?: (next: StudioComicWorldSelection) => Promise<void> }
const placeContent = (place: StudioComicWorldPlace) => JSON.stringify({ name: place.name, aliases: place.aliases, description: place.description,
  visualAnchors: place.visualAnchors, referenceImage: place.referenceImage, rightsStatus: place.rightsStatus,
  canSendToExternalProvider: place.canSendToExternalProvider, active: place.active, locked: place.locked });

export function StudioComicWorldPanel(props: Props) {
  const ownerId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const token = useApp(state => state.sessionToken);
  const identity = useMemo(() => ({ ownerId, authGeneration, token, key: createSecureRandomUuid() }), [ownerId, authGeneration, token]);
  return <WorldPanelContent key={identity.key} {...props} />;
}

function WorldPanelContent({ library, nativeProjectId, workId, disabled, selection, onSelectionChange }: Props) {
  const bt = useBilingual("StudioComicWorldPanel");
  const { state } = library;
  const latest = useRef(library); latest.current = library;
  const [editing, setEditing] = useState<{ place: StudioComicWorldPlace; original: StudioComicWorldPlace | null; confirmed: boolean } | null>(null);
  const [ruleDraft, setRuleDraft] = useState<{ rule: StudioComicWorldRule; original: StudioComicWorldRule | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkedWorldviews, setLinkedWorldviews] = useState<readonly OrgWorldviewDetail[]>([]);
  const pending = useRef(false);
  const submittedPlace = useRef<StudioComicWorldPlace | null>(null);
  const submittedRule = useRef<StudioComicWorldRule | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    setLinkedWorldviews([]);
    if (!workId || state.ownerId === null) return;
    let active = true;
    const scope = captureStudioComicAuthScope();
    void listWorkOrgWorldviews(workId)
      .then(response => { if (active && studioComicAuthScopeIsCurrent(scope)) setLinkedWorldviews(response.worldviews); })
      .catch(() => { if (active && studioComicAuthScopeIsCurrent(scope)) setLinkedWorldviews([]); });
    return () => { active = false; };
  }, [workId, state.ownerId]);
  const blocked = disabled || busy || !state.ready;

  function editPlace(place: StudioComicWorldPlace, original: StudioComicWorldPlace | null) {
    submittedPlace.current = null;
    setEditing({ place, original, confirmed: state.confirmedInstances[place.id] === place.instanceId });
  }

  function editRule(rule: StudioComicWorldRule, original: StudioComicWorldRule | null) {
    submittedRule.current = null; setRuleDraft({ rule, original });
  }

  async function action(task: () => Promise<void>) {
    if (pending.current) return;
    const scope = captureStudioComicAuthScope();
    pending.current = true; setBusy(true); setError(null);
    try { await task(); }
    catch (cause) { if (mounted.current && studioComicAuthScopeIsCurrent(scope)) setError(cause instanceof Error ? cause.message : bt("자료실 변경을 저장하지 못했어요.", "Could not save the library change.")); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }

  async function savePlace(next: StudioComicWorldPlace) {
    const current = latest.current;
    const original = editing?.original;
    const existing = current.state.document.places.find(place => place.id === next.id);
    const ownAttempt = existing && submittedPlace.current?.id === existing.id && placeContent(existing) === placeContent(submittedPlace.current);
    if (original && (!existing || existing.instanceId !== original.instanceId && (editing?.confirmed || current.state.confirmedInstances[existing.id] !== existing.instanceId)
      || !ownAttempt && placeContent(existing) !== placeContent(original))) throw new Error(bt("이 장소를 다른 화면에서 수정했어요. 입력을 보존했으니 최신 장소를 확인해 주세요.", "This place was changed elsewhere. Your input is preserved; review the latest place."));
    if (!original && existing && !ownAttempt) throw new Error(bt("같은 식별자의 장소가 이미 있어요. 새 장소로 다시 시작해 주세요.", "A place with this identifier already exists. Start a new place."));
    const place = { ...next, ...(existing ? { instanceId: existing.instanceId, createdAt: existing.createdAt, revision: existing.revision + 1 } : {}), updatedAt: new Date().toISOString() };
    const document = { ...current.state.document, places: existing ? current.state.document.places.map(item => item.id === place.id ? place : item) : [...current.state.document.places, place] };
    submittedPlace.current = place;
    await current.saveDocument(document, current.state.localRevision);
    if (mounted.current) setEditing(null);
  }

  async function saveRule() {
    if (!ruleDraft) return;
    const current = latest.current;
    const existing = current.state.document.rules.find(rule => rule.id === ruleDraft.rule.id);
    if (ruleDraft.original && JSON.stringify(existing) !== JSON.stringify(ruleDraft.original) && JSON.stringify(existing) !== JSON.stringify(submittedRule.current)) throw new Error(bt("이 규칙이 바뀌었어요. 입력을 보존했으니 최신 내용을 비교해 주세요.", "This rule changed. Your input is preserved; compare the latest version."));
    const rules = existing ? current.state.document.rules.map(rule => rule.id === existing.id ? ruleDraft.rule : rule) : [...current.state.document.rules, ruleDraft.rule];
    submittedRule.current = ruleDraft.rule;
    await current.saveDocument({ ...current.state.document, rules }, current.state.localRevision);
    if (mounted.current) setRuleDraft(null);
  }

  const statusText = state.status === "loading" ? bt("자료실 불러오는 중…", "Loading library…")
    : state.status === "saving" ? bt("계정에 저장 중…", "Saving to account…")
      : state.status === "synced" ? bt("계정과 동기화됨", "Synced with account")
        : state.status === "pending" ? bt("기기 초안 저장됨 · 계정 저장 대기", "Device draft saved · account save pending")
          : state.status === "local" ? bt("이 기기에 저장됨", "Saved on this device")
            : state.status === "conflict" ? bt("두 저장본 비교 필요", "Compare both saved versions") : bt("저장 상태 확인 필요", "Check save status");

  return <section aria-label={bt("장소와 공통 규칙", "Places and shared rules")} className="space-y-4 rounded-xl border border-line bg-panel p-4 [word-break:keep-all]">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{bt("장소와 공통 규칙", "Places and shared rules")}</h3><p role="status" className="text-xs text-fg-2">{statusText}</p></div>
    <p className="text-sm text-fg-2">{bt("반복 등장하는 장소의 구조와 특징을 저장하고 이 작품에서 사용할 자료를 선택하세요. 저장한 컷의 장소 묘사는 자동으로 바뀌지 않아요.", "Save recurring locations and select materials for this comic. A panel's saved place description does not change automatically.")}</p>
    {linkedWorldviews.length > 0 && <div aria-label={bt("연결된 조직 정본 세계관", "Linked organization canon worldviews")} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2">
      <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent">{bt("조직 정본 · 읽기 전용", "Org canon · read-only")}</span>
      {linkedWorldviews.map(detail => <span key={detail.worldview.id} className="font-semibold text-fg">
        {detail.worldview.title} ({detail.characters.length}{bt("명", " chars")})
      </span>)}
    </div>}
    {selection && onSelectionChange && <StudioComicWorldSelectionPanel library={library} selection={selection} disabled={blocked} onChange={onSelectionChange} />}
    <div className="flex flex-wrap gap-2">
      {state.ownerId !== null && <button type="button" className={BUTTON} disabled={blocked || state.status === "saving" || Boolean(state.conflict) || Boolean(state.deviceConflict)} onClick={() => void action(() => library.sync())}>{bt("계정에 저장", "Save to account")}</button>}
      <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void action(() => library.retry())}>{bt("저장 다시 시도", "Retry saving")}</button>
    </div>
    {(state.error || state.localError) && <p role="alert" className="break-words text-sm text-bad">{state.error ?? bt("기기 저장에 실패했어요. 화면의 입력을 보존했어요.", "Device saving failed. Your on-screen input is preserved.")}</p>}
    {state.deviceConflict && <div className="space-y-2 rounded-lg border border-warn p-3">
      <p className="text-sm">{bt("다른 창이 이 기기의 자료실을 바꿨어요. 현재 초안은 그대로 보존했어요.", "Another tab changed the device library. Your current draft is preserved.")}</p>
      <details><summary className="min-h-11 cursor-pointer py-3 text-sm">{bt("다른 창의 저장본 보기", "View the other tab's version")}</summary><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify({ places: state.deviceConflict.document.places.map(({ referenceImage: _image, ...place }) => place), rules: state.deviceConflict.document.rules }, null, 2)}</pre></details>
      <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void action(() => library.resolveDeviceConflict("local"))}>{bt("현재 초안으로 기기에 저장", "Save the current draft on device")}</button>
        <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void action(() => library.resolveDeviceConflict("device"))}>{bt("다른 창의 저장본 사용", "Use the other tab's version")}</button></div>
    </div>}
    {state.conflict && <div className="space-y-2 rounded-lg border border-warn p-3">
      <p className="text-sm">{bt("기기 초안과 계정 저장본이 달라요. 계정 저장본을 선택하면 화면의 자료실을 바꿔요. 기기 초안을 선택하면 확인한 계정 버전 위에 저장해요.", "The device draft and account version differ. Choose the account version to replace the displayed library, or save the device draft against the reviewed account revision.")}</p>
      <p className="text-xs text-fg-2">{bt("기기 장소 / 계정 장소", "Device places / account places")}: {state.document.places.length} / {state.conflict.document.places.length}</p>
      <details><summary className="min-h-11 cursor-pointer py-3 text-sm">{bt("계정 저장본 내용 보기", "View account version")}</summary><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify({ places: state.conflict.document.places.map(({ referenceImage: _image, ...place }) => place), rules: state.conflict.document.rules }, null, 2)}</pre></details>
      <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void action(() => library.resolveConflict("local"))}>{bt("기기 초안으로 다시 저장", "Save device draft")}</button>
        <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void action(() => library.resolveConflict("server"))}>{bt("계정 저장본 사용", "Use account version")}</button></div>
    </div>}
    {state.ready && <>
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{bt("장소", "Places")} · {state.document.places.length}/64</h4>
        <button type="button" className={BUTTON} disabled={blocked || state.document.places.length >= 64} onClick={() => editPlace(createStudioComicWorldPlace(), null)}>{bt("장소 추가", "Add place")}</button></div>
      {state.document.places.length === 0 && <p className="text-sm text-fg-2">{bt("아직 등록한 장소가 없어요. 직접 추가하거나 기획 자료를 가져오세요.", "No places yet. Add one or import planning materials.")}</p>}
      <ul className="space-y-2">{state.document.places.map(place => <li key={place.id} className="rounded-lg border border-line bg-card p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{place.name}</p>
          <p className="text-xs text-fg-2">{place.locked ? bt("고정 · ", "Locked · ") : ""}{!place.active ? bt("비활성", "Inactive") : place.rightsStatus === "allowed" && place.canSendToExternalProvider ? bt("AI 참조 가능", "Available to AI") : bt("권한 확인 필요", "Permission required")}</p></div>
          <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={blocked} onClick={() => editPlace(place, place)}>{bt("장소 편집", "Edit place")}</button>
            <button type="button" className={BUTTON} disabled={blocked || place.locked} onClick={() => void action(() => library.saveDocument({ ...state.document, places: state.document.places.filter(item => item.id !== place.id) }, state.localRevision))}>{bt("장소 삭제", "Delete place")}</button></div></div>
        {place.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-fg-2">{place.description}</p>}
      </li>)}</ul>
      {editing && <StudioComicWorldPlaceEditor key={editing.place.id} place={editing.place} onSave={savePlace} onClose={() => setEditing(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{bt("공통 고정 규칙", "Shared fixed rules")} · {state.document.rules.length}/32</h4>
        <button type="button" className={BUTTON} disabled={blocked || state.document.rules.length >= 32} onClick={() => editRule({ id: createSecureRandomUuid(), text: "", active: true }, null)}>{bt("규칙 추가", "Add rule")}</button></div>
      <ul className="space-y-2">{state.document.rules.map(rule => <li key={rule.id} className="rounded-lg border border-line bg-card p-3">
        <p className="whitespace-pre-wrap break-words text-sm">{rule.text}</p><div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={BUTTON} aria-pressed={rule.active} disabled={blocked} onClick={() => void action(() => library.saveDocument({ ...state.document, rules: state.document.rules.map(item => item.id === rule.id ? { ...rule, active: !rule.active } : item) }, state.localRevision))}>{rule.active ? bt("규칙 적용 중", "Rule active") : bt("규칙 적용 안함", "Rule inactive")}</button>
          <button type="button" className={BUTTON} disabled={blocked} onClick={() => editRule(rule, rule)}>{bt("규칙 편집", "Edit rule")}</button>
          <button type="button" className={BUTTON} disabled={blocked} onClick={() => void action(() => library.saveDocument({ ...state.document, rules: state.document.rules.filter(item => item.id !== rule.id) }, state.localRevision))}>{bt("규칙 삭제", "Delete rule")}</button>
        </div></li>)}</ul>
      {ruleDraft && <form className="space-y-2 rounded-lg border border-line p-3" onSubmit={event => { event.preventDefault(); void action(saveRule); }}>
        <label className="block text-sm">{bt("규칙 내용 · 1,000자", "Rule text · 1,000 characters")}<textarea rows={3} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 py-2" value={ruleDraft.rule.text} disabled={busy}
          onChange={event => setRuleDraft({ ...ruleDraft, rule: { ...ruleDraft.rule, text: event.target.value } })} required /></label>
        <div className="flex flex-wrap gap-2"><button type="submit" className={BUTTON} disabled={busy}>{bt("규칙 저장", "Save rule")}</button><button type="button" className={BUTTON} disabled={busy} onClick={() => setRuleDraft(null)}>{bt("닫기", "Close")}</button></div>
      </form>}
      <StudioComicWorldImports library={library} nativeProjectId={nativeProjectId} workId={workId} />
    </>}
    {error && <p role="alert" className="break-words text-sm text-bad">{error}</p>}
  </section>;
}
