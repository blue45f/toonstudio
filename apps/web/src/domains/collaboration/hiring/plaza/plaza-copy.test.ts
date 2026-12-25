import { describe, expect, it } from "vitest";

import { DETAILED_WEBTOON_ROLES } from "../mmorpg-plaza-matching";
import { WEBTOON_SPECIALIZATION_PARTS } from "../webtoon-assistant-outsourcing-model";

import {
  GENRE_COPY,
  PLAZA_COPY,
  ROLE_COPY,
  TOOL_COPY,
  formatKrw,
  gateReasonCopyKey,
  plazaText,
  reasonCopyKey,
  worstCopyKey,
  writeErrorCopyKey,
  zoneCopyKey,
} from "./plaza-copy";
import type { PlazaCopyKey } from "./plaza-copy";
import { PLAZA_ZONE_ORDER } from "./plaza-guild-icons";
import type { FitReasonCode, PlazaWriteError } from "./plaza-types";

const HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const KO_FORBIDDEN = ["MMORPG", "파티", "슬롯", "부스", "라운지", "초대", "길드", "소싱", "크레딧"];
const keys = Object.keys(PLAZA_COPY) as PlazaCopyKey[];

function allPairs(): { where: string; ko: string; en: string }[] {
  const pairs: { where: string; ko: string; en: string }[] = keys.map((key) => ({ where: key, ko: PLAZA_COPY[key].ko, en: PLAZA_COPY[key].en }));
  for (const [code, role] of Object.entries(ROLE_COPY)) {
    pairs.push({ where: `role.${code}.label`, ko: role.labelKo, en: role.labelEn });
    pairs.push({ where: `role.${code}.short`, ko: role.shortKo, en: role.shortEn });
    pairs.push({ where: `role.${code}.summary`, ko: role.summaryKo, en: role.summaryEn });
  }
  for (const [genre, copy] of Object.entries(GENRE_COPY)) pairs.push({ where: `genre.${genre}`, ...copy });
  for (const [tool, copy] of Object.entries(TOOL_COPY)) pairs.push({ where: `tool.${tool}`, ...copy });
  return pairs;
}

