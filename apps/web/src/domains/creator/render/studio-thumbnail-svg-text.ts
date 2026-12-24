/**
 * SVG 글로 적는 썸네일. `StudioPageThumbnails`가 그리는 것과 같은 그림이고, 작품 표지를 구울 때 쓴다.
 *
 * SVG를 `<img>`로 그리면 바깥 자원을 읽지 못하므로, 그라데이션과 컷 모양, 지운 자리의 가리개까지 모두 안에 적는다.
 */
import { parseStudioWorkAssetSourceUri } from "@/shared/lib/studio-work-asset-contract";

import { THUMB_MASK_KEEP, thumbMaskStrokes, type ThumbTree } from "./studio-thumbnail-erasure";
import { THUMB_SHADOW_REGION, type ThumbGradient, type ThumbShadow } from "./studio-thumbnail-paint";

import type { ThumbNode } from "../studio-page-thumbs";
import type { ThumbClip } from "./studio-thumbnail-clip";

export function escapeXml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}

export function num(value: number): string {
  return String(Math.round(value * 1_000) / 1_000);
}

function attrs(entries: readonly (readonly [name: string, value: string | number | null | undefined])[]): string {
  let output = "";
  for (const [name, value] of entries) {
    if (value === null || value === undefined) continue;
    output += ` ${name}="${escapeXml(String(value))}"`;
  }
  return output;
}

function transformAttr(node: ThumbNode): string | null {
  return node.transform ?? null;
}

function dashAttr({ dash, dashed }: Extract<ThumbNode, { readonly dashed: boolean }>, usual: string): string | null {
  return dash?.map(num).join(" ") ?? (dashed ? usual : null);
}

function serializeThumbNode(node: ThumbNode): string {
  switch (node.kind) {
    case "rect":
      return `<rect${attrs([
        ["x", num(node.x)], ["y", num(node.y)], ["width", num(node.w)], ["height", num(node.h)],
        ["rx", node.rx ? num(node.rx) : null],
        ["fill", node.fill ?? "none"],
        ["fill-opacity", node.fillOpacity !== 1 ? num(node.fillOpacity) : null],
        ["stroke", node.stroke],
        ["stroke-width", node.stroke ? num(node.strokeWidth) : null],
        ["stroke-dasharray", dashAttr(node, "10 5")],
        ["transform", transformAttr(node)],
        ["opacity", num(node.opacity)],
      ])}/>`;
    case "ellipse":
      return `<ellipse${attrs([
        ["cx", num(node.cx)], ["cy", num(node.cy)], ["rx", num(node.rx)], ["ry", num(node.ry)],
        ["fill", node.fill ?? "none"],
        ["stroke", node.stroke],
        ["stroke-width", node.stroke ? num(node.strokeWidth) : null],
        ["transform", transformAttr(node)],
        ["opacity", num(node.opacity)],
      ])}/>`;
    case "polygon":
      return `<polygon${attrs([
        ["points", node.points],
        ["fill", node.fill ?? "none"],
        ["stroke", node.stroke],
        ["stroke-width", node.stroke ? num(node.strokeWidth) : null],
        ["stroke-linejoin", "round"],
        ["transform", transformAttr(node)],
        ["opacity", num(node.opacity)],
      ])}/>`;
    case "polyline":
      return `<polyline${attrs([
        ["points", node.points],
        ["fill", "none"],
        ["stroke", node.stroke],
        ["stroke-width", num(node.strokeWidth)],
        ["stroke-linecap", "round"],
        ["stroke-linejoin", "round"],
        ["transform", transformAttr(node)],
        ["opacity", num(node.opacity)],
      ])}/>`;
    case "path":
      return `<path${attrs([
        ["d", node.d],
        ["fill", node.fill ?? "none"],
        ["fill-rule", node.fillRule],
        ["stroke", node.stroke],
        ["stroke-width", node.stroke ? num(node.strokeWidth) : null],
        ["stroke-dasharray", dashAttr(node, "8 5")],
        ["stroke-linejoin", "round"],
        ["transform", transformAttr(node)],
        ["opacity", num(node.opacity)],
      ])}/>`;
    case "image":
      return serializeThumbImageNode(node);
    case "text": {
      const tspans = node.lines
        .map((line, index) => `<tspan x="${num(node.x)}" dy="${index === 0 ? 0 : num(node.lineStep)}">${escapeXml(line)}</tspan>`)
        .join("");
      return `<text${attrs([
        ["x", num(node.x)], ["y", num(node.y)],
        ["text-anchor", node.anchor],
        ["font-size", num(node.fontSize)],
        ["font-family", node.font],
        ["font-weight", node.bold ? 700 : 400],
        ["fill", node.fill],
        ["stroke", node.stroke],
        ["stroke-width", node.stroke ? num(node.strokeWidth) : null],
        ["style", node.stroke ? "paint-order:stroke" : null],
        ["transform", transformAttr(node)],
        ["opacity", num(node.opacity)],
      ])}>${tspans}</text>`;
    }
  }
}

type ThumbImageNode = Extract<ThumbNode, { readonly kind: "image" }>;

