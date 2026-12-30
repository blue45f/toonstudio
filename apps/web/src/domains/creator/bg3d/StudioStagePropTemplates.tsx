"use no memo";
import { ChevronDown, Layers3 } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { createStageModelResolver } from "./studio-stage-model-identity";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StagePropTemplate, StudioStagePropTemplateErrorCode } from "./studio-stage-prop-template-records";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly busy: boolean;
  readonly onPreview?: () => void;
}
const control = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-sm text-fg hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING;
const field = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-sm text-fg " + STUDIO_FOCUS_RING;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function propOwner(h: StudioBg3dSceneAssistantHost) {
  const actor = getAuthUserId();
  if ((h.cutTeamDocument || h.cutWorkId) && (!actor || !h.cutWorkId)) return null;
  if (h.recoveryScope?.durability === "durable" && h.recoveryScope.authUserId !== actor) return null;
  const scope = h.cutWorkId || h.cutDocumentKey;
  return scope ? JSON.stringify([actor ? "user:" + actor : "guest", h.cutWorkId ? "work" : "page", scope]) : null;
}

/** 선택한 부모를 따라온 자식도 검사한다. 인물에 연결된 소품은 손에서 내려놓은 뒤 저장한다. */
function onlyProps(h: StudioBg3dSceneAssistantHost, ids: readonly string[]) {
  const resolve = createStageModelResolver(h);
  const models = new Map(h.customModels?.map(model => [model.id, model]));
  const primitives = new Map(h.primitives?.map(node => [node.id, node]));
  return ids.length > 0 && ids.every(id => {
    if (h.effectivelyVisibleLayerIds?.has(id) === false) return false;
    const primitive = primitives.get(id);
    if (primitive) return primitive.visible !== false && !primitive.locked;
    const model = models.get(id);
    if (!model || model.handGrip || !model.modelId) return false;
    const identity = resolve(model);
    return identity.kind === "prop" && !identity.locked && !model.pose && !model.bodyProportions && !!identity.contentHash
      && (identity.registeredProp || h.genericModelClassifications?.get(model.modelId) === "prop");
  });
}

export function StudioStagePropTemplates(props: Props) {
  const revision = useSyncExternalStore(subscribe, getAuthSessionRevision, getAuthSessionRevision);
  const { h } = props, owner = propOwner(h);
  if (!h.objectClipboard || !owner || h.frozenCut) return null;
  const scope = JSON.stringify([revision, owner, h.sharedStageSessionScopeKey, h.cutDocumentKey]);
  return <PropShelf {...props} key={scope} owner={owner} revision={revision} />;
}

