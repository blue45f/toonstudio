import { MARKET_KIND_TILES, marketKindTileHref } from "../models/market-kind-tiles";
import type { MarketRightsFilterId } from "../pages/market-home-csv";

import { MarketKindArt } from "./MarketKindArt";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 첫 화면의 주인공: 종류 그림 일곱 장. 누르면 그 종류의 목록으로 간다. */
export function MarketKindTiles({ rights }: { readonly rights: MarketRightsFilterId }) {
  const t = useBilingual("MarketKindTiles");
  return (
    <nav aria-label={t("소재 종류", "Material kinds")} className="market-kind-tiles">
      <PictureGrid min="9.5rem">
        {MARKET_KIND_TILES.map((tile) => (
          <PictureTile
            key={tile.id}
            to={marketKindTileHref(tile, rights)}
            label={t(tile.ko, tile.en)}
            {...("art" in tile ? { art: <MarketKindArt kind={tile.art} /> } : { scene: tile.scene })}
          />
        ))}
      </PictureGrid>
    </nav>
  );
}
