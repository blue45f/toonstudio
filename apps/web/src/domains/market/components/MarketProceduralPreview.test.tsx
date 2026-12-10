// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { buildCreatorMarketplaceProceduralRecord, CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { afterEach, describe, expect, it } from "vitest";

import { marketSceneReferenceImage, recipePreviewData } from "../models/market-preview";
import { MarketResourceCover } from "./MarketResourceCover";
import { MarketScene3dPreview } from "./MarketScene3dPreview";

const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const first = CREATOR_MARKETPLACE_PROCEDURAL_RECIPES[0]!;

describe("실제 렌더와 참고 이미지의 구분", () => {
  afterEach(cleanup);
  it.each(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES)("$key: 카드와 상세가 실제 도형의 동일한 구성도를 가리킨다", (recipe) => {
    expect(marketSceneReferenceImage(recipe.recipeId)).toBeNull();
    const record = buildCreatorMarketplaceProceduralRecord(recipe);
    const preview = recipePreviewData(record);
    expect(preview).toHaveLength(1);
    const { container } = render(<><MarketResourceCover record={record} /><MarketScene3dPreview recipe={preview![0]!} /></>);
    const expected = `/brand/market-procedural/${recipe.key.replace("/", "-")}.svg`;
    const images = [...container.querySelectorAll("img")];
    expect(images.map((image) => image.getAttribute("src"))).toEqual([expected, expected]);
    expect(container.querySelector("picture, svg, canvas")).toBeNull();
    const svg = readFileSync(resolve(publicDir, "." + expected), "utf8");
    expect(Buffer.byteLength(svg)).toBeLessThanOrEqual(32_768);
    const xml = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(xml.querySelector("parsererror, script, image, foreignObject, style, text, [href], [onload]")).toBeNull();
    expect(xml.documentElement.getAttribute("viewBox")).toBe("0 0 640 480");
    expect(xml.querySelector("title")?.textContent).toBe(`${recipe.name} · 구성 미리보기`);
    expect(xml.querySelectorAll("path").length).toBeGreaterThan(2);
    expect(screen.getByRole("img", { name: `${recipe.name} 구성 미리보기` })).toBeTruthy();
    expect(screen.getByText("구성 미리보기")).toBeTruthy();
    expect(screen.getByText(/Studio에서 이 소재의 실제 도형과 구도/)).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "조명 프리셋" })).toBeNull();
  });

  it("등록된 recipeId를 직접 전달하거나 미등록 경로를 넣어도 공식 이미지를 선택할 수 없다", () => {
    const { container } = render(<>
      <MarketScene3dPreview recipe={{ name: first.name, recipeId: first.recipeId }} />
      <MarketScene3dPreview recipe={{ name: "미등록", recipeId: "market-procedural/space/../../private" }} />
    </>);
    expect(container.querySelector("img, picture, svg, canvas")).toBeNull();
    expect(screen.getAllByText(/Studio에서 이 소재의 실제 도형과 구도/)).toHaveLength(2);
  });

  it.each(["publisher", "id", "hash", "payload", "unknown", "missing"] as const)(
    "%s: 공식 표시가 변조됐거나 recipe가 없어도 참고 사진으로 넘어가지 않는다", (change) => {
      const original = buildCreatorMarketplaceProceduralRecord(first);
      const entry = original.entries[0]!;
      if (entry.delivery.mode !== "procedural-recipe") throw new Error("정본 recipe가 필요합니다.");
      const forged = {
        ...original,
        ...(change === "publisher" && { publisher: { ...original.publisher, id: "another-publisher" } }),
        ...(change === "id" && { id: "11111111-1111-4111-8111-111111111111" }),
        ...(change === "hash" && { manifestHash: "0".repeat(64) }),
        ...(change === "missing" && { entries: [] }),
        ...((change === "payload" || change === "unknown") && { entries: [{
          ...entry, delivery: { ...entry.delivery, payload: { ...entry.delivery.payload, definition: {
            recipeId: change === "unknown" ? "fantasy-apartment" : first.recipeId,
            ...(change === "payload" && { parameters: { scale: 20 } }),
          } } },
        }] }),
      };
      const preview = recipePreviewData(forged);
      const { container } = render(<><MarketResourceCover record={forged} /><MarketScene3dPreview recipe={preview![0]!} /></>);
      expect(container.querySelector("img, picture, svg, canvas")).toBeNull();
      expect(screen.getByText("3D 장면 · Studio에서 확인")).toBeTruthy();
      expect(screen.getByText(/Studio에서 이 소재의 실제 도형과 구도/)).toBeTruthy();
    },
  );

  it("두 표면에서 이미지 오류 시 원래 Studio 안내를 보이고 다른 소재는 다시 확인한다", () => {
    const display = (recipe: typeof first) => {
      const record = buildCreatorMarketplaceProceduralRecord(recipe);
      return <><MarketResourceCover record={record} /><MarketScene3dPreview recipe={recipePreviewData(record)![0]!} /></>;
    };
    const { container, rerender } = render(display(first));
    const images = [...container.querySelectorAll("img")];
    expect(images).toHaveLength(2);
    for (const image of images) fireEvent.error(image);
    expect(container.querySelector("img, picture, svg, canvas")).toBeNull();
    expect(screen.getByText("3D 장면 · Studio에서 확인")).toBeTruthy();
    expect(screen.getByText(/Studio에서 이 소재의 실제 도형과 구도/)).toBeTruthy();
    rerender(display(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES[1]!));
    expect(container.querySelectorAll("img")).toHaveLength(2);
  });
});