type Action = "list" | "save" | "place" | "remove";
function PropShelf({ h, busy, onPreview, owner, revision }: Props & { owner: string; revision: number }) {
  const bt = useBilingual("StudioStagePropTemplates");
  const [expanded, setExpanded] = useState(false);
  const [entries, setEntries] = useState<readonly StagePropTemplate[] | null>(null);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useId();
  const entry = entries?.find(item => item.id === selected) ?? entries?.[0];
  const blocked = busy || !!pending || Boolean(h.objectClipboard?.disabled);
  const ids = [...(h.selectedIds ?? [])];
  const valid = expanded && onlyProps(h, ids);
  const session = h.sharedStageSessionScopeKey, page = h.cutDocumentKey;
  const sameScope = () => h.open && !h.frozenCut && getAuthSessionRevision() === revision && propOwner(h) === owner
    && h.sharedStageSessionScopeKey === session && h.cutDocumentKey === page;
  useLayoutEffect(() => () => { active.current?.abort(); }, []);

  const message = (cause: unknown, action: Action): string => {
    const code = cause instanceof Error && "code" in cause ? cause.code : cause;
    const messages: Record<StudioStagePropTemplateErrorCode, string> = {
      duplicate: bt("같은 이름의 조합이 있어요. 다른 이름을 써 주세요.", "That set name is taken. Choose another name."),
      name: bt("조합 이름을 80자 이내로 적어 주세요.", "Enter a set name of up to 80 characters."),
      selection: bt("보이는 소품과 도형만 선택해 주세요. 손에 든 소품은 먼저 내려놓으세요.",
        "Select only visible props and shapes. Put down held props first."),
      changed: bt("장면이나 선택이 바뀌었어요. 다시 선택해 주세요.", "The scene or selection changed. Select the props again."),
      missing: bt("조합을 찾을 수 없어요. 목록을 새로고침해 주세요.", "Set not found. Refresh the list."),
      full: bt("조합 보관함이 가득 찼어요. 사용하지 않는 조합을 지워 주세요.", "The shelf is full. Remove unused sets."),
      corrupt: bt("저장된 조합을 확인할 수 없어요. 기존 자료는 그대로예요.", "Could not verify the saved sets. Existing data is unchanged."),
      source: bt("소품 원본이나 사용 권한을 확인할 수 없어요. 모델 보관함을 확인해 주세요.",
        "Could not verify the original props or their permissions. Check your model library."),
    };
    if (typeof code === "string" && Object.hasOwn(messages, code)) return messages[code as StudioStagePropTemplateErrorCode];
    return action === "place" ? messages.source : bt("조합 보관함을 사용할 수 없어요. 브라우저 저장 공간을 확인하고 다시 시도해 주세요.",
      "Cannot access your prop sets. Check browser storage and try again.");
  };

  const run = async (action: Action) => {
    const clipboard = h.objectClipboard;
    if (!clipboard || active.current || !sameScope() || (action !== "list" && blocked)) return;
    const controller = new AbortController();
    active.current = controller;
    const isCurrent = () => !controller.signal.aborted && sameScope();
    const operation = { isCurrent, signal: controller.signal };
    setPending(action); setConfirming(false); setNotice(""); setError("");
    try {
      const selection = action === "save" ? clipboard.captureSelection() : null;
      if (action === "save" && (!selection || !onlyProps(h, selection.document.nodes.map(node => node.id)))) {
        setError(message("selection", action));
        return;
      }
      const { createStagePropTemplateLibrary, verifyStagePropTemplateSources } = await import("./studio-stage-prop-template-storage");
      if (!isCurrent()) return;
      const library = createStagePropTemplateLibrary();
      if (action === "place" && entry) {
        const saved = await library.read(owner, entry.id);
        if (!isCurrent()) return;
        let previewStarted = false;
        const placementFailure = bt("조합을 배치하지 못했어요. 소품 원본과 사용 권한을 확인하고 다시 시도해 주세요.",
          "Could not place the set. Check the source models and their permissions, then try again.");
        if (h.error === placementFailure) h.setError?.(null);
        const started = await clipboard.placeSelection({
          document: saved.document, label: bt("소품 조합 추가", "Add prop set"),
          // 미리보기가 시작되면 패널이 닫혀도 배치 컨트롤러가 세션을 지킨다.
          isCurrent: () => (previewStarted || !controller.signal.aborted) && sameScope(),
          verify: sources => verifyStagePropTemplateSources(saved, sources),
          reportFailure() {
            if (sameScope()) h.setError?.(placementFailure);
            return placementFailure;
          },
        });
        previewStarted = started;
        if (started && sameScope()) onPreview?.();
        else if (isCurrent()) setError(placementFailure);
        return;
      }
      const next = selection ? await library.save(owner, name, selection, operation)
        : action === "remove" && entry ? await library.remove(owner, entry.id, operation)
          : await library.list(owner);
      if (!isCurrent()) return;
      setEntries(next);
      if (selection) {
        setSelected(next[0]?.id ?? ""); setName("");
        setNotice(bt("조합을 저장했어요. 다른 컷에서도 꺼내 쓰세요.", "Set saved. You can use it in another panel."));
      } else if (action === "remove") {
        setSelected(""); setNotice(bt("조합만 삭제했어요. 원본과 장면은 그대로예요.", "Set removed. Original models and scenes are unchanged."));
      }
    } catch (cause) {
      if (isCurrent()) {
        setError(message(cause, action));
        if (action === "save") input.current?.focus();
      }
    } finally {
      if (active.current === controller) { active.current = null; if (!controller.signal.aborted) setPending(null); }
    }
  };

  return <div className="grid min-w-0 gap-1.5 text-xs text-fg [word-break:keep-all] [overflow-wrap:anywhere]" data-studio-shortcut-boundary="true">
    <button type="button" className={control} aria-expanded={expanded} aria-controls={panel}
      onClick={() => { setExpanded(!expanded); if (!expanded) void run("list"); }}>
      <Layers3 size={16} aria-hidden />{bt("내 소품 조합", "My prop sets")}
      <ChevronDown size={16} aria-hidden className={expanded ? "rotate-180" : ""} />
    </button>
    <div id={panel} hidden={!expanded}>
      <div className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-line bg-panel p-2" aria-busy={!!pending}>
        <p>{h.cutWorkId ? bt("이 브라우저에서 같은 작품의 다른 컷에도 쓸 수 있어요.", "Available in this browser across panels in this project.")
          : bt("이 브라우저에서 같은 페이지의 다른 컷에도 쓸 수 있어요.", "Available in this browser across panels on this page.")}</p>
        {entry && <div className="grid min-w-0 gap-1.5">
          <select aria-label={bt("저장한 소품 조합", "Saved prop sets")} className={field} value={entry.id}
            disabled={!!pending} onChange={event => { setSelected(event.target.value); setConfirming(false); setNotice(""); setError(""); }}>
            {entries?.map(item => <option key={item.id} value={item.id}>{item.name} · {bt(item.document.nodes.length + "개", item.document.nodes.length + " items")}</option>)}
          </select>
          {!entry.commercialUse && <p>{bt("상업 이용이 제한된 소품이 있어요.", "Some props have commercial use restrictions.")}</p>}
          {confirming && <p role="alert">{bt("‘" + entry.name + "’ 조합만 삭제할까요? 원본과 장면은 유지돼요.", "Remove “" + entry.name + "”? Original models and scenes will stay.")}</p>}
          <div className="flex flex-wrap gap-1.5">
            {confirming ? <>
              <button type="button" className={control + " flex-1"} onClick={() => setConfirming(false)}>{bt("취소", "Cancel")}</button>
              <button type="button" className={control} disabled={blocked} onClick={() => void run("remove")}>{bt("조합만 삭제", "Remove set")}</button>
            </> : <>
              <button type="button" className={control + " flex-1"} disabled={blocked} onClick={() => void run("place")}>{bt("장면에 추가", "Add to scene")}</button>
              <button type="button" className={control} disabled={blocked} onClick={() => setConfirming(true)}>{bt("조합 삭제", "Delete set")}</button>
            </>}
          </div>
        </div>}
        {!entry && entries && <p>{bt("저장한 조합이 없어요.", "No saved sets yet.")}</p>}
        {entries && !confirming && (valid ? <>
          <p>{bt(ids.length + "개 선택 · 연결된 하위 소품도 함께 저장해요.", ids.length + " selected · Child props are included.")}</p>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-1.5">
            <input ref={input} className={field} value={name} maxLength={80} aria-label={bt("소품 조합 이름", "Prop set name")}
              placeholder={bt("예) 책상 위 필기구", "e.g. Desk supplies")} readOnly={!!pending} onChange={event => setName(event.target.value)} />
            <button type="button" className={control} disabled={blocked || !name.trim()} onClick={() => void run("save")}>{bt("조합 저장", "Save set")}</button>
          </div>
        </> : <p>{ids.length ? bt("인물과 배경을 빼고, 잠기지 않은 소품이나 도형만 선택해 주세요. 손에 든 소품은 먼저 내려놓으세요.",
          "Select only unlocked props or shapes. Leave out characters and backgrounds, and put down held props first.")
          : bt("배치에서 ‘여러 개 선택’으로 소품이나 도형을 고르면 조합으로 저장할 수 있어요.", "Use multi-select in Arrange to save props or shapes as a set.")}</p>)}
        {error && <p role="alert">{error}</p>}
        {(pending || notice) && <p role="status">{pending ? bt("조합을 확인하고 있어요…", "Checking prop sets…") : notice}</p>}
        {error && <button type="button" disabled={!!pending} className={control} onClick={() => void run("list")}>{bt("목록 새로고침", "Refresh list")}</button>}
      </div>
    </div>
  </div>;
}
