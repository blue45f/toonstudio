import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";

/**
 * 생성 VRM 출력 바이트 잠금.
 *
 * 생성 기능을 더할 때마다 "기능을 쓰지 않으면 출력이 그대로"라고 약속한다(설계서 7절). 상대 비교 시험은 기본
 * 경로가 함께 바뀌면 놓치므로, 기본 상태와 스타일 프리셋 21종의 SHA-256·바이트 수를 값으로 잠근다.
 *
 * 이 시험이 실패하면 생성 출력이 바뀐 것이다. 의도한 변경이면 이 표를 새 값으로 갱신하고 PR 설명에 무엇이
 * 왜 바뀌었는지 적는다. 의도하지 않았다면 그 변경이 기본 출력에 새어 든 것이다.
 */
const LOCKED: readonly (readonly [id: string, sha256: string, bytes: number])[] = [
  ["(default)", "3a704aae5bee995a71be4f0ce4ac64f8bd7f0ab8ba89543e23775b639df68245", 517948],
  ["natural-short", "3a704aae5bee995a71be4f0ce4ac64f8bd7f0ab8ba89543e23775b639df68245", 517948],
  ["soft-bob", "7954073c8179e4aa1c1a504d0826e7647c51b3d2c39cf22a5fbc00b4904f0349", 548912],
  ["romance-long", "ae6a6d0ff191b087a15302b8921a9c8ee04628babeb8ffe2016c7e478d66a5f3", 548400],
  ["action-pony", "229dc53e4b312a4f5d5c7128661c08a62ba586b68c0f2dc66886499d7243902d", 511324],
  ["pop-twin", "cc6ffba457bb54765aba109adcba82138d33d63b6cb3236cddbcea2e8fd37a1f", 517840],
  ["elegant-bun", "929517b09ba88529de36bd4b353203902968470bd980e78160238691eaae0859", 536120],
  ["androgynous-crop", "634f6e4a6363629064f0274e7fff626266574875f29fed7e49a9e0d52c3120ba", 518000],
  ["silver-senior", "850825c4544941c1e7b8dd1b380d1da9e8b1b58d48b7cee853224da4679f2e7e", 548868],
  ["fiery-long", "90f410d32f3c607873ad2992cf09e1107667f896cedfdffdb23b52fb33a82cdd", 548388],
  ["mint-bob", "99c4fe04966d374bd576963770decc6919e0027dd2833771fe7b51fa4b8384dc", 548888],
  ["gold-pony", "41da21418a1f9e7447d76e14ff43200363d7d6d0f60af2d6545239fa733cc9d9", 511312],
  ["ink-twin", "074161e4fe46b136dd77adf55e8d8feb74e4e0d5d3d0178aa44d92a6f6b2cb92", 517840],
  ["sakura-bun", "0724a5800cdf23ac5fe48ec0807c8d2f3f4939b66ea2af6ca183632a7aecc829", 536168],
  ["hero-crop", "aef0396b5992588e34f41bd7aae2601a5ce02088607f5d6e6281e65754be7440", 517472],
  ["wave-diva", "3d4221237558947a75ce93655364e43cbf72d9bf74a908146294445538f68612", 622080],
  ["braid-scholar", "26a987031e5f5e9b6a245b48732d9782097977c14b497cd7b89076849b8fbccf", 641320],
  ["twin-braid-village", "2461276edab2d8440afff5eca19dbccded6cd1a33ae1b2e74e58683746566afa", 801772],
  ["hime-noble", "f846408909119d732a74d862cd1c85afb1375d09cb0441982ddc4162f7ee4a4b", 646704],
  ["wolf-rebel", "048ccf8be237ebdf37ac5ddc2d73eea0f17d0126c15a650a200b367513c217b0", 609720],
  ["halfup-idol", "6078e8ff685e2444be17edd1ed2200035f1de753e44ee7a3ebee766b20df6e01", 616204],
  ["pixie-sport", "49c053412395aa7409ca6102b9ba41c63dc7b0cc15e5de5e97c6531ebfe9eee5", 566476],
];

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

describe("생성 VRM 출력 바이트 잠금", () => {
  it("스타일 프리셋 목록이 잠금 표와 같다 — 프리셋을 더하거나 바꾸면 표도 함께 갱신한다", () => {
    expect(AVATAR_FORGE_PRESETS.map(({ id }) => id)).toEqual(LOCKED.slice(1).map(([id]) => id));
  });

  it.each(LOCKED.map(([id, sha256, bytes]) => ({ id, sha256, bytes })))(
    "$id 의 생성 VRM 이 잠근 바이트와 같다",
    ({ id, sha256, bytes }) => {
      const output = exportStudioVrmFromGenerateRecipe(
        id === "(default)"
          ? createStudioVrmGenerateRecipe({ state: createAvatarForgeState() })
          : createStudioVrmGenerateRecipe({ presetId: id }),
      );
      expect({ sha256: digest(output), bytes: output.byteLength }, id).toEqual({ sha256, bytes });
    },
  );

  it("이 빌드가 모르는 생성 저작 키는 출력을 바꾸지 않는다", () => {
    // 이후 빌드가 더한 저작 키가 든 문서를 이 빌드에서 열어도 생성 결과가 같아야 한다.
    const state = createAvatarForgeState("pop-twin");
    const plain = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state }));
    const withFuture = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({
      state: { ...state, authoring: { zzFuture: { a: 1, list: [1, 2] } } },
    }));
    expect(digest(withFuture)).toBe(digest(plain));
  });
});
