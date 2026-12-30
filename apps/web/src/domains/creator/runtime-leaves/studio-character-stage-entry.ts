import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioLocalToolImportAuthorityContext } from "../toolchain/studio-local-tool-import-authority";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import {
  beginStageCharacterEdit, checkStageCharacterCapture, checkStageCharacterEdit,
  type CharacterEditOwner, type CharacterStageEdit, type CharacterStageReturn, type EditStageCharacter,
} from "./studio-character-stage-edit";
import { resolveExactStudioShared3dCharacterIdentity } from "./studio-shared-3d-character-identity";
import { studioBg3dLayerEditSource } from "../studio-cuttoon-editor/runtime/studio-bg3d-layer-resume";
import { isEffectivelyLocked } from "../layer/layers";
import { isStudioFloorPropEntry } from "../contracts/studio-floor-prop";

import type { StudioBg3dSceneDocument } from "../bg3d/studio-bg3d-scene-document";
import type { StudioBackground3DProps } from "../bg3d/StudioBackground3DTypes";
import type { StudioVrmInsertHandler } from "../scene-3d/studio-3d-insert-controller";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";
import type { StudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import type { StudioShared3dStageResolution } from "../workspace/shared-3d-stage-document";

/** 같은 이미지를 복제한 컷이 있어도 이번 작업으로 원고에 반영한 인물 하나만 찾는다. */
export interface StudioCharacterStageEntry {
  readonly pageId: string;
  readonly src: string;
  readonly editedId?: string;
  readonly expectedRuntimeKey?: string;
  readonly previousIds: ReadonlySet<string>;
}

export function enteringCharacterId(entry: StudioCharacterStageEntry | null, pageId: string, elements: readonly El[]) {
  if (!entry?.src || entry.pageId !== pageId) return;
  if (entry.editedId !== undefined && !entry.previousIds.has(entry.editedId)) return;
  const matches = elements.filter(el => el.type === "image" && el.vrmScene && el.src === entry.src
    && (entry.editedId !== undefined ? entry.editedId === el.id : !entry.previousIds.has(el.id)));
  const id = matches[0]?.id;
  if (id && matches.length === 1 && elements.filter(el => el.id === id).length === 1) return id;
}

type StagePage = Pick<PageState, "elements" | "groups" | "linked3dRender" | "shared3dStage">;

/** 한 선화 묶음은 한 곳에만 표시한다. 실제 장면 복제는 선택한 뒤에만 수행한다. */
export function characterStageDestinations(page: StagePage | undefined) {
  const seen = new Set<string>();
  return (page?.elements ?? []).flatMap(el => {
    if (el.type !== "image" || !el.bg3dScene || isEffectivelyLocked(el, page?.groups ?? [])) return [];
    const key = el.bg3dLtBundleId ?? el.id;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ id: el.id, label: el.name?.trim() || "3D 배경 " + seen.size }];
  });
}

export function selectedCharacterStage(page: StagePage, id?: string) {
  if (!id) return;
  const layers = page.elements.filter(el => el.id === id);
  const el = layers[0];
  if (layers.length !== 1 || !el || isEffectivelyLocked(el, page.groups ?? [])) return;
  if (el.type !== "image" || !el.bg3dScene) return;
  const source = studioBg3dLayerEditSource(el, page, page.elements);
  return source?.scene ? { id: el.id, scene: source.scene, bundleId: el.bg3dLtBundleId ?? null } : undefined;
}

export function matchesCharacterStageSession(
  session: StudioShared3dSceneSession,
  resolution: StudioShared3dStageResolution,
  enteringId: string | undefined,
) {
  if (!enteringId || session.enteringElementId !== enteringId || session.omittedCharacterCount
    || !["unlinked", "ready", "live-update"].includes(resolution.phase)) return false;
  const ids = new Set([...resolution.linkedCharacterElementIds, enteringId]);
  return session.characters.length === ids.size && session.characters.every(c => ids.delete(c.elementId));
}

interface StageInput {
  readonly scope: string;
  readonly page: PageState | undefined;
  readonly currentPageId: string;
  readonly enabled: boolean;
  readonly editedId?: string;
  readonly shaperOpen: boolean;
  readonly backgroundOpen: boolean;
  readonly initialScene?: StudioBg3dSceneDocument;
  readonly targetBundleId: string | null;
  readonly operation: "insert" | "update";
  readonly insert: StudioVrmInsertHandler;
  readonly modules: CharacterEditOwner["modules"];
  readonly editSource: (id: string, src: string) => void;
  readonly open: (target: ReturnType<typeof selectedCharacterStage>) => void;
}

