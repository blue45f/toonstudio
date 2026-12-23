/**
 * 내 그림으로 질감 만들기 — 파일을 골라 사방이 이어지는 타일로 바꾸고, 이어 붙인 모습과 쓸 넓이를 보인다.
 *
 * 타일은 그레인 값이라 획·브러시와 함께 저장된다. 풀어 둔 원본은 넓이를 바꿔 보는 동안만 이 화면이 들고 있고, 편집기를
 * 다시 열면 넓이는 묻지 않는다.
 */

import { ImagePlus, LoaderCircle } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import {
  makeStudioBrushGrainImageTile,
  readStudioBrushGrainImage,
  studioBrushGrainImageErrorCode,
  type StudioBrushGrainImage,
  type StudioBrushGrainImageErrorCode,
} from "./studio-brush-grain-image-tile";
import { studioBrushGrainTextureView } from "./studio-brush-grain-texture-edit";
import { STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO as KO } from "./studio-brush-grain-texture-i18n";
import {
  resolveStudioBrushGrainTileTexels,
  type StudioBrushGrainPictureTile,
  type StudioBrushGrainTile,
} from "./studio-brush-grain-tile";
import { CompactRange } from "./StudioBrushCompactRange";

import type { NormalizedStudioBrushGrainSettings } from "./studio-brush-material-dynamics";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

const ERROR_KEYS = {
  empty: "studio.brushGrainTexture.ownImageErrorEmpty",
  type: "studio.brushGrainTexture.ownImageErrorType",
  bytes: "studio.brushGrainTexture.ownImageErrorBytes",
  small: "studio.brushGrainTexture.ownImageErrorSmall",
  pixels: "studio.brushGrainTexture.ownImageErrorPixels",
  decode: "studio.brushGrainTexture.ownImageErrorDecode",
  blank: "studio.brushGrainTexture.ownImageErrorBlank",
} as const satisfies Record<StudioBrushGrainImageErrorCode, keyof typeof KO>;

/** 이보다 작은 그림은 무늬 한 장으로 보고 통째로 쓴다. */
const COVERAGE_IMAGE_SIZE = 64;
const PREVIEW_COPIES = { across: 3, down: 2 } as const;

/** 타일을 이어 그린다. 이음매가 남았는지 획을 긋기 전에 눈으로 볼 수 있다. */
function TilePreview({ tile, label }: { tile: StudioBrushGrainPictureTile; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const width = tile.width * PREVIEW_COPIES.across, height = tile.height * PREVIEW_COPIES.down;
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const { texels } = resolveStudioBrushGrainTileTexels(tile);
    const image = context.createImageData(width, height);
    for (let cell = 0; cell < width * height; cell += 1) {
      const texel = texels[(Math.floor(cell / width) % tile.height) * tile.width + (cell % width) % tile.width]!;
      image.data.fill(texel, cell * 4, cell * 4 + 3);
      image.data[cell * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }, [tile, width, height]);
  return (
    <canvas ref={canvasRef} width={width} height={height} role="img" aria-label={label} className="block h-24 w-full rounded-lg border border-line object-cover" />
  );
}

export function StudioBrushGrainImageControl({ grain, onTile }: {
  grain: NormalizedStudioBrushGrainSettings;
  /** 만든 타일을 브러시에 적고, 실제로 적힌 타일을 돌려준다. */
  onTile: (tile: StudioBrushGrainTile) => StudioBrushGrainTile | undefined;
}) {
  const t = useT();
  const label = (key: keyof typeof KO) => t(key, KO[key]);
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState<{ image: StudioBrushGrainImage; coverage: number; tileData: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<StudioBrushGrainImageErrorCode | null>(null);
  const tile = grain.tile?.kind === "picture" ? grain.tile : null;
  const view = studioBrushGrainTextureView(grain);

  // 읽는 데 잠깐 걸린다. 그사이 고친 값 위에 타일만 얹고, 그사이 다른 질감을 골랐거나 편집기를 닫았으면 버린다.
  const source = JSON.stringify([grain.tile, grain.source]);
  const latest = useRef({ onTile, source });
  useLayoutEffect(() => {
    latest.current = { onTile, source };
  });
  const request = useRef(0);
  useEffect(() => () => {
    request.current += 1;
  }, []);

  function apply(image: StudioBrushGrainImage, coverage: number) {
    const written = latest.current.onTile(makeStudioBrushGrainImageTile(image, coverage));
    setPicture({ image, coverage, tileData: written?.kind === "picture" ? written.data : "" });
    setError(null);
  }

  async function read(file: File) {
    const id = request.current + 1, startedOn = source;
    const stale = () => request.current !== id || latest.current.source !== startedOn;
    request.current = id;
    setReading(true);
    setError(null);
    try {
      const image = await readStudioBrushGrainImage(file);
      if (!stale()) apply(image, 1);
    } catch (reason) {
      if (!stale()) setError(studioBrushGrainImageErrorCode(reason));
    }
    if (request.current === id) setReading(false);
  }

  function changeCoverage(image: StudioBrushGrainImage, coverage: number) {
    try {
      apply(image, coverage);
    } catch (reason) {
      setPicture((current) => current && { ...current, coverage });
      setError(studioBrushGrainImageErrorCode(reason));
    }
  }

  return (
    <div className="space-y-1.5">
      {tile ? (
        <>
          <TilePreview tile={tile} label={label("studio.brushGrainTexture.ownImagePreview")} />
          <p className="text-xs text-fg-3">
            {label((view.heightMode || view.mode === "subtract") === view.invert
              ? "studio.brushGrainTexture.ownImageLightInk"
              : "studio.brushGrainTexture.ownImageDarkInk")}
          </p>
        </>
      ) : null}
      {tile && picture && picture.tileData === tile.data && picture.image.size >= COVERAGE_IMAGE_SIZE ? (
        <CompactRange
          label={label("studio.brushGrainTexture.ownImageCoverage")}
          value={picture.coverage}
          min={0.25}
          max={1}
          step={0.05}
          display={`${Math.round(picture.coverage * 100)}%`}
          onChange={(coverage) => changeCoverage(picture.image, coverage)}
        />
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg border border-bad/35 bg-bad/10 px-2.5 py-2 text-xs leading-relaxed text-bad">{label(ERROR_KEYS[error])}</p>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label={label("studio.brushGrainTexture.ownImageFile")}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void read(file);
        }}
        className="hidden"
      />
      <button
        type="button"
        aria-busy={reading}
        aria-describedby={hintId}
        onClick={() => inputRef.current?.click()}
        className={cn(
          "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:bg-card",
          STUDIO_FOCUS_RING,
        )}
      >
        {reading
          ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden />
          : <ImagePlus size={16} className="text-accent" aria-hidden />}
        {label(reading ? "studio.brushGrainTexture.ownImageMaking" : "studio.brushGrainTexture.ownImageMake")}
      </button>
      <p id={hintId} className="text-xs leading-relaxed text-fg-3">{label("studio.brushGrainTexture.ownImageHint")}</p>
    </div>
  );
}
