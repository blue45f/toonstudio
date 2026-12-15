import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");

// 이미지 디코더가 없는 Node에서도 실제 메시와 바인드 행렬을 사용한다.
export async function loadStageActor(name: WebtoonStageActor, profile: "desktop" | "mobile") {
  const entry = webtoonStageModel(name, profile);
  const bytes = readFileSync(join(publicDir, entry.assetUrl));
  const length = bytes.readUInt32LE(12);
  const data = JSON.parse(bytes.toString("utf8", 20, 20 + length)) as { materials?: unknown[] };
  data.materials = data.materials?.map(() => ({}));
  const encoded = JSON.stringify(data);
  if (Buffer.byteLength(encoded) > length) throw new Error("재질 정리 후 GLB 헤더 크기가 커졌습니다.");
  bytes.fill(32, 20, 20 + length);
  bytes.write(encoded, 20);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: root } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  return { root, entry };
}