interface StageTransfer extends StudioCharacterStageEntry {
  readonly cast?: StudioCharacterStageCast;
  readonly floorScene?: string;
  readonly floorProp?: { readonly id: string; readonly scene: Parameters<StudioVrmInsertHandler>[0]["scene"] };
  readonly floorConsumed?: boolean;
  readonly scope: string;
  readonly target: ReturnType<typeof selectedCharacterStage>;
  readonly elementId?: string;
}

/** 전달한 요청의 원본이나 권한이 사라지면 같은 창에서 다시 배치하지 않는다. 첫 로딩 중에는 전달한 요청이 없다. */
export function useStudioFloorPropTransfer(props: Pick<StudioBackground3DProps, "entryFloorProp" | "floorPropDraftId">) {
  const { entryFloorProp, floorPropDraftId } = props;
  const delivered = useRef<typeof entryFloorProp>(undefined);
  useLayoutEffect(() => {
    const previous = delivered.current;
    delivered.current = entryFloorProp;
    // 사용자가 직접 마친 요청은 초안 키가 남는다. 무효화된 요청만 원래의 소유자 검사로 종료한다.
    if (!entryFloorProp && !floorPropDraftId) previous?.onConsumed();
  }, [entryFloorProp, floorPropDraftId]);
  return props;
}

