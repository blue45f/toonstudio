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
import { StudioClipShapeCopy, StudioClipShapeGroup } from "./StudioClipShapeGroup";
import { StudioCompositeFolderGroup } from "./StudioCompositeFolderGroup";
import { StudioLayerColorGroup } from "./StudioLayerColorGroup";
import { StudioLiveAdjustmentGroup } from "./StudioLiveAdjustmentGroup";
import { StudioPaintBoundsGroup } from "./StudioPaintBoundsGroup";

import type { El } from "../studio-element-model";

export interface StudioDocumentTreeHost {
  /** 요소 하나를 자기 마스크까지 그린다. `compositeOverride`는 요소의 합성 모드 대신 쓴다. `asMask`면 고르거나 끌 수 없는 사본이다. */
  readonly renderElement: (element: El, index: number, options: { readonly asMask: boolean; readonly compositeOverride?: string | undefined }) => ReactNode;
  /** 화면에서만 한 색으로 보일 요소와 그 색. */
  readonly layerColor?: { readonly color: string; readonly has: (element: El) => boolean } | null;
  /** 이 레이어에 그리는 요소인지. 숨겼거나 다른 캔버스가 그리는 요소는 아니다. */
  readonly isDrawn: (element: El) => boolean;
  /** 요소 말고 그림을 바꾸는 것(재생 위치, 끄는 중의 미리보기, 마스터 페이지). 보정해 둔 그림을 다시 만들 때를 정한다. */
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
 * 보정이 걸린 폴더는 그려 둔 그림을 다시 쓰므로, 그 안에 넣은 획은 확정할 때까지 보이지 않는다. 그런 폴더뿐이면
 * `"cached"`를 돌려준다.
 */
function findEraseFolder(
  tree: readonly StudioLiveAdjustmentRenderTree[], folderId: string, isDrawn: StudioDocumentTreeHost["isDrawn"],
): StudioLiveAdjustmentRenderTree | "cached" | null {
  let found: StudioLiveAdjustmentRenderTree | "cached" | null = null;
  for (const node of foldStudioClipRuns(tree, isDrawn)) {
    const isCached = node.kind === "adjustment" || node.kind === "adjustment-el";
    const parts = node.kind === "clip-run" ? [node.base, ...node.clipped] : [node];
    for (const part of parts) {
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
  /** 이미 색을 입히는 그룹 안인지. */
  readonly inColor?: boolean;
}

const NORMAL = "source-over";

type FoldedNode = StudioLiveAdjustmentRenderTree | StudioClipRun;

/** 잇달아 놓인 노드의 한 토막. */
interface FoldedPart {
  /** `nodes`에 든 것을 하나씩 자를 기준. 하나씩 자르지 않는 노드면 null이다. */
  readonly clipBase: StudioLiveAdjustmentRenderTree | null;
  /** 기준이 같은 것들과, 그 사이에 낀 자르지 않는 것. */
  readonly nodes: FoldedNode[];
  /** 마지막으로 자를 것 뒤에 놓인 자르지 않는 것. */
  readonly after: FoldedNode[];
}

/** 같은 기준으로 하나씩 자를 것들을 한 토막으로 모은다. `baseOf`는 노드를 하나씩 자를 기준이고, 없으면 null이다. */
function gatherByClipBase(nodes: readonly FoldedNode[], baseOf: (node: FoldedNode) => FoldedPart["clipBase"]): readonly FoldedPart[] {
  const parts: FoldedPart[] = [];
  for (const node of nodes) {
    const clipBase = baseOf(node);
    const last = parts.at(-1);
    if (clipBase && last?.clipBase === clipBase) last.nodes.push(...last.after.splice(0), node);
    else if (!clipBase && last) (last.clipBase ? last.after : last.nodes).push(node);
    else parts.push({ clipBase, nodes: [node], after: [] });
  }
  return parts;
}

export function renderStudioDocumentTree(tree: readonly StudioLiveAdjustmentRenderTree[], host: StudioDocumentTreeHost): ReactNode[] {
  const { eraseDraft, layerColor } = host;
  const eraseFolder = eraseDraft?.folderId === undefined ? "cached" : findEraseFolder(tree, eraseDraft.folderId, host.isDrawn);

  /** 자를 기준은 보지 않고 노드 자신만 그린다. */
  const renderBare = (node: StudioClipRunNode, { neutral, maskPrefix, sized, inColor }: Place): ReactNode => {
    const composite = neutral ? NORMAL : undefined;
    if (node.kind === "folder") {
      return (
        <StudioCompositeFolderGroup key={node.id} composite={composite ?? studioRenderTreeComposite(node)} opacity={node.folder.opacity}>
          {renderNodes(node.children, { neutral: false, maskPrefix, sized: true })}
          {node === eraseFolder && !maskPrefix ? eraseDraft?.node : null}
        </StudioCompositeFolderGroup>
      );
    }
    const { element, index } = node;
    // 다른 것을 자르는 모양으로 쓰는 사본은 투명도만 쓰이므로 색을 입히지 않는다.
    const color = maskPrefix || inColor || !layerColor?.has(element) ? null : layerColor.color;
    const drawn = host.renderElement(element, index, { asMask: Boolean(maskPrefix), compositeOverride: color ? NORMAL : composite });
    const draft = host.pointsDraft?.elId === element.id ? host.pointsDraft.points : undefined;
    const bounded = (sized || color) && element.type === "draw"
      ? <StudioPaintBoundsGroup key={element.id} element={element} draftPoints={draft}>{drawn}</StudioPaintBoundsGroup>
      : drawn;
    if (!color) return bounded;
    return <StudioLayerColorGroup key={element.id} color={color} composite={composite ?? studioRenderTreeComposite(node)}>{bounded}</StudioLayerColorGroup>;
  };

  /** 자르는 모양으로 쓸 기준의 사본. */
  const maskOf = (base: StudioLiveAdjustmentRenderTree, ownerId: string): ReactNode => {
    const place = { neutral: true, maskPrefix: `${ownerId}:clip-mask:`, sized: true };
    return base.kind === "content" ? renderBare(base, place) : renderNode(base, place);
  };

  /** `shape`는 자를 기준의 모양이다. 없으면 이 노드만 쓰는 사본을 둔다. */
  const renderNode = (node: StudioLiveAdjustmentRenderTree, place: Place, shape?: ReactNode): ReactNode => {
    const { neutral, maskPrefix, sized } = place;
    if (node.kind === "underlay") return <Fragment key={node.id}>{host.underlay}</Fragment>;
    if (node.kind === "content" || node.kind === "folder") {
      if (!node.clipBase) return renderBare(node, place);
      // 알파 정밀 클리핑: 기준의 사본을 마스크로 써서 그 알파로만 자른다.
      return (
        <ClipMaskGroup key={node.id} mask={shape ?? <StudioClipShapeCopy>{maskOf(node.clipBase, node.id)}</StudioClipShapeCopy>}
          composite={(neutral ? NORMAL : studioRenderTreeComposite(node)) as GlobalCompositeOperation}>
          {renderBare(node, { ...place, neutral: true, sized: true })}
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

  /** 바탕과 직접 섞어야 하는, 캔버스에 없는 합성 모드. 아니면 null이다. */
  const planeModeOf = (composite: string, { neutral }: Place) => (!neutral && isStudioBlendPlaneMode(composite) ? composite : null);

  /** 캔버스에 없는 합성 모드로 얹는 것은 보통으로 그려서 바탕과 직접 섞는 그룹에 담는다. 나머지는 `draw`가 자기 모드로 얹는다. */
  const layBlended = (id: string, composite: string, place: Place, draw: (place: Place) => ReactNode): ReactNode => {
    const mode = planeModeOf(composite, place);
    if (mode === null) return draw(place);
    return <StudioBlendPlaneGroup key={id} mode={mode}>{draw({ ...place, neutral: true, sized: true })}</StudioBlendPlaneGroup>;
  };

  /** 기준에 잇달아 클리핑된 것을 한 장으로 합쳐 기준의 합성 모드로 얹는다. */
  const renderRun = (run: StudioClipRun, place: Place): ReactNode => {
    const inside = { ...place, sized: true };
    return (
      <StudioClipRunGroup key={run.id} composite={place.neutral ? NORMAL : studioRenderTreeComposite(run.base, true)}
        base={renderNode(run.base, { ...inside, neutral: true })}
        isBlended={run.clipped.some((member) => studioRenderTreeComposite(member) !== NORMAL)}>
        {run.clipped.map((member) =>
          layBlended(member.id, studioRenderTreeComposite(member), { ...inside, neutral: false }, (at) => renderBare(member, at)))}
      </StudioClipRunGroup>
    );
  };

  /** 보통으로 얹는 요소라 이웃과 함께 색을 입혀도 결과가 같은지. */
  const joinsColor = (node: FoldedNode, { neutral, maskPrefix }: Place): boolean =>
    !maskPrefix && node.kind === "content" && !node.clipBase && layerColor?.has(node.element) === true && (neutral || studioRenderTreeComposite(node) === NORMAL);

  /** 클리핑 묶음으로 접고, 묶이지 않는 것만 하나씩 그린다. 하나씩 자를 것은 기준의 모양을 함께 쓴다. */
  const renderNodes = (nodes: readonly StudioLiveAdjustmentRenderTree[], place: Place): ReactNode[] => {
    // 바탕과 직접 섞는 그룹은 다른 장에 그리므로, 거기에 담는 것은 자기 사본으로 자른다.
    const baseOf = (node: FoldedNode) => (
      (node.kind === "content" || node.kind === "folder") && planeModeOf(studioRenderTreeComposite(node), place) === null ? node.clipBase ?? null : null
    );
    const lay = (node: FoldedNode, shape?: ReactNode, at = place): ReactNode => {
      if (node.kind === "clip-run") return layBlended(node.id, studioRenderTreeComposite(node.base, true), at, (inside) => renderRun(node, inside));
      return layBlended(node.id, studioRenderTreeComposite(node), at, (inside) => renderNode(node, inside, baseOf(node) ? shape : undefined));
    };
    /**
     * 잇달아 놓인 것을 얹는다. 밑그림은 획이 많으므로, 색을 입힐 것이 이어지면 한 장에 모아 한 번만 입힌다. 모은 장의 이름도 첫 요소에서 따지 않고, 하나뿐일
     * 때도 모은 장에 둔다.
     */
    const layAll = (part: readonly FoldedNode[], name: string, shape?: ReactNode): ReactNode[] => {
      const laid: ReactNode[] = [];
      let colored = 0;
      for (let start = 0; start < part.length;) {
        let end = start;
        while (end < part.length && joinsColor(part[end]!, place)) end += 1;
        if (end > start) {
          laid.push(
            <StudioLayerColorGroup key={`${name}layer-color:${colored}`} color={layerColor!.color} composite={NORMAL}>
              {part.slice(start, end).map((node) => lay(node, undefined, { ...place, sized: true, inColor: true }))}
            </StudioLayerColorGroup>,
          );
          colored += 1;
          start = end;
        } else {
          laid.push(lay(part[start]!, shape));
          start += 1;
        }
      }
      return laid;
    };
    /**
     * 기준마다 토막의 수. 토막의 이름을 첫 요소에서 따면, 그 요소를 숨길 때 나머지까지 새로 만들어진다. 하나뿐일 때도 토막으로 두어야, 둘째가 생기거나
     * 사라질 때 첫째의 그림이 깜빡이지 않는다.
     */
    const counts = new Map<string, number>();
    return gatherByClipBase(foldStudioClipRuns(nodes, host.isDrawn), baseOf).flatMap(({ clipBase, nodes: part, after }) => {
      if (!clipBase) return layAll(part, "");
      const count = counts.get(clipBase.id) ?? 0;
      counts.set(clipBase.id, count + 1);
      const key = `${clipBase.id}:clip-shape:${count}`;
      return [
        <StudioClipShapeGroup key={key} shape={maskOf(clipBase, key)}>{(shape) => layAll(part, "", shape)}</StudioClipShapeGroup>,
        ...layAll(after, `${key}:`),
      ];
    });
  };

  const drawn = renderNodes(tree, { neutral: false, maskPrefix: "", sized: false });
  // 폴더가 화면에 없으면 고른 레이어에 그림이 없는 것이라, 지워 보일 것도 없다.
  return eraseDraft && eraseFolder === "cached" ? [...drawn, <Fragment key="erase-draft">{eraseDraft.node}</Fragment>] : drawn;
}
