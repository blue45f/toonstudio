import { readFileSync, writeFileSync } from "node:fs";

import { drawZodiac } from "../packages/contracts/src/fortune/fortune-engine";
import { characterOf, getFallbackZodiacInterpretation } from "../packages/contracts/src/fortune/fortune-engine-data";
import { getZodiacSign, ZODIAC_ELEMENT_COLOR } from "../packages/contracts/src/fortune/zodiac";
import { FORTUNE_SIGNS } from "../packages/contracts/src/fortune-provenance";

const PORT_TEMPLATE = new URL("../crates/toonstudio-core-api/src/fortune_zodiac_text_templates.json", import.meta.url);
const PROOF = new URL("../crates/toonstudio-core-api/tests/fixtures/fortune-zodiac-port.json", import.meta.url);
const CHECK = process.argv.includes("--check");
const REFERENCE_TIMES = [
  "2024-02-28T14:59:59.999Z",
  "2024-02-28T15:00:00.000Z",
  "2026-12-31T14:59:59.999Z",
  "2026-12-31T15:00:00.000Z",
];

function save(target: URL, value: unknown) {
  const content = JSON.stringify(value, null, 2) + "\n";
  if (CHECK) {
    if (readFileSync(target, "utf8") !== content) throw new Error(`오래된 별자리 전환 자료: ${target.pathname}`);
  } else writeFileSync(target, content);
}

async function main() {
  // FORTUNE_SIGNS는 양자리(4월)부터 다음 해 3월 순서다. 대표일은 외부 입력과 무관하다.
  const representatives = Object.keys(FORTUNE_SIGNS).map((id, index) => {
    const month = (index + 3) % 12 + 1;
    const sign = getZodiacSign(month, 1);
    if (sign.id !== id) throw new Error(`별자리 대표일 불일치: ${id}`);
    return { sign, month };
  });
  const templates = Object.fromEntries(representatives.map(({ sign }) => {
    const sample = getFallbackZodiacInterpretation(sign, 0, ZODIAC_ELEMENT_COLOR[sign.element], characterOf("ara"));
    const match = "운세 지수는 0%.";
    if (sample.split(match).length !== 2) throw new Error(`점수 위치를 찾을 수 없는 별자리: ${sign.id}`);
    return [sign.id, sample.replace(match, "운세 지수는 {score}%.")];
  }));
  const parity = [];
  const actualNow = Date.now;
  try {
    for (const utc of REFERENCE_TIMES) {
      const now = Date.parse(utc);
      Date.now = () => now;
      for (const { sign, month } of representatives) {
        const { interpretation } = await drawZodiac([], "ara", month, 1);
        parity.push({
          sign: sign.id,
          unixMs: now,
          generatedAt: new Date(now).toISOString(),
          text: interpretation,
          sourceDate: new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
        });
      }
    }
  } finally { Date.now = actualNow; }

  save(PORT_TEMPLATE, templates);
  save(PROOF, parity);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