/** 원고가 승인한 삽입 한 건만, 요청한 편집 세션에서 한 번 소비한다. */
export function useStudioCharacterStageEntry(input: StageInput) {
  const { scope, page, currentPageId, enabled, editedId, shaperOpen, backgroundOpen,
    initialScene, targetBundleId, operation, insert, open } = input;
  const authority = useContext(StudioLocalToolImportAuthorityContext);
  const layout = useContext(StudioDocumentLayoutContext);
  const bt = useBilingual("StudioCharacterStageEdit");
  const [edit, setEdit] = useState<CharacterStageEdit | null>(null);
  const [entry, setEntry] = useState<StageTransfer | null>(null);
  const [failedScope, setFailedScope] = useState<string | null>(null);
  const owner = useMemo(() => ({ scope, editedId, shaperOpen, backgroundOpen, enabled }),
    [scope, editedId, shaperOpen, backgroundOpen, enabled]);
  const background = useMemo(() => ({ scope, initialScene, targetBundleId, operation, backgroundOpen }),
    [scope, initialScene, targetBundleId, operation, backgroundOpen]);
  const liveBackground = useRef<typeof background | null>(null);
  useLayoutEffect(() => {
    liveBackground.current = background;
    return () => { liveBackground.current = null; };
  }, [background]);
  const current = useRef<(CharacterEditOwner & { owner: typeof owner }) | null>(null);
  const accepted = useRef<(StudioCharacterStageEntry & {
    ticket?: CharacterStageEdit["ticket"];
    capturedScene?: Parameters<StudioVrmInsertHandler>[0]["scene"];
  }) | null>(null);
  const opened = useRef(false);
  useLayoutEffect(() => {
    current.current = { owner, page, authority, scope, enabled, currentPageId, modules: input.modules,
      reviewBound: Boolean(layout?.workId || layout?.remixId) };
    return () => { current.current = null; };
  }, [owner, page, authority, scope, enabled, currentPageId, input.modules, layout]);
  useLayoutEffect(() => () => { accepted.current = null; }, [owner]);

  const isCurrent = () => shaperOpen && current.current?.owner === owner;
  const editOriginal: EditStageCharacter = (actor, focus) => {
    const live = current.current;
    if (!backgroundOpen || operation !== "update" || liveBackground.current !== background
      || !live || live.owner !== owner || !live.page) return "source";
    const request = beginStageCharacterEdit(live, actor, targetBundleId, initialScene);
    if (typeof request === "string") return request;
    if (!selectedCharacterStage(live.page, request.backgroundId)) return "source";
    setEntry(null);
    setEdit(focus === "hand-pose" ? { ...request, focus } : request);
    input.editSource(request.source.elementId, request.src);
    return null;
  };
  const activeEdit = edit && edit.scope === scope && edit.source.elementId === editedId ? edit : undefined;
  const returning: CharacterStageReturn | undefined = edit ? {
    ...(activeEdit?.focus ? { focus: activeEdit.focus } : {}),
    check: (scene, documentId) => {
      const live = current.current;
      const reason = isCurrent() && live && editedId === edit.source.elementId
        ? checkStageCharacterCapture(live, edit, scene, documentId) : "source";
      if (!reason) return null;
      // 원본 저장 전후에 같은 검사를 하므로 여기서는 컷에 반영할 수 없는 이유만 안내한다.
      if (reason === "unsupported") return bt(
        "다른 컷에서 같은 손에 든 소품이나 이 장면에서 지원하지 않는 의상·물리·IK 설정을 확인해 주세요.",
        "Check for props in the same hand in another panel, or unsupported clothing, physics or IK settings.");
      if (reason === "locked") return bt("원고와 레이어의 잠금 상태와 편집 권한을 확인해 주세요.",
        "Check your editing permissions and whether the page or layer is locked.");
      return bt("원래 캐릭터나 장면이 달라졌어요. 편집할 컷을 다시 열어 주세요.",
        "The original character or scene has changed. Reopen the cut you want to edit.");
    },
  } : undefined;
  const onInsert: StudioVrmInsertHandler = (result) => {
    if (!isCurrent() || (edit && accepted.current)) return false;
    accepted.current = null;
    const before = current.current?.page;
    let expectedRuntimeKey: string | undefined;
    if (edit) {
      if (returning?.check(result.scene, result.scene.characterDocumentId) || !before || !editedId
        || !selectedCharacterStage(before, edit.backgroundId)) return false;
      expectedRuntimeKey = resolveExactStudioShared3dCharacterIdentity([{
        id: editedId, type: "image", vrmScene: result.scene,
      }], editedId)?.runtimeKey;
      if (!expectedRuntimeKey) return false;
    }
    const previousIds = new Set(before?.elements.map(el => el.id));
    if (!insert(result)) return false;
    if (enabled && isCurrent() && before?.id === currentPageId) {
      // 승인된 동기 patchEl 자체가 원고 세대를 전진시킨다. 복귀는 적용 직후 받은 티켓으로만 이어 간다.
      const ticket = edit ? current.current?.authority?.capture() : undefined;
      accepted.current = { pageId: before.id, src: result.pngDataUrl, editedId, previousIds, expectedRuntimeKey, ticket,
        capturedScene: edit ? undefined : result.scene };
    }
    return true;
  };

  // 작업실의 저장과 닫기 모두 같은 배경·인물로 복귀한다. 승인 전에는 원본을 바꾸지 않는다.
  const finishEdit = () => {
    if (!edit || !isCurrent()) return;
    setEdit(null);
    const live = current.current;
    const receipt = accepted.current;
    accepted.current = null;
    if (!live?.page || !live.enabled || !live.modules || live.scope !== edit.scope || editedId !== edit.source.elementId
      || live.page.id !== edit.pageId || live.currentPageId !== edit.pageId || !live.authority || live.authority.locked) return;
    if (receipt) {
      const ticket = receipt.ticket;
      if (!ticket || ticket.authScopeKey !== edit.ticket.authScopeKey || ticket.workId !== edit.ticket.workId
        || ticket.accessGeneration !== edit.ticket.accessGeneration || !live.authority.isCurrent(ticket)) return;
    } else if (checkStageCharacterEdit(live, edit)) return;
    const target = selectedCharacterStage(live.page, edit.backgroundId);
    if (!target || target.bundleId !== edit.bundleId) {
      if (receipt) setFailedScope(scope);
      return;
    }
    const actor = receipt ?? { pageId: edit.pageId, src: edit.src, editedId, previousIds: new Set([editedId]),
      expectedRuntimeKey: edit.source.runtimeKey };
    opened.current = false;
    setEntry({ ...actor, scope, target, elementId: editedId });
    open(target);
  };
  const canPlace = !edit && enabled && shaperOpen && !backgroundOpen && Boolean(page && page.id === currentPageId);
  const onOpenBackground = canPlace ? (src: string, destination?: string, cast?: StudioCharacterStageCast, floorPropId?: string) => {
    if (!isCurrent()) return;
    const acceptedEntry = accepted.current;
    accepted.current = null;
    const latest = current.current?.page;
    if (!acceptedEntry || !src || acceptedEntry.src !== src || latest?.id !== acceptedEntry.pageId) return;
    const { capturedScene, ...receipt } = acceptedEntry;
    const target = selectedCharacterStage(latest, destination);
    if (destination !== undefined && !target) {
      setFailedScope(scope);
      return;
    }
    const floorProp = !target && !cast && capturedScene
      && floorPropId && isStudioFloorPropEntry(floorPropId) ? { id: floorPropId, scene: capturedScene } : undefined;
    if (floorProp && current.current?.authority?.locked) {
      setFailedScope(scope);
      return;
    }
    opened.current = false;
    // 창마다 가져오기 작업은 분리한다. 초안은 실제로 도착한 인물과 소품으로 따로 찾는다.
    setEntry({ ...receipt, scope, target, cast: target ? undefined : cast, floorProp,
      floorScene: floorProp ? crypto.randomUUID() : undefined, elementId: enteringCharacterId(receipt, latest.id, latest.elements) });
    open(target);
  } : undefined;

  const matchesTarget = entry && enabled && entry.scope === scope && entry.pageId === page?.id
    && entry.target?.scene === initialScene && (entry.target?.bundleId ?? null) === targetBundleId
    && operation === (entry.target ? "update" : "insert");
  const enteringElementId = useMemo(() => {
    if (!entry || !backgroundOpen || !matchesTarget || !page) return;
    if (entry.target) {
      const layers = page.elements.filter(el => el.id === entry.target?.id);
      const bg = layers[0];
      if (layers.length !== 1 || bg?.type !== "image" || !bg.bg3dScene
        || (bg.bg3dLtBundleId ?? null) !== entry.target.bundleId || isEffectivelyLocked(bg, page.groups ?? [])) return;
    }
    if (!entry.elementId) return enteringCharacterId(entry, page.id, page.elements);
    if (entry.expectedRuntimeKey
      && resolveExactStudioShared3dCharacterIdentity(page.elements, entry.elementId)?.runtimeKey !== entry.expectedRuntimeKey) return;
    const matches = page.elements.filter(el => el.id === entry.elementId);
    const actor = matches[0];
    if (matches.length === 1 && actor?.type === "image" && actor.vrmScene && actor.src === entry.src) return actor.id;
  }, [backgroundOpen, entry, matchesTarget, page]);

  useLayoutEffect(() => {
    if (edit && !shaperOpen && editedId !== edit.source.elementId) setEdit(null);
    if (failedScope && (scope !== failedScope || shaperOpen || backgroundOpen)) setFailedScope(null);
    if (!entry) return;
    // 열기 요청과 실제 패널 마운트 사이의 렌더는 닫기 이벤트가 아니다.
    if (shaperOpen || (!backgroundOpen && (opened.current || !enabled || entry.scope !== scope))) {
      setEntry(null);
    } else if (backgroundOpen) {
      opened.current = true;
      if (enteringElementId && !entry.elementId) setEntry({ ...entry, elementId: enteringElementId });
    }
  }, [backgroundOpen, edit, editedId, enabled, enteringElementId, entry, failedScope, scope, shaperOpen]);

  const destinations = useMemo(() => canPlace ? characterStageDestinations(page) : [], [canPlace, page]);
  const pending = entry?.floorProp;
  const floorPropFor = useMemo(() => {
    if (!pending || !enteringElementId) return;
    const expected = resolveExactStudioShared3dCharacterIdentity([{
      id: enteringElementId, type: "image", vrmScene: pending.scene,
    }], enteringElementId);
    if (!expected) return;
    const request = {
      id: pending.id,
      onConsumed: () => setEntry(active => active && active.floorProp === pending && !active.floorConsumed
        ? { ...active, floorConsumed: true } : active),
    };
    return (session: StudioShared3dSceneSession) => {
      const actor = session.characters[0];
      return session.enteringElementId === enteringElementId && session.characters.length === 1
        && actor?.elementId === enteringElementId && actor.runtimeKey === expected.runtimeKey
        && actor.modelRuntimeKey === expected.modelRuntimeKey && actor.sourceHash === expected.sourceHash
        && !actor.locked && !actor.compatibility.previewOmissions.length
        && !session.omittedCharacterCount && !session.enteringCast && !session.castBlocked ? request : undefined;
    };
  }, [pending, enteringElementId]);
  return {
    editOriginal, returning, finishEdit,
    // 원고가 다른 곳에서 갱신돼도 열어 둔 작업실의 편집 대상이나 저장 키는 바꾸지 않는다.
    editingScene: activeEdit?.source.scene,
    destinations, isCurrent, onInsert, onOpenBackground, enteringElementId,
    cast: enteringElementId ? entry?.cast : undefined,
    floorScene: enteringElementId ? entry?.floorScene : undefined,
    floorPropProps(session: StudioShared3dSceneSession, canEditSource: boolean) {
      if (!entry?.floorScene || !enteringElementId) return {};
      const request = canEditSource && !authority?.locked ? floorPropFor?.(session) : undefined;
      return { floorPropDraftId: request?.id ?? null, entryFloorProp: entry.floorConsumed ? undefined : request };
    },
    transferring: Boolean(entry && backgroundOpen),
    isBackgroundCurrent: () => liveBackground.current === background,
    failedDestination: failedScope === scope && !shaperOpen && !backgroundOpen,
    dismiss: () => { setEntry(null); setFailedScope(null); },
  };
}
