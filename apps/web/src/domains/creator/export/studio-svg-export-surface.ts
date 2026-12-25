import { studioClipTree, type StudioClipNode } from "@toonstudio/contracts/studio-clip-run";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

import { studioCompositePathOf } from "../layer/studio-clip-base";
import { studioSvgBlend, type StudioSvgBlend } from "./studio-svg-export-elements";
import { fmt } from "./studio-svg-export-geometry";
import { nextId } from "./studio-svg-export-png";

import type { LayerGroup } from "../layer/layers";
import type { ExportCtx, SvgElMeta, SvgExportEl } from "./studio-svg-export-types";

/** 그림의 색은 버리고 모양만 쓰는 필터와 마스크. 모두 페이지를 덮는 크기다. */
export class StudioSvgStencils {
  readonly #ctx: ExportCtx;
  readonly #area: string;
  #whiteFilterId: string | undefined;

  constructor(ctx: ExportCtx, page: { readonly width: number; readonly height: number }) {
    this.#ctx = ctx;
    this.#area = `x="0" y="0" width="${fmt(page.width)}" height="${fmt(page.height)}"`;
  }

  /** 지우개가 덮은 만큼 가리는 마스크. 흰 바탕에 검게 얹으면 밝기가 `1 - 투명도`라서, 캔버스의 `destination-out`이 곱하는 값과 같다. */
  hole(coverage: string): string {
    const blackFilterId = this.#flatFilter("sef", "0 0 0 0 0");
    return this.#mask("sem", `<rect ${this.#area} fill="#ffffff"/><g filter="url(#${blackFilterId})">${coverage}</g>`);
  }

  /** 지우개가 덮은 만큼만 남기는 마스크. */
  shape(coverage: string): string {
    return this.#mask("srm", `<g${this.#whiten()}>${coverage}</g>`);
  }

  /** 합성 모드를 거는 그룹의 속성. `style`은 함께 적을 다른 스타일이다. */
  blendAttrs({ css, whitens }: StudioSvgBlend, style?: string): string {
    const styles = [style, css && `mix-blend-mode:${css}`].filter(Boolean).join(";");
    return `${styles && ` style="${styles}"`}${whitens ? this.#whiten() : ""}`;
  }

  /** 모양은 그대로 두고 색만 흰색으로 바꾼다. 필터는 파일에 하나만 적는다. */
  #whiten(): string {
    this.#whiteFilterId ??= this.#flatFilter("swf", "0 0 0 0 1");
    return ` filter="url(#${this.#whiteFilterId})"`;
  }

  /** 세 색 채널을 모두 `row`로 바꾸고 투명도는 그대로 두는 필터. */
  #flatFilter(prefix: string, row: string): string {
    const id = nextId(this.#ctx, prefix);
    this.#ctx.defs.push(
      `<filter id="${id}" filterUnits="userSpaceOnUse" ${this.#area} color-interpolation-filters="sRGB">`
        + `<feColorMatrix type="matrix" values="${row} ${row} ${row} 0 0 0 1 0"/></filter>`,
    );
    return id;
  }

  #mask(prefix: string, content: string): string {
    const id = nextId(this.#ctx, prefix);
    this.#ctx.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" ${this.#area} style="mask-type:luminance">${content}</mask>`);
    return id;
  }
}

/** 장에 얹는 SVG 조각. `markup`에는 `blend`를 이미 걸어 두었다. */
interface StudioSvgPiece {
  readonly markup: string;
  readonly blend: StudioSvgBlend;
  readonly owner: SvgExportEl;
}

/**
 * 칠하는 순서대로 SVG 조각을 모으는 한 장. 합성 폴더마다 따로 한 장이다.
 *
 * 지우개는 같은 장에 먼저 그린 것만 지운다. 지우개마다 조각을 나눠 두면, 늘어나는 문자열을 되풀이해 베끼지 않고 끝에서 한 번에 감쌀 수 있다.
 */
