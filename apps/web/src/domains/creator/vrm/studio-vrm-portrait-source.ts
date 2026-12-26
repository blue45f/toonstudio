import { sha256HexInBackground } from "../studio-sha256";
import layouts from "./studio-vrm-wrist-points.json";

export type StudioVrmPortraitSource = { readonly bundledUrl: string } | { readonly contentHash: string };

const HERO_DIRECTORY = "toonstudio-hero-v1/";

// 손목 보정 표의 파일 정보는 제작 시 원본에서 함께 추출한다. 눈과 교복만 보정하는 모델도 등록한다.
const heroes = [
  ...layouts.flatMap(layout => layout.sources),
  { file: "academy-female.vrm", bytes: 4_801_212, sha256: "da7db2e857d85c1891728cc7743d23a03eafab80581ada0cba15ee9427085c15" },
];

const originals = [
  ...heroes.map(asset => ({ ...asset, file: HERO_DIRECTORY + asset.file })),
  { file: "sample.vrm", bytes: 10_776_032, sha256: "12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2" },
  { file: "Sendagaya_Shibu.vrm", bytes: 17_049_284, sha256: "d5f5b72236b5e3225d452c2bdb6d3b63f09263fb377400f18fa451b2091fe82d" },
  { file: "Sendagaya_Shino.vrm", bytes: 15_074_328, sha256: "ef8f05c5e0c718a07ad6f455b3f302cd4d76c4e526aec68ae362a3c3569d1832" },
  { file: "Darkness_Shibu.vrm", bytes: 20_423_112, sha256: "dd2904a46c019e614e17561145a389587e32e475b199246e8bb62bffc81de93b" },
  { file: "Vivi.vrm", bytes: 18_089_136, sha256: "17b5c9dc2a5c8f0ce68e2e6f220688c4b2a6842a45b9a9917875e5923cc9cb56" },
  { file: "Victoria_Rubin.vrm", bytes: 15_479_480, sha256: "a6cdd81f10fa710303903851b7cf94aea6694fc0f2d63bc695e9df9673b22fed" },
];
const sizes = new Set(originals.map(asset => asset.bytes));
const byUrl = new Map(originals.map(asset => ["/vrm/" + asset.file, asset]));
const byHash = new Map(originals.map(asset => ["sha256:" + asset.sha256, asset]));

/** 첨부 이름과 원고 메타데이터 대신 실제로 파싱할 바이트를 확인한다. 크기가 다르면 해시 계산도 생략한다. */
export async function identifyStudioVrmAttachment(data: ArrayBuffer): Promise<string | undefined> {
  if (!sizes.has(data.byteLength)) return undefined;
  const key = "sha256:" + await sha256HexInBackground(new Uint8Array(data));
  return byHash.get(key)?.bytes === data.byteLength ? key : undefined;
}

/** 배포 경로와 검증된 첨부 해시를 같은 원본에 연결한다. 외부 주소에서 파일명만 따오지 않는다. */
export function studioVrmPortraitFile(source: StudioVrmPortraitSource): string | undefined {
  return ("contentHash" in source ? byHash.get(source.contentHash) : byUrl.get(source.bundledUrl))?.file;
}

/** 자체 제작한 인물만 공통 의상·얼굴 규칙을 쓴다. */
export function studioVrmHeroFile(source: StudioVrmPortraitSource): string | undefined {
  const file = studioVrmPortraitFile(source);
  return file?.startsWith(HERO_DIRECTORY) ? file.slice(HERO_DIRECTORY.length) : undefined;
}