describe("plaza-copy 문구표", () => {
  it("모든 문구가 ko·en 둘 다 비어 있지 않다", () => {
    for (const pair of allPairs()) {
      expect(pair.ko.trim(), pair.where).not.toBe("");
      expect(pair.en.trim(), pair.where).not.toBe("");
    }
  });

  it("영어 문구에 한글이 없다", () => {
    for (const pair of allPairs()) expect(HANGUL.test(pair.en), `${pair.where}: ${pair.en}`).toBe(false);
  });

  it("한국어 문구에 금지어가 없고 '실시간'은 live.live 에만 있다", () => {
    for (const pair of allPairs()) {
      for (const word of KO_FORBIDDEN) expect(pair.ko.includes(word), `${pair.where}: ${word}`).toBe(false);
      if (pair.where !== "live.live") expect(pair.ko.includes("실시간"), pair.where).toBe(false);
    }
    expect(PLAZA_COPY["live.live"].ko).toContain("실시간");
  });

  it("영어 문구에 Invite·party·slot 이 없고 'Live'는 live.live 에만 있다", () => {
    for (const pair of allPairs()) {
      expect(/invit|\bparty\b|\bslot\b|MMORPG/i.test(pair.en), `${pair.where}: ${pair.en}`).toBe(false);
      if (pair.where !== "live.live") expect(/\blive\b/i.test(pair.en), `${pair.where}: ${pair.en}`).toBe(false);
    }
  });

  it("번역투·과장 표현이 없다", () => {
    for (const pair of allPairs()) {
      expect(/제공합니다|원활한|직관적|강력한|할 수 있습니다|되었습니다/.test(pair.ko), pair.where).toBe(false);
    }
  });

  it("직군 28개·분야 6개·이유 13개·오류 6개가 모두 문구를 가진다", () => {
    expect(Object.keys(ROLE_COPY)).toHaveLength(28);
    for (const role of DETAILED_WEBTOON_ROLES) expect(ROLE_COPY[role.code], role.code).toBeDefined();
    for (const zone of PLAZA_ZONE_ORDER) expect(PLAZA_COPY[zoneCopyKey(zone)]).toBeDefined();
    const reasons: FitReasonCode[] = [
      "role.same", "role.guild", "role.other", "genre.match", "genre.unknown", "genre.other",
      "tools.all", "tools.some", "tools.none", "budget.ok", "budget.over-small", "budget.over", "budget.unknown",
    ];
    for (const code of reasons) expect(PLAZA_COPY[reasonCopyKey(code)], code).toBeDefined();
    const errors: PlazaWriteError[] = ["slot-full", "not-found", "rejected", "server", "offline", "timeout"];
    for (const error of errors) expect(PLAZA_COPY[writeErrorCopyKey(error)], error).toBeDefined();
    for (const reason of ["example", "not-mine", "deadline", "full", "no-slot", "guest", "offline"] as const) {
      expect(PLAZA_COPY[gateReasonCopyKey(reason)], reason).toBeDefined();
    }
  });

  it("001.001–017 영문 이름은 작업 분야 모델과 같다", () => {
    for (const part of WEBTOON_SPECIALIZATION_PARTS) {
      expect(ROLE_COPY[part.code as keyof typeof ROLE_COPY].labelEn, part.code).toBe(part.labelEn);
    }
  });

  it("짧은 이름은 괄호가 없고 직군 이름에 '원꾸' 같은 줄임말이 없다", () => {
    for (const role of Object.values(ROLE_COPY)) {
      expect(role.shortKo).not.toMatch(/[()]/);
      expect(role.labelKo).not.toContain("원꾸");
    }
  });

  it("리드 결정 문구가 들어 있다", () => {
    expect(PLAZA_COPY["card.assign"]).toEqual({ ko: "자리에 넣기", en: "Add to spot" });
    expect(PLAZA_COPY["card.talk"]).toEqual({ ko: "말 걸기", en: "Mention in chat" });
    expect(PLAZA_COPY["assign.done"].ko).toContain("상대에게는 알림이 가지 않아요");
    expect(PLAZA_COPY["assign.confirm"].ko).toBe("되돌릴 수 없어요");
    expect(PLAZA_COPY["talk.sendPost"].en).toBe("Post to this opening");
    expect(PLAZA_COPY["talk.sendAll"].en).toBe("Post to the whole plaza");
    expect(PLAZA_COPY["compose.only"].ko).toBe("광장에 올라가요");
    expect(PLAZA_COPY["compose.onlyBoard"].ko).toBe("광장과 공고 게시판에 함께 올라가요");
    expect(PLAZA_COPY["band.example"].ko).toBe("예시 설정값");
    expect(PLAZA_COPY["sync.slow"].ko).toBe("응답을 기다리는 중이에요");
    expect(PLAZA_COPY["live.slowLoad"].ko).toBe("오래 걸리고 있어요");
    expect(PLAZA_COPY["people.basis"].ko).toContain("맞는 순서");
    expect(PLAZA_COPY["self.toolsMax"].ko).toBe("도구는 5개까지 올릴 수 있어요");
    expect(PLAZA_COPY["theme.creatorPlaza"]).toEqual(PLAZA_COPY["topbar.themeCourtyard"]);
    expect(PLAZA_COPY["theme.hanokAtelier"]).toEqual(PLAZA_COPY["topbar.themeHanok"]);
    expect(PLAZA_COPY["theme.sunsetRooftop"]).toEqual(PLAZA_COPY["topbar.themeSunset"]);
    expect(PLAZA_COPY["theme.seoulEditorial"]).toEqual(PLAZA_COPY["topbar.themeEditorial"]);
    expect(PLAZA_COPY["theme.romanceConservatory"]).toEqual(PLAZA_COPY["topbar.themeConservatory"]);
    expect(PLAZA_COPY["theme.cyberNeon"]).toEqual(PLAZA_COPY["topbar.themeSkyAtrium"]);
  });

  it("자리표시를 채운다", () => {
    expect(plazaText("ko", "live.live", { n: 3, m: 2 })).toBe("실시간 · 사람 3 · 모집 2");
    expect(plazaText("en", "card.rate", { amount: formatKrw(18000, "en") })).toBe("₩18,000 per panel");
    expect(plazaText("ko-KR", "card.rate", { amount: formatKrw(18000, "ko") })).toBe("컷당 18,000원");
  });

  it("formatKrw는 숫자만 서식화한다", () => {
    expect(formatKrw(1234567, "ko")).toBe("1,234,567");
    expect(formatKrw(2000.4, "en")).toBe("2,000");
  });

  it("가장 안 맞는 축 문구 키", () => {
    expect(worstCopyKey({ axis: "budget", code: "budget.over", amount: 2000 })).toBe("worst.budget");
    expect(worstCopyKey({ axis: "role", code: "role.other" })).toBe("worst.guild");
    expect(worstCopyKey({ axis: "role", code: "role.guild" })).toBe("worst.role");
    expect(worstCopyKey({ axis: "tools", code: "tools.some" })).toBe("worst.tools");
    expect(worstCopyKey({ axis: "genre", code: "genre.other" })).toBe("worst.genre");
  });
});
