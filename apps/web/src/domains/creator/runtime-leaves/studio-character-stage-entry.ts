import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { studioBg3dLayerEditSource } from "../studio-cuttoon-editor/runtime/studio-bg3d-layer-resume";
import { isEffectivelyLocked } from "../layer/layers";

import type { StudioBg3dSceneDocument } from "../bg3d/studio-bg3d-scene-document";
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
  readonly open: (target: ReturnType<typeof selectedCharacterStage>) => void;
}

interface StageTransfer extends StudioCharacterStageEntry {
  readonly cast?: StudioCharacterStageCast;
  readonly scope: string;
  readonly target: ReturnType<typeof selectedCharacterStage>;
  readonly elementId?: string;
}

/** 원고가 승인한 삽입 한 건만, 요청한 편집 세션에서 한 번 소비한다. */
export function useStudioCharacterStageEntry(input: StageInput) {
  const { scope, page, currentPageId, enabled, editedId, shaperOpen, backgroundOpen,
    initialScene, targetBundleId, operation, insert, open } = input;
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
  const current = useRef<{ owner: typeof owner; page: PageState | undefined } | null>(null);
  const accepted = useRef<StudioCharacterStageEntry | null>(null);
  const opened = useRef(false);
  useLayoutEffect(() => {
    current.current = { owner, page };
    return () => { current.current = null; };
  }, [owner, page]);
  useLayoutEffect(() => () => { accepted.current = null; }, [owner]);

  const isCurrent = () => shaperOpen && current.current?.owner === owner;
  const onInsert: StudioVrmInsertHandler = (result) => {
    if (!isCurrent()) return false;
    accepted.current = null;
    const before = current.current?.page;
    const previousIds = new Set(before?.elements.map(el => el.id));
    if (!insert(result)) return false;
    if (enabled && isCurrent() && before?.id === currentPageId) {
      accepted.current = { pageId: before.id, src: result.pngDataUrl, editedId, previousIds };
    }
    return true;
  };

  const canPlace = enabled && shaperOpen && !backgroundOpen && Boolean(page && page.id === currentPageId);
  const onOpenBackground = canPlace ? (src: string, destination?: string, cast?: StudioCharacterStageCast) => {
    if (!isCurrent()) return;
    const receipt = accepted.current;
    accepted.current = null;
    const latest = current.current?.page;
    if (!receipt || !src || receipt.src !== src || latest?.id !== receipt.pageId) return;
    const target = selectedCharacterStage(latest, destination);
    if (destination !== undefined && !target) {
      setFailedScope(scope);
      return;
    }
    opened.current = false;
    setEntry({ ...receipt, scope, target, cast: target ? undefined : cast, elementId: enteringCharacterId(receipt, latest.id, latest.elements) });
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
    const matches = page.elements.filter(el => el.id === entry.elementId);
    const actor = matches[0];
    if (matches.length === 1 && actor?.type === "image" && actor.vrmScene && actor.src === entry.src) return actor.id;
  }, [backgroundOpen, entry, matchesTarget, page]);

  useLayoutEffect(() => {
    if (failedScope && (scope !== failedScope || shaperOpen || backgroundOpen)) setFailedScope(null);
    if (!entry) return;
    // 열기 요청과 실제 패널 마운트 사이의 렌더는 닫기 이벤트가 아니다.
    if (shaperOpen || (!backgroundOpen && (opened.current || !enabled || entry.scope !== scope))) {
      setEntry(null);
    } else if (backgroundOpen) {
      opened.current = true;
      if (enteringElementId && !entry.elementId) setEntry({ ...entry, elementId: enteringElementId });
    }
  }, [backgroundOpen, enabled, enteringElementId, entry, failedScope, scope, shaperOpen]);

  const destinations = useMemo(() => canPlace ? characterStageDestinations(page) : [], [canPlace, page]);
  return {
    destinations, isCurrent, onInsert, onOpenBackground, enteringElementId,
    cast: enteringElementId ? entry?.cast : undefined,
    transferring: Boolean(entry && backgroundOpen),
    isBackgroundCurrent: () => liveBackground.current === background,
    failedDestination: failedScope === scope && !shaperOpen && !backgroundOpen,
    dismiss: () => { setEntry(null); setFailedScope(null); },
  };
}