export class StudioSvgSurface {
  protected readonly stencils: StudioSvgStencils;
  readonly #segments: string[][] = [[]];
  readonly #eraserMaskIds: string[] = [];

  constructor(stencils: StudioSvgStencils) {
    this.stencils = stencils;
  }

  /** 지울 것이 있는지. 아무것도 그리지 않은 장에서는 지우개가 할 일이 없다. */
  get hasContent(): boolean {
    return this.#segments.length > 1 || (this.#segments[0]?.length ?? 0) > 0;
  }

  draw({ markup }: StudioSvgPiece): void {
    this.#segments.at(-1)?.push(markup);
  }

  /** 지금까지 그린 것을 `coverage`가 덮은 만큼 지운다. */
  erase(coverage: string): void {
    this.#eraserMaskIds.push(this.stencils.hole(coverage));
    this.#segments.push([]);
  }

  toMarkup(): string {
    return [
      ...this.#eraserMaskIds.toReversed().map((id) => `<g mask="url(#${id})">`),
      ...this.#segments.flatMap((segment, index) => (index === 0 ? segment : ["</g>", ...segment])),
    ].join("");
  }
}

/**
 * 종이 위에 놓는 페이지 한 장. `paper`는 종이의 조각이고, 투명한 파일이면 비어 있다.
 *
 * 화면의 종이는 따로 놓인 캔버스라 원고의 합성 모드가 닿지 않는다. 그래서 섞이는 것이 있으면 원고를 그룹에 담아 종이와 떼어 놓는다. 반전만은 종이까지
 * 뒤집어야 하므로, 첫 반전부터는 종이 위에 바로 놓는다.
 */
export class StudioSvgPage extends StudioSvgSurface {
  readonly #paper: string;
  /** 첫 반전부터 그린 것. */
  readonly #onPaper: string[] = [];
  #isMixed = false;
  #flipped: SvgExportEl | null = null;
  #mixesWithPaper = false;

  constructor(stencils: StudioSvgStencils, paper: string) {
    super(stencils);
    this.#paper = paper;
  }

  override get hasContent(): boolean {
    return this.#onPaper.length > 0 || super.hasContent;
  }

  /** 페이지에 바로 놓은 첫 반전. 맨 종이 위의 색까지 화면과 같으면 null이다. 뒤집을 종이가 없거나, 뒤에 놓은 것이 종이와도 섞이면 달라진다. */
  get inexactFlip(): SvgExportEl | null {
    return this.#paper === "" || this.#mixesWithPaper ? this.#flipped : null;
  }

  override draw(piece: StudioSvgPiece): void {
    const { css, whitens } = piece.blend;
    if (whitens) this.#flipped ??= piece.owner;
    if (this.#flipped && this.#paper !== "") {
      this.#mixesWithPaper ||= css !== null && !whitens;
      this.#onPaper.push(piece.markup);
    } else {
      this.#isMixed ||= css !== null;
      super.draw(piece);
    }
  }

  override erase(coverage: string): void {
    if (this.#onPaper.length === 0) super.erase(coverage);
    // 마스크를 건 그룹은 종이와 떨어져서, 그 안의 반전은 종이를 뒤집지 못한다. 지운 자리에 종이를 다시 칠하면 보이는 색이 같다.
    else this.#onPaper.push(`<g mask="url(#${this.stencils.shape(coverage)})">${this.#paper}</g>`);
  }

  override toMarkup(): string {
    const content = super.toMarkup();
    const drawn = this.#isMixed && this.#paper !== "" ? `<g style="isolation:isolate">${content}</g>` : content;
    return [this.#paper, drawn, ...this.#onPaper].join("");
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
export function studioSvgCompositeFolder(folder: StudioCompositeFolder, content: string, stencils: StudioSvgStencils): string {
  const attrs = stencils.blendAttrs(studioSvgBlend(folder.blendMode), "isolation:isolate");
  const opacity = folder.opacity ?? 1;
  return `<g${attrs}${opacity < 1 ? ` opacity="${fmt(opacity)}"` : ""}>${content}</g>`;
}
