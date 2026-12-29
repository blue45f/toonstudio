// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render } from "@testing-library/react";
import { Camera, CirclePlus, House, PaintBucket, Pipette, Rotate3d, Save, Search } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";

import { SiteToolIcon } from "./SiteToolIcon";
import { ActionIcon } from "./ActionIcon";
import { IconArtwork, type ArtworkGlyph } from "./IconArtwork";

const sheets = {
  navigation: "home make studio production all-menu market explore community learn write bg3d animation workspace-team brush settings audio",
  creator: "comic panel branch motion draft import palette phone watch virtual-studio shaper pose studio-assets sheet publish growth",
  discovery: "document research chart trophy chip materials support plug podium pick gallery case review sun game fortune",
  utility: "profile bell help install info inbox archive trash history manual compass lecture screen list library rest",
  paint: "eraser select fill bubble save export share transform hand pixel blend wetMix lightDark liquify dropper image",
  selection: "selectRect selectCircle lasso lassoFill crop shapes rect oval text pin guides rotate fit references scene stageProp",
  character: "face-shape eyes irises nose mouth ears hair body top bottom shoes accessory expression hand-pose camera orbit",
  action: "preview expand collapse thumb undo redo adjustments focus flipX flipY duplicate scissors lock unlock magic ruler",
};

afterEach(cleanup);

describe("작업 아이콘", () => {
  it("각 그림이 실제 WebP 안에서 자기 칸만 가리킨다", () => {
    const glyphs = new Set<string>();
    for (const [sheet, names] of Object.entries(sheets)) {
      const path = `../../../../public/brand/ink-tide/icons/${sheet}.webp`;
      const asset = readFileSync(new URL(path, import.meta.url));
      expect(asset.toString("ascii", 8, 16)).toBe("WEBPVP8X");
      expect(asset.readUIntLE(24, 3) + 1).toBe(384);
      expect(asset.readUIntLE(27, 3) + 1).toBe(384);
      const cells = names.split(" ");
      const { container } = render(<svg>{cells.map(glyph => <IconArtwork key={glyph} glyph={glyph} />)}</svg>);
      const images = [...container.querySelectorAll("image")];
      expect(images).toHaveLength(16);
      images.forEach((image, i) => {
        const glyph = image.getAttribute("data-icon-art");
        expect(glyph).toBe(cells[i]);
        if (glyph) glyphs.add(glyph);
        expect(image.getAttribute("href")).toBe(`/brand/ink-tide/icons/${sheet}.webp`);
        expect(["x", "y", "width", "height"].map(k => Number(image.getAttribute(k))))
          .toEqual([0 - 24 * (i % 4), 0 - 24 * Math.floor(i / 4), 96, 96]);
      });
    }
    expect(glyphs.size).toBe(128);
  });

  it("불러온 그림만 선 아이콘과 교대하고 묶음이 바뀌면 준비 상태를 다시 확인한다", () => {
    const { container, rerender } = render(<ActionIcon icon={House} />);
    const home = container.querySelector("image")!;
    expect(container.querySelector("[data-icon-lines]")).toBeTruthy();
    expect(home.hasAttribute("data-ready")).toBe(false);
    fireEvent.load(home);
    expect(home.dataset.ready).toBe("true");
    rerender(<ActionIcon icon={Save} />);
    const save = container.querySelector("image")!;
    expect(save).not.toBe(home);
    expect(save.hasAttribute("data-ready")).toBe(false);
    fireEvent.load(save);
    fireEvent.error(save);
    expect(save.hasAttribute("data-ready")).toBe(false);
    expect(container.querySelector("[data-icon-lines]")).toBeTruthy();
    rerender(<ActionIcon icon={CirclePlus} />);
    expect(container.querySelector("image")).toBeNull();
    expect(container.querySelector("svg[aria-hidden=true]")).toBeTruthy();
  });

  it("컷츠에는 재생 화면, 원고 위 소재 시험에는 미리보기 그림과 대체 윤곽을 표시한다", () => {
    for (const [href, glyph] of [["/cuts", "screen"], ["/market/fit", "preview"]] as const) {
      const { container } = render(<SiteToolIcon href={href} id={href} fallbackIcon={CirclePlus} />);
      expect(container.querySelector("image")?.dataset.iconArt).toBe(glyph);
      expect(container.querySelector("path")).not.toBeNull();
    }
  });

  it("메뉴와 조작부에서 익숙한 기호를 유지한다", () => {
    const items = [[Search, "explore"], [Camera, "camera"], [Rotate3d, "orbit"], [PaintBucket, "fill"], [Pipette, "dropper"]] as const satisfies readonly (readonly [typeof Camera, ArtworkGlyph])[];
    for (const [icon, glyph] of items) {
      const { container } = render(<ActionIcon icon={icon} />);
      expect(container.querySelector("image")?.dataset.iconArt).toBe(glyph);
    }
  });
});
