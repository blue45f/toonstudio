/**
 * 브러시에서 가져온 붓끝을 그림이 문서에 놓인 대로 맞춘다.
 *
 * 획의 점은 그림의 원래 픽셀로 옮겨서 계산한다. 그림이 화면에서 뒤집히거나 돌아가 있으면 붓끝도 거꾸로 돌려 두어야 화면에서 본래
 * 모양으로 보인다. 종이와 브러시의 질감 그림은 문서에 붙어 있으므로, 그림의 픽셀마다 문서의 어디인지를 함께 적는다. 그래서 같은 자리를
 * 여러 번 지나도 같은 결이 나오고, 그 위에 그린 브러시의 결과도 맞는다.
 */
import { resolveStudioBrushGrainTileTexels, STUDIO_BRUSH_GRAIN_TILE_CELLS } from "../brush/studio-brush-grain-tile";
import { applyStudioBrushTextureV1, studioBrushTextureIsPlainMultiplyV1 } from "../brush/studio-brush-texture-combine";
import { resolveStudioPaperBrushMedium, resolveStudioPaperBrushResponse } from "../brush/studio-paper-brush-response";
import {
  acquireStudioPaperGranulationTile,
  createStudioPaperContactToothDabKernel,
  prepareStudioPaperContactToothDabKernel,
  resolveStudioDocumentPaperSurface,
  resolveStudioPaperContactMultiplierForHeight,
} from "../brush/studio-paper-granulation-runtime";
import {
  STUDIO_PAPER_SUBSTRATE_DETILE_OFFSET_V2 as SECOND_OFFSET,
  STUDIO_PAPER_SUBSTRATE_DETILE_PRIMARY_ROTATION_V2 as FIRST_TURN,
  STUDIO_PAPER_SUBSTRATE_DETILE_RATIO_V2 as SECOND_RATIO,
  STUDIO_PAPER_SUBSTRATE_DETILE_ROTATION_V2 as SECOND_TURN,
  STUDIO_PAPER_SUBSTRATE_DETILE_WEIGHT_V2 as SECOND_WEIGHT,
  STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V3 as PAPER_MODEL,
} from "../brush/studio-paper-substrate-model";
import { RETOUCH_TIP_SIDE as SIDE, type RetouchTextureLayer, type RetouchTextureRead, type RetouchTip } from "./retouch-tip";

import type { StudioBrushSnapshot } from "../brush/studio-brush-library";
import type { BrushRetouchTip } from "./retouch-tip-brush";

/** 문서에 놓인 그림. 회전은 왼쪽 위(x, y)를 중심으로 한 도(시계 방향)다. */
export interface RetouchPicturePlace {
  readonly x?: number;
  readonly y?: number;
  readonly width: number;
  readonly height?: number;
  readonly rotation?: number;
  readonly flipped?: boolean;
  readonly flippedY?: boolean;
}

/** 그림의 픽셀 (px, py)가 놓인 문서의 자리: X = px·xX + py·xY + x0, Y = px·yX + py·yY + y0. */
interface DocumentMap {
  readonly xX: number;
  readonly xY: number;
  readonly x0: number;
  readonly yX: number;
  readonly yY: number;
  readonly y0: number;
}

function documentMap(
  { x = 0, y = 0, width, height, rotation = 0, flipped = false, flippedY = false }: RetouchPicturePlace,
  naturalWidth: number, naturalHeight: number,
): DocumentMap {
  const tall = height ?? (naturalHeight * width) / naturalWidth;
  const cosine = Math.cos((rotation * Math.PI) / 180), sine = Math.sin((rotation * Math.PI) / 180);
  const stepX = ((flipped ? -1 : 1) * width) / naturalWidth, stepY = ((flippedY ? -1 : 1) * tall) / naturalHeight;
  const startX = flipped ? width : 0, startY = flippedY ? tall : 0;
  return {
    xX: cosine * stepX, xY: -sine * stepY, x0: x + cosine * startX - sine * startY,
    yX: sine * stepX, yY: cosine * stepY, y0: y + sine * startX + cosine * startY,
  };
}

/** 문서의 자리를 turn 만큼 돌리고 size 로 나눈 뒤 offset 을 더한 곳을 읽는다. */
function readAt(map: DocumentMap, turn: number, size: number, offset: number, weight: number): RetouchTextureRead {
  const cosine = Math.cos(turn) / size, sine = Math.sin(turn) / size;
  return {
    uX: cosine * map.xX - sine * map.yX, uY: cosine * map.xY - sine * map.yY, u0: cosine * map.x0 - sine * map.y0 + offset,
    vX: sine * map.xX + cosine * map.yX, vY: sine * map.xY + cosine * map.yY, v0: sine * map.x0 + cosine * map.y0 + offset,
    weight,
  };
}

