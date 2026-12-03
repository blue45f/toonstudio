import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { readStudioVrmExportGlb, writeStudioVrmExportGlb } from "./studio-vrm-export-glb-container";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";

/**
 * 생성 VRM 출력 바이트 잠금.
 *
 * 생성 기능을 더할 때마다 "기능을 쓰지 않으면 출력이 그대로"라고 약속한다(설계서 7절). 상대 비교 시험은 기본
 * 경로가 함께 바뀌면 놓치므로, 기본 상태와 스타일 프리셋 21종의 SHA-256·바이트 수를 값으로 잠근다.
 *
 * 해시는 원시 바이트가 아니라 굳힌 모양({@link canonicalDigest})에서 잰다. V8 버전마다 일부 수학 함수의 끝자리가
 * 달라서(Node 22 와 CI 의 Node 24 에서 스타일 3종의 원시 해시가 갈렸고 바이트 수는 같았다) 원시 해시는 실행 환경을
 * 잠그게 되기 때문이다. 바이트 수는 그대로 잠근다.
 *
 * 이 시험이 실패하면 생성 출력이 바뀐 것이다. 의도한 변경이면 이 표를 새 값으로 갱신하고 PR 설명에 무엇이
 * 왜 바뀌었는지 적는다. 의도하지 않았다면 그 변경이 기본 출력에 새어 든 것이다.
 */
const LOCKED_V1: readonly (readonly [id: string, sha256: string, bytes: number])[] = [
  ["(default)", "b5ed6315ea4e638299e047a83332c4652795f3c8073b589d6835c61a67812c19", 517948],
  ["natural-short", "b5ed6315ea4e638299e047a83332c4652795f3c8073b589d6835c61a67812c19", 517948],
  ["soft-bob", "e82a275c3a306c9694c6c9d4a8a3ce0e90ce4bdd0ca6677f3ac21cecaf49c48d", 548912],
  ["romance-long", "f13efef7165189652831e09705575796089ecb701cf192401258a60c0bb88018", 548400],
  ["action-pony", "38cd0082b3eaf5789268106d9baac8b2257f345a6ffdc287863f26c3dd5ea696", 511324],
  ["pop-twin", "ecb82f57c2ef11aa70c9192e77794799c8ecffcca465ed410ea5944223c2b5eb", 517840],
  ["elegant-bun", "56e486b09f2d282674f7ea3c0f8bc571381a404b9cbfa369de24a1f15c6c83ff", 536120],
  ["androgynous-crop", "07e24aab1fb6815a000b5ea28604191633ec9f303df3e0f382c13d073dd7146f", 518000],
  ["silver-senior", "1a6ece8ecf8a045b0f705a64a3da16451eb15fefc28fe7787ed5c293570943dc", 548868],
  ["fiery-long", "bf4528acf3e9018fc51e0a79a09578fed4d31d3d18c7d1a434c37d5d725e8c7e", 548388],
  ["mint-bob", "f1fd4768cdd8f2cd7f33d7c4e680609fa97a894e7b87539c852c9a583e899aca", 548888],
  ["gold-pony", "dd303dfeebceda76381e1e666706f6172a11326c9939a8cc8bc6ab9b6f862922", 511312],
  ["ink-twin", "4c57e3206fe0a878828492e76864239205f2aac042e4e6b8bada3ac13e4c6895", 517840],
  ["sakura-bun", "8d0897251c84a525471276805770a54ef456c2441f39c536935bbb2ab5bda721", 536168],
  ["hero-crop", "9f0071befc21b96aa7d139b2ea7bfd1ed46c1d156f84899905188afc960a066b", 517472],
  ["wave-diva", "9796b877c29f6cdc5edf2012b5fd862de75a966b73811e3f9f0c66819911f41a", 622080],
  ["braid-scholar", "8e5720e8bf0af4126b072b1662af3865fc55eb402c958dce4217ea06bcf59cc4", 641320],
  ["twin-braid-village", "ad03ce3147f1deb241b9efd93d663a5e6ef2b54d290c6a8e590c83c4f1f354dd", 801772],
  ["hime-noble", "59a6a3fe4514c1cd49158e2d09db26ab1ee4730d23cb51d8837708fc20852eaa", 646704],
  ["wolf-rebel", "6e99b510a4683ef04d7ce903b39380e293e0b77d8afc9735de6ac6a4728df1b7", 609720],
  ["halfup-idol", "408c1e87c89e9f56357a7cc9e52b93f5d4850ba8d3e6e7cc953a34d390bd4f97", 616204],
  ["pixie-sport", "dde382451c71224b2284693a30b2295969f5d86fd665ca9a073b8d9abb35100b", 566476],
];

