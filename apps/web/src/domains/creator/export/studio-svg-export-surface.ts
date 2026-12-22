import { studioClipTree, type StudioClipNode } from "@toonstudio/contracts/studio-clip-run";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

import { studioCompositePathOf } from "../layer/studio-clip-base";
import { studioSvgCssBlendMode } from "./studio-svg-export-elements";
import { fmt } from "./studio-svg-export-geometry";

import type { LayerGroup } from "../layer/layers";
import type { SvgElMeta } from "./studio-svg-export-types";

/**
 * 칠하는 순서대로 SVG 조각을 모으는 한 장. 페이지가 한 장이고, 합성 폴더마다 따로 한 장이다.
 *
 * 지우개는 같은 장에 먼저 그린 것만 지운다. 지우개마다 조각을 나눠 두면, 늘어나는 문자열을 되풀이해 베끼지 않고 끝에서 한 번에 감쌀 수 있다.
 */
export class StudioSvgSurface {
  readonly #segments: string[][] = [[]];
  readonly #eraserMaskIds: string[] = [];

  /** 지울 것이 있는지. 아무것도 그리지 않은 장에서는 지우개가 할 일이 없다. */
  get hasContent(): boolean {
    return this.#segments.length > 1 || (this.#segments[0]?.length ?? 0) > 0;
  }

  draw(markup: string): void {
    this.#segments.at(-1)?.push(markup);
  }

  /** 지금까지 그린 것을 마스크로 지운다. */
  erase(maskId: string): void {
    this.#eraserMaskIds.push(maskId);
    this.#segments.push([]);
  }

  toMarkup(): string {
    return [
      ...this.#eraserMaskIds.toReversed().map((id) => `<g mask="url(#${id})">`),
      ...this.#segments.flatMap((segment, index) => (index === 0 ? segment : ["</g>", ...segment])),
    ].join("");
  }
}

/** 요소를 합성 폴더에 나눠 담는다. 화면이 폴더를 세는 규칙과 같다. */
export function studioSvgElementTree(elements: readonly SvgElMeta[], groups: readonly LayerGroup[]): readonly StudioClipNode[] {
  const folders = new Map(groups.map((group) => [group.id, studioCompositePathOf(group)]));
  return studioClipTree(elements.map(({ clipBelow, groupId }) => ({
    clipped: clipBelow === true, groupId: groupId ?? null, folders: groupId === undefined ? undefined : folders.get(groupId),
  }))).roots;
}

/** 합성 폴더를 한 장으로 합쳐 얹는 그룹. `isolation`이 없으면 안쪽 요소의 합성 모드가 폴더 밖까지 닿는다. */
export function studioSvgCompositeFolder(folder: StudioCompositeFolder, content: string): string {
  const blend = studioSvgCssBlendMode(folder.blendMode ?? "source-over");
  const opacity = folder.opacity ?? 1;
  return `<g style="isolation:isolate${blend ? `;mix-blend-mode:${blend}` : ""}"${opacity < 1 ? ` opacity="${fmt(opacity)}"` : ""}>${content}</g>`;
}
