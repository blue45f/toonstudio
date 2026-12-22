import { Injectable } from "@nestjs/common";

import {
  drawPrescription,
  drawTarot,
  drawZodiac,
  getCharacters,
  type FortuneCharacter,
} from "@toonstudio/contracts/fortune";
import { TITLES } from "@toonstudio/contracts/catalog";
import { loadBundledCatalog } from "../../server/catalog-loader";
import { ensureLazyCatalogLoaded } from "../catalog/catalog-load-mode";

/**
 * Fortune calculations and character comic scripts are deterministic local content.
 * Optional AI restyling belongs to the browser BYOK layer; this service never reads or spends an
 * operator Gemini/OpenAI key. The core engine's authored fallback panels remain the authority.
 */
@Injectable()
export class FortuneService {
  getCharacters(): FortuneCharacter[] {
    return getCharacters();
  }

  drawTarot(
    characterId: string,
    cardIdx = 0,
    spread: "one" | "three" = "one",
  ) {
    ensureLazyCatalogLoaded(() => loadBundledCatalog());
    return drawTarot(TITLES, characterId, cardIdx, spread);
  }

  // 오늘·사주·궁합은 웹이 @toonstudio/contracts 엔진으로 기기에서 직접 계산한다
  // (2026-10-08, F-B10-1 — 생년월일 서버 전송 제거). 서버 계산 메서드는 두지 않는다.
  // drawZodiacText는 출처 표시용 폴백 문구만 계산한다.

  drawPrescription(query: string, characterId: string) {
    ensureLazyCatalogLoaded(() => loadBundledCatalog());
    return drawPrescription(TITLES, query, characterId);
  }

  async drawZodiacText(characterId: string, month: number, day: number): Promise<string> {
    // 이 경로는 추천 작품을 반환하지 않으므로 전체 카탈로그를 적재하지 않는다.
    const { interpretation } = await drawZodiac([], characterId, month, day);
    return interpretation;
  }
}
