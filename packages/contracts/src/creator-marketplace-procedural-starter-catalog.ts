import {
  buildCreatorMarketplaceProceduralRecord,
  CREATOR_MARKETPLACE_PROCEDURAL_RECIPES,
} from "./creator-marketplace-procedural-recipes";

export const CREATOR_MARKETPLACE_PROCEDURAL_STARTER_RECORDS = Object.freeze(
  CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.map(buildCreatorMarketplaceProceduralRecord),
);