function byteTable(at: (value: number) => number): Uint8Array {
  return Uint8Array.from({ length: 256 }, (_, index) => Math.round(255 * Math.min(1, Math.max(0, at(index / 255)))));
}

/**
 * 문서의 종이. 끝까지 누른 붓이 닿는 만큼 남긴다.
 *
 * 그릴 때처럼 같은 그림을 두 크기로 겹쳐 읽는다(`studio-paper-granulation-runtime`). 그 식은 두 값을 더한 뒤 퍼진 정도를 맞추지만,
 * 겹은 무게의 합이 1인 평균만 읽을 수 있어서 나머지 셈을 표에 넣는다.
 */
function paperLayer(brushId: string, map: DocumentMap): RetouchTextureLayer | null {
  const surface = resolveStudioDocumentPaperSurface(), medium = resolveStudioPaperBrushMedium(brushId);
  const response = resolveStudioPaperBrushResponse(brushId, surface.kind, { model: PAPER_MODEL, medium });
  const tile = acquireStudioPaperGranulationTile(surface, response, PAPER_MODEL), contact = createStudioPaperContactToothDabKernel();
  if (!tile || !prepareStudioPaperContactToothDabKernel(tile, response.scale, medium, 1, contact)) return null;
  const whole = 1 + SECOND_WEIGHT, spread = Math.hypot(1, SECOND_WEIGHT) * tile.field.params.amplitude;
  return {
    width: tile.size, height: tile.size, texels: Uint8Array.from(tile.field.values, (value) => Math.round(value * 255)),
    kept: byteTable((value) => resolveStudioPaperContactMultiplierForHeight(contact, 0.5 + ((value - 0.5) * whole) / spread)),
    reads: [
      readAt(map, FIRST_TURN, response.scale, 0, 1 / whole),
      readAt(map, SECOND_TURN, response.scale * SECOND_RATIO, SECOND_OFFSET, SECOND_WEIGHT / whole),
    ],
  };
}

/** 그릴 때 질감 그림을 입는 브러시인지. 재질 브러시의 엔진은 적혀 있는 질감 그림을 쓰지 않는다. */
export function wearsTexturePicture({ brushDynamics: { grain }, enginePrograms }: StudioBrushSnapshot): boolean {
  return grain.tile !== undefined && grain.amount > 0 && !enginePrograms?.material;
}

/** 브러시가 들고 있는 질감 그림. 빈틈없는 촉으로 그렸을 때 남는 만큼 남긴다(`studio-brush-grain-tile-composition`). */
function pictureLayer(brush: StudioBrushSnapshot, map: DocumentMap): RetouchTextureLayer | null {
  const { grain } = brush.brushDynamics;
  if (!grain.tile || !wearsTexturePicture(brush)) return null;
  const { width, height, texels } = resolveStudioBrushGrainTileTexels(grain.tile);
  const { amount, texture } = grain, gain = 1 + grain.contrast * 4;
  const plain = !texture || (studioBrushTextureIsPlainMultiplyV1(texture) && texture.depth === amount);
  return {
    width, height, texels,
    kept: byteTable((value) => {
      const pattern = Math.min(1, Math.max(0, (value - 0.5) * gain + 0.5));
      return plain ? 1 - amount * (1 - pattern) : applyStudioBrushTextureV1(texture, 1, pattern, 0, 0);
    }),
    // 칸의 값은 칸의 가운데에 있다.
    reads: [readAt(map, 0, (grain.scale * STUDIO_BRUSH_GRAIN_TILE_CELLS) / width, -0.5, 1)],
  };
}

export function placeRetouchTip(
  shape: BrushRetouchTip, brush: StudioBrushSnapshot, picture: RetouchPicturePlace, naturalWidth: number, naturalHeight: number,
): RetouchTip {
  const { cells, follows, angle, wander, onPaper } = shape, { flipped = false, flippedY = false, rotation = 0 } = picture;
  // 한쪽으로만 뒤집힌 그림에서는 붓끝도 도는 쪽도 거꾸로다.
  const mirrored = flipped !== flippedY, turn = (rotation * Math.PI) / 180, map = documentMap(picture, naturalWidth, naturalHeight);
  return {
    follows,
    wander,
    rest: Math.atan2((flippedY ? 1 : -1) * Math.sin(turn), (flipped ? -1 : 1) * Math.cos(turn)),
    angle: mirrored ? -angle : angle,
    cells: mirrored ? cells.map((_, at) => cells[(SIDE - 1 - Math.floor(at / SIDE)) * SIDE + (at % SIDE)]!) : cells,
    layers: [pictureLayer(brush, map), onPaper ? paperLayer(brush.brushId, map) : null].filter((layer) => layer !== null),
  };
}
