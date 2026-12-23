import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { expect, it } from "vitest";

import { prepareStudioMarketplaceProceduralScene } from "@/domains/creator/bg3d/studio-marketplace-procedural-scene";

const SHAPES_FILE = fileURLToPath(new URL("../domains/market/models/market-scene-shapes.json", import.meta.url));
const round = (value: number) => Math.round(value * 10_000) / 10_000;

function studioShapes() {
  return Object.fromEntries(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.map((recipe) => {
    const scene = prepareStudioMarketplaceProceduralScene(recipe.recipeId, { isCurrent: () => true });
    return [recipe.recipeId, scene.nodes.flatMap((node) => node.kind === "primitive" ? [[
      node.primitiveKind, node.color,
      ...node.transform.position.map(round), ...node.transform.rotation.map(round), ...node.transform.scale.map(round),
    ]] : [])];
  }));
}

/** 마켓에서 돌려 보는 모양은 Studio가 실제로 넣는 도형과 한 조각도 다르면 안 된다. */
it("마켓 3D 모양은 Studio에 들어가는 도형과 같다", () => {
  expect(JSON.parse(readFileSync(SHAPES_FILE, "utf8"))).toEqual(studioShapes());
});