const LOCKED_V2: readonly (readonly [id: string, sha256: string, bytes: number])[] = [
  ["(default)", "add54fed1ab22406a11bb51d81e704e81653e5935f8e530ed72f6c2aeb61f08e", 579944],
  ["natural-short", "add54fed1ab22406a11bb51d81e704e81653e5935f8e530ed72f6c2aeb61f08e", 579944],
  ["soft-bob", "b16e1b5594251ac9e56f209c4aeb900b94eefe251f38c82342e38c5eb1202952", 680640],
  ["romance-long", "9d372aadda9127edbf010824c072e981030c63593c1878b85afdaf17e2bde304", 680120],
  ["action-pony", "7b4e13970f622d652afd79bf3c9e116b256e1e3f059ad58259a8aa9f734b6ee3", 575480],
  ["pop-twin", "4bfd301910d967ce73658035cbc39bfceb05c14352d4798dad7542d0c14b62f0", 579856],
  ["elegant-bun", "32fdee5f86cfc1c5bad036e5e0899410f92032274af93cc8059c63400d7cbfc7", 598116],
  ["androgynous-crop", "3ce4ce84dae8824869db1318af3a304696b1a95e443776fc5f8390b7aa4e5228", 580004],
  ["silver-senior", "bf8dd1f4ea5ee0247333d4652be9bda3c831e25d03482f009391f4d2e7a116c4", 680632],
  ["fiery-long", "ce8296adc228e5f10b421c21c25ef8909566c173db8001aa7c7c58363edf361f", 680100],
  ["mint-bob", "2ccac68c8e877b6560dd8aecf2f6247a27f65cafa9dfff2b08c7316eadb24dbf", 680632],
  ["gold-pony", "f4a4455a0225cd67521932ac480692f747a2d6959378e90e8e921a225b817d53", 575468],
  ["ink-twin", "bd4d3d3a365103fb166b0d0b7963d7b122141c8a1c8d639d3ef7291af78d401f", 579836],
  ["sakura-bun", "272bee5accd4e7e5ef74f108bd390c108dfccbe694cd73a77063586576f3ae68", 598164],
  ["hero-crop", "262e2710b5fd362ae35b508ce6c5ce9f27b65d4cc62265ce4e7d6de800766145", 579464],
  ["wave-diva", "e1a46af17a53f1429db7b83353873db93782d4705f543ac1338262f99d26ab5c", 758860],
  ["braid-scholar", "60c70fe730b14cbc88973f1aa8c7f1b34abf7d213c6bb57dbf978724d160bfac", 703316],
  ["twin-braid-village", "f6ca04f0ff64889939b303758bf73e9d0f921e85136935c360ff423d1dd337cc", 863776],
  ["hime-noble", "3d1dd4ca77fad575df9cfcb443ca0b1df01651b30b2886101af680dccbb1abd5", 783572],
  ["wolf-rebel", "e186cdd9c76e24667156bab1863c49a1974d78c2fa7b245861708cb432505ee7", 671724],
  ["halfup-idol", "95c6b07caa44522c485759d08f111311f125fddfda3217b93c6d4b1eadbccfd0", 747968],
  ["pixie-sport", "966f55b692982ddd432b90bc7113ceb6b38ba79c9014055165da07a267e8f040", 628480],
];

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** 0 근처의 잡음(예: sin π)은 부호까지 흔들리므로 이 크기 아래는 0 으로 본다. */
const NEAR_ZERO = 1e-9;

function canonicalNumber(value: number, digits: number): number {
  if (Math.abs(value) < NEAR_ZERO) return 0;
  return Number(value.toPrecision(digits));
}

/**
 * 생성 VRM 을 환경에 흔들리지 않는 모양으로 굳혀 해시한다. JSON 의 정수가 아닌 수는 유효 숫자 9자리, BIN 의 float
 * 성분(위치·법선·UV·가중치·역바인드 행렬·모프)은 유효 숫자 5자리로 반올림하고, 정수 성분(인덱스·조인트)과 이미지 같은
 * 나머지 바이트는 그대로 넣는다. 수학 함수 끝자리(상대 1e-16) 차이는 사라지고, 1.6m 몸의 위치가 0.1mm 넘게 움직이면
 * 해시가 바뀐다.
 */
