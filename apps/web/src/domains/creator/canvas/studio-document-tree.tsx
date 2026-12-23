/**
 * 페이지의 렌더 트리를 Konva 노드로 그린다.
 *
 * 트리는 무엇을 어떤 순서로 합칠지만 정한다(`buildStudioLiveAdjustmentRenderTree`). 요소 하나를 그리는 일은 문서 레이어가 맡고, 여기서는 합성 폴더, 클리핑
 * 묶음, 보정 레이어, 캔버스에 없는 합성 모드를 어떤 그룹으로 감쌀지 정한다.
 */
import { Fragment, type ReactNode } from "react";

import { foldStudioClipRuns, type StudioClipRun, type StudioClipRunNode } from "../layer/studio-clip-runs";
import { studioLiveAdjustmentRenderRevision, studioRenderTreeComposite, type StudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import { ClipMaskGroup } from "../workspace/ClipMaskGroup";
import { isStudioBlendPlaneMode } from "./studio-blend-planes";
import { StudioAdjustmentElLazyBoundary } from "./StudioAdjustmentElLazyBoundary";
import { StudioBlendPlaneGroup } from "./StudioBlendPlaneGroup";
import { StudioClipRunGroup } from "./StudioClipRunGroup";
import { StudioCompositeFolderGroup } from "./StudioCompositeFolderGroup";
import { StudioLiveAdjustmentGroup } from "./StudioLiveAdjustmentGroup";
import { StudioPaintBoundsGroup } from "./StudioPaintBoundsGroup";

import type { El } from "../studio-element-model";

export interface StudioDocumentTreeHost {
  /** 요소 하나를 자기 마스크까지 그린다. `compositeOverride`는 요소의 합성 모드 대신 쓴다. `asMask`면 고르거나 끌 수 없는 사본이다. */
  readonly renderElement: (element: El, index: number, options: { readonly asMask: boolean; readonly compositeOverride?: string | undefined }) => ReactNode;
  /** 이 레이어에 그리는 요소인지. 숨겼거나 다른 캔버스가 그리는 요소는 아니다. */
  readonly isDrawn: (element: El) => boolean;
  /** 요소의 그림이 달라지면 바뀌는 글. 잘라 둔 그림을 다시 만들 때를 정한다. */
  readonly elementRevision: (element: El) => string;
  /** 요소 말고 그림을 바꾸는 것(재생 위치, 끄는 중의 미리보기, 마스터 페이지). */
  readonly contextRevision: string;
  /** 맨 아래에 깔리는 마스터 페이지. */
  readonly underlay: ReactNode;
  /** 노드 편집으로 옮기는 중인 획의 점. */
  readonly pointsDraft: { readonly elId: string; readonly points: number[] } | null;
  readonly page: { readonly width: number; readonly height: number };
  readonly pixelRatio: number;
  /** 지우는 중인 획과, 그 획이 지울 폴더. 폴더를 정하지 않으면 그린 것을 모두 지우도록 맨 위에 놓는다. */
  readonly eraseDraft?: { readonly node: ReactNode; readonly folderId: string | undefined } | undefined;
}

/**
 * 지우는 중인 획을 넣을 폴더. 같은 폴더가 여러 토막이면 가장 위에 놓인 것이다. 화면에 없는 폴더면 null이다.
 *
 * 보정이 걸리거나 따로 잘리는 폴더는 그려 둔 그림을 다시 쓰므로, 그 안에 넣은 획은 확정할 때까지 보이지 않는다. 그런 폴더뿐이면
 * `"cached"`를 돌려준다.
 */
function findEraseFolder(
  tree: readonly StudioLiveAdjustmentRenderTree[], folderId: string, isDrawn: StudioDocumentTreeHost["isDrawn"],
): StudioLiveAdjustmentRenderTree | "cached" | null {
  let found: StudioLiveAdjustmentRenderTree | "cached" | null = null;
  for (const node of foldStudioClipRuns(tree, isDrawn)) {
    const isCached = node.kind === "adjustment" || node.kind === "adjustment-el" || (node.kind === "folder" && node.clipBase !== undefined);
    for (const part of node.kind === "clip-run" ? [node.base, ...node.clipped] : [node]) {
      if (!("children" in part)) continue;
      const inside = part.kind === "folder" && part.folder.id === folderId ? part : findEraseFolder(part.children, folderId, isDrawn);
      if (inside) found = isCached ? "cached" : inside;
    }
  }
  return found;
}

/** 노드를 그리는 자리. */
interface Place {
  /** 노드의 합성 모드를 떼고 그린다. 떼어 낸 모드는 감싼 그룹이 완성한 한 장에 한 번 건다. */
  readonly neutral: boolean;
  /** 다른 것을 자르는 모양으로 그리는 사본이면, 사본마다 다른 이름의 앞머리. */
  readonly maskPrefix: string;
  /** 품은 것의 크기로 장을 잡는 그룹 안인지. */
  readonly sized: boolean;
}

const NORMAL = "source-over";

export function renderStudioDocumentTree(tree: readonly StudioLiveAdjustmentRenderTree[], host: StudioDocumentTreeHost): ReactNode[] {
  const { eraseDraft } = host;
  const eraseFolder = eraseDraft?.folderId === undefined ? "cached" : findEraseFolder(tree, eraseDraft.folderId, host.isDrawn);

  /** 자를 기준은 보지 않고 노드 자신만 그린다. */
  const renderBare = (node: StudioClipRunNode, { neutral, maskPrefix, sized }: Place, composite = neutral ? NORMAL : undefined): ReactNode => {
    if (node.kind === "folder") {
      return (
        <StudioCompositeFolderGroup key={node.id} composite={composite ?? studioRenderTreeComposite(node)} opacity={node.folder.opacity}>
          {renderNodes(node.children, { neutral: false, maskPrefix, sized: true })}
          {node === eraseFolder && !maskPrefix ? eraseDraft?.node : null}
        </StudioCompositeFolderGroup>
      );
    }
    const { element, index } = node;
    const drawn = host.renderElement(element, index, { asMask: Boolean(maskPrefix), compositeOverride: composite });
    if (!sized || element.type !== "draw") return drawn;
    const draft = host.pointsDraft?.elId === element.id ? host.pointsDraft.points : undefined;
    return <StudioPaintBoundsGroup key={element.id} element={element} draftPoints={draft}>{drawn}</StudioPaintBoundsGroup>;
  };

  /** 자르는 모양으로 쓸 기준의 사본과, 그 그림이 달라지면 바뀌는 글. */
  const maskOf = (base: StudioLiveAdjustmentRenderTree, ownerId: string): { readonly revision: string; readonly node: ReactNode } => {
    if (base.kind !== "content") {
      return {
        revision: `${studioLiveAdjustmentRenderRevision(base)}:${host.contextRevision}`,
        node: renderNode(base, { neutral: true, maskPrefix: `${ownerId}:clip-mask:`, sized: true }),
      };
    }
    const place = { neutral: true, maskPrefix: `${ownerId}:clip-mask:`, sized: true };
    return { revision: host.elementRevision(base.element), node: renderBare(base, place) };
  };

  const renderNode = (node: StudioLiveAdjustmentRenderTree, place: Place): ReactNode => {
    const { neutral, maskPrefix, sized } = place;
    if (node.kind === "underlay") return <Fragment key={node.id}>{host.underlay}</Fragment>;
    if (node.kind === "content" || node.kind === "folder") {
      if (!node.clipBase) return renderBare(node, place);
      // 알파 정밀 클리핑: 기준 사본(마스크)과 자를 그림(source-in)을 캐시 그룹에 담아 기준의 알파로만 자른다.
      const mask = maskOf(node.clipBase, node.id);
      const revision = node.kind === "content" ? host.elementRevision(node.element) : `${studioLiveAdjustmentRenderRevision(node)}:${host.contextRevision}`;
      // 합성 모드는 바깥 그룹에 건다. 안쪽은 source-in이 차지하므로, 자른 결과를 페이지에 겹칠 때 한 번 쓴다.
      return (
        <ClipMaskGroup key={node.id} cacheKey={`${revision}:${mask.revision}`}
          composite={(neutral ? NORMAL : studioRenderTreeComposite(node)) as GlobalCompositeOperation}>
          {mask.node}
          {renderBare(node, { ...place, sized: true }, "source-in")}
        </ClipMaskGroup>
      );
    }
    const children = renderNodes(node.children, { neutral: node.kind !== "group" && node.isolatedSource, maskPrefix, sized });
    if (node.kind === "group") return <Fragment key={node.id}>{children}</Fragment>;
    const shared = {
      composite: neutral ? NORMAL : node.composite,
      pixelRatio: host.pixelRatio,
      width: host.page.width,
      height: host.page.height,
      cacheKey: `${studioLiveAdjustmentRenderRevision(node)}:${host.contextRevision}`,
    };
    if (node.kind === "adjustment-el") {
      return <StudioAdjustmentElLazyBoundary key={node.id} element={node.element} {...shared}>{children}</StudioAdjustmentElLazyBoundary>;
    }
    return (
      <StudioLiveAdjustmentGroup key={node.id} element={node.element} {...(maskPrefix ? { instanceId: `${maskPrefix}${node.id}` } : {})}
        asMask={Boolean(maskPrefix)} sourceIds={node.children.map(({ id }) => id)} {...shared}>
        {children}
      </StudioLiveAdjustmentGroup>
    );
  };

  /** 캔버스에 없는 합성 모드로 얹는 것은 보통으로 그려서 바탕과 직접 섞는 그룹에 담는다. 나머지는 `draw`가 자기 모드로 얹는다. */
  const layBlended = (id: string, composite: string, place: Place, draw: (place: Place) => ReactNode): ReactNode => {
    if (place.neutral || !isStudioBlendPlaneMode(composite)) return draw(place);
    return <StudioBlendPlaneGroup key={id} mode={composite}>{draw({ ...place, neutral: true, sized: true })}</StudioBlendPlaneGroup>;
  };

  /** 기준에 잇달아 클리핑된 것을 한 장으로 합쳐 기준의 합성 모드로 얹는다. */
  const renderRun = (run: StudioClipRun, place: Place): ReactNode => {
    const inside = { ...place, sized: true };
    return (
      <StudioClipRunGroup key={run.id} composite={place.neutral ? NORMAL : studioRenderTreeComposite(run.base)}
        base={renderNode(run.base, { ...inside, neutral: true })}
        isBlended={run.clipped.some((member) => studioRenderTreeComposite(member) !== NORMAL)}>
        {run.clipped.map((member) =>
          layBlended(member.id, studioRenderTreeComposite(member), { ...inside, neutral: false }, (at) => renderBare(member, at)))}
      </StudioClipRunGroup>
    );
  };

  /** 클리핑 묶음으로 접고, 묶이지 않는 것만 하나씩 그린다. */
  const renderNodes = (nodes: readonly StudioLiveAdjustmentRenderTree[], place: Place): ReactNode[] =>
    foldStudioClipRuns(nodes, host.isDrawn).map((node) => (node.kind === "clip-run"
      ? layBlended(node.id, studioRenderTreeComposite(node.base), place, (at) => renderRun(node, at))
      : layBlended(node.id, studioRenderTreeComposite(node), place, (at) => renderNode(node, at))));

  const drawn = renderNodes(tree, { neutral: false, maskPrefix: "", sized: false });
  // 폴더가 화면에 없으면 고른 레이어에 그림이 없는 것이라, 지워 보일 것도 없다.
  return eraseDraft && eraseFolder === "cached" ? [...drawn, <Fragment key="erase-draft">{eraseDraft.node}</Fragment>] : drawn;
}