function serializeThumbImageNode(node: ThumbImageNode): string {
  // SVG를 <img>로 그리는 컨텍스트에서는 외부 리소스를 읽을 수 없다. data: 이미지만
  // 실제로 그리고, 작업 에셋 URI·원격 URL은 스트립 썸네일과 같은 자리표시자로 남긴다.
  const embeddable = node.src.startsWith("data:") && !parseStudioWorkAssetSourceUri(node.src);
  if (!embeddable) {
    const mountain = `M ${num(node.x + node.w * 0.2)} ${num(node.y + node.h * 0.62)}`
      + ` L ${num(node.x + node.w * 0.42)} ${num(node.y + node.h * 0.4)}`
      + ` L ${num(node.x + node.w * 0.56)} ${num(node.y + node.h * 0.54)}`
      + ` L ${num(node.x + node.w * 0.78)} ${num(node.y + node.h * 0.3)}`;
    return `<g${attrs([
      ["transform", transformAttr(node)],
      ["opacity", num(node.opacity)],
    ])}><rect${attrs([
      ["x", num(node.x)], ["y", num(node.y)], ["width", num(node.w)], ["height", num(node.h)],
      ["rx", 10],
      ["fill", "rgb(99 102 241 / 0.08)"],
      ["stroke", "rgb(99 102 241 / 0.55)"],
      ["stroke-width", 3],
      ["stroke-dasharray", "12 8"],
    ])}/><path${attrs([
      ["d", mountain],
      ["fill", "none"],
      ["stroke", "rgb(99 102 241 / 0.7)"],
      ["stroke-width", num(Math.max(3, Math.min(node.w, node.h) * 0.025))],
      ["stroke-linecap", "round"],
      ["stroke-linejoin", "round"],
    ])}/></g>`;
  }
  return `<image${attrs([
    ["href", node.src],
    ["x", num(node.x)], ["y", num(node.y)], ["width", num(node.w)], ["height", num(node.h)],
    ["preserveAspectRatio", node.cover ? "xMidYMid slice" : "none"],
    ["style", node.filterCss ? `filter:${node.filterCss}` : null],
    ["transform", transformAttr(node)],
    ["opacity", num(node.opacity)],
  ])}/>`;
}

function serializeGradient(id: string, { stops, line, circle }: ThumbGradient): string {
  const tag = line ? "linearGradient" : "radialGradient";
  const place = Object.entries(line ?? circle ?? {}).map(([name, value]) => [name, num(value)] as const);
  return `<${tag}${attrs([["id", id], ["gradientUnits", "userSpaceOnUse"], ...place])}>`
    + `${stops.map(({ offset, color }) => `<stop${attrs([["offset", num(offset)], ["stop-color", color]])}/>`).join("")}</${tag}>`;
}

/** 캔버스의 번짐은 표준편차의 두 배다. */
function serializeShadow(id: string, { color, blur, offsetX, offsetY, opacity }: ThumbShadow): string {
  return `<filter${attrs([["id", id], ...Object.entries(THUMB_SHADOW_REGION)])}><feDropShadow${attrs([
    ["dx", num(offsetX)], ["dy", num(offsetY)], ["stdDeviation", num(blur / 2)], ["flood-color", color], ["flood-opacity", num(opacity)],
  ])}/></filter>`;
}

/** 썸네일의 노드를 모두 적는다. `page`는 가리개가 덮을 페이지의 크기다. */
export function serializeThumbTree(tree: ThumbTree, clips: readonly ThumbClip[], page: { readonly width: number; readonly height: number }): string {
  const clipIds = new Map(clips.map(({ frameId }, index) => [frameId, `thumb-clip-${index}`]));
  const defs = clips.map(({ frameId, d }) => `<clipPath id="${clipIds.get(frameId)}"><path d="${d}"/></clipPath>`).join("");
  const size = attrs([["width", num(page.width)], ["height", num(page.height)]]);
  let named = 0;
  const drawNode = (node: ThumbNode): string => {
    const { clip, shadow, gradient } = node;
    if (!clip && !shadow && !gradient) return serializeThumbNode(node);
    named += 1;
    const [fillId, shadowId] = [`thumb-fill-${named}`, `thumb-shadow-${named}`];
    const effects = attrs([["clip-path", clip && `url(#${clipIds.get(clip.frameId)})`], ["filter", shadow && `url(#${shadowId})`]]);
    return `<g${effects}>${gradient ? serializeGradient(fillId, gradient) : ""}${shadow ? serializeShadow(shadowId, shadow) : ""}`
      + `${serializeThumbNode(gradient ? { ...node, fill: `url(#${fillId})` } as ThumbNode : node)}</g>`;
  };
  const drawTree = (items: ThumbTree): string => items.map((item) => {
    if (item.kind !== "sheet") return drawNode(item);
    const id = `thumb-${item.key}`;
    return `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0"${size}><rect${size} fill="${THUMB_MASK_KEEP}"/>${thumbMaskStrokes(item).map(drawNode).join("")}</mask>`
      + `<g mask="url(#${id})">${drawTree(item.children)}</g>`;
  }).join("");
  return `${defs && `<defs>${defs}</defs>`}${drawTree(tree)}`;
}