function canonicalDigest(bytes: Uint8Array): string {
  const { json, binary } = readStudioVrmExportGlb(bytes);
  const hash = createHash("sha256");
  hash.update(JSON.stringify(json, (key, value: unknown) => {
    // 접근자 min·max 는 BIN 의 float32 값 그대로라 BIN 과 같은 자릿수로 굳힌다.
    if ((key === "min" || key === "max") && Array.isArray(value)) {
      return value.map((entry: unknown) => (typeof entry === "number" ? canonicalNumber(entry, 5) : entry));
    }
    return typeof value === "number" && !Number.isInteger(value) ? canonicalNumber(value, 9) : value;
  }));
  const document = json as {
    readonly accessors?: readonly { readonly bufferView?: number; readonly componentType: number }[];
    readonly bufferViews?: readonly { readonly byteOffset?: number; readonly byteLength: number }[];
  };
  const FLOAT = 5126;
  const floatViews = new Set<number>();
  const otherViews = new Set<number>();
  for (const accessor of document.accessors ?? []) {
    if (accessor.bufferView === undefined) continue;
    (accessor.componentType === FLOAT ? floatViews : otherViews).add(accessor.bufferView);
  }
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  (document.bufferViews ?? []).forEach((bufferView, index) => {
    const start = bufferView.byteOffset ?? 0;
    // 한 버퍼 뷰에는 접근자가 하나뿐이다(studio-vrm-export-plan 의 pushView). 섞여 있으면 원시 바이트로 둔다.
    if (floatViews.has(index) && !otherViews.has(index) && bufferView.byteLength % 4 === 0) {
      const values = new Float64Array(bufferView.byteLength / 4);
      for (let offset = 0; offset < values.length; offset += 1) {
        values[offset] = canonicalNumber(view.getFloat32(start + offset * 4, true), 5);
      }
      hash.update(new Uint8Array(values.buffer));
    } else {
      hash.update(binary.subarray(start, start + bufferView.byteLength));
    }
  });
  return hash.digest("hex");
}

describe("생성 VRM 출력 바이트 잠금", () => {
  describe.each([{ version: 1 as const, locks: LOCKED_V1 }, { version: 2 as const, locks: LOCKED_V2 }])("레시피 v$version", ({ version, locks }) => {
    it("스타일 프리셋 목록이 잠금 표와 같다", () => {
      expect(AVATAR_FORGE_PRESETS.map(({ id }) => id)).toEqual(locks.slice(1).map(([id]) => id));
    });

    it.each(locks.map(([id, sha256, bytes]) => ({ id, sha256, bytes })))(
      "$id 의 생성 VRM 이 잠근 바이트와 같다",
      ({ id, sha256, bytes }) => {
        const recipe = id === "(default)"
          ? createStudioVrmGenerateRecipe({ state: createAvatarForgeState() })
          : createStudioVrmGenerateRecipe({ presetId: id });
        const output = exportStudioVrmFromGenerateRecipe({ ...recipe, version });
        expect({ sha256: canonicalDigest(output), bytes: output.byteLength }, id).toEqual({ sha256, bytes });
      },
    );
  });

  it("굳힌 해시는 수의 끝자리 차이를 흡수하고 실제로 움직인 값은 놓치지 않는다", () => {
    const output = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "wave-diva" }));
    const { json, binary } = readStudioVrmExportGlb(output);
    // x·(1 + ε) 는 x 에서 1~2 ulp 떨어진 가장 가까운 수다.
    const nudge = (value: number) => value + value * Number.EPSILON;
    let nudged = 0;
    const jitter = (value: unknown): unknown => {
      if (typeof value === "number" && !Number.isInteger(value)) {
        nudged += 1;
        return nudge(value);
      }
      if (Array.isArray(value)) return value.map(jitter);
      if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, jitter(entry)]));
      return value;
    };
    // 실행 환경 차이처럼 JSON 의 모든 실수를 한 ulp 씩 옮긴다 — 원시 해시는 바뀌고 굳힌 해시는 그대로다.
    const jittered = writeStudioVrmExportGlb({ json: jitter(json) as Record<string, unknown>, binary });
    expect(nudged).toBeGreaterThan(100);
    expect(digest(jittered)).not.toBe(digest(output));
    expect(canonicalDigest(jittered)).toBe(canonicalDigest(output));

    // 노드 하나를 1mm 옮기거나 정점 하나를 1mm 옮기면 굳힌 해시가 바뀐다.
    const document = json as { nodes: { name?: string; translation?: number[] }[]; accessors: { bufferView: number; min?: number[] }[] };
    const moved = structuredClone(document);
    const node = moved.nodes.find((entry) => entry.translation);
    if (!node?.translation) throw new Error("expected a translated node");
    node.translation[1]! += 0.001;
    expect(canonicalDigest(writeStudioVrmExportGlb({ json: moved as unknown as Record<string, unknown>, binary }))).not.toBe(canonicalDigest(output));
    const shifted = binary.slice();
    const firstFloatView = (json as { bufferViews: { byteOffset?: number }[] }).bufferViews[document.accessors.find((accessor) => accessor.min)!.bufferView]!;
    const view = new DataView(shifted.buffer);
    view.setFloat32(firstFloatView.byteOffset ?? 0, view.getFloat32(firstFloatView.byteOffset ?? 0, true) + 0.001, true);
    expect(canonicalDigest(writeStudioVrmExportGlb({ json: json as Record<string, unknown>, binary: shifted }))).not.toBe(canonicalDigest(output));
  });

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
