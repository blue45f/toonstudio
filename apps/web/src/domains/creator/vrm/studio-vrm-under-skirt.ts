import type { StudioVrmPortraitSource } from "./studio-vrm-portrait-source";
import type { Material, Mesh, Object3D, Texture } from "three";

/**
 * 치마를 입고 있고 몸 텍스처에 속옷이 그려진 캐릭터. 허리와 밑단은 속바지의 위아래 끝이고 원본 좌표의 높이(m)다.
 * 밑단은 서 있을 때 어느 방향에서도 치마 밑으로 보이지 않는 한도까지 내렸다. 색은 치마 색을 어둡게 한 것이라, 다리를 들어
 * 허벅지가 치마를 뚫고 나와도 주름의 그늘처럼 보인다.
 */
const CHARACTERS = [
  { file: "Sendagaya_Shibu.vrm", sha256: "d5f5b72236b5e3225d452c2bdb6d3b63f09263fb377400f18fa451b2091fe82d", skin: "F00_001_01_Body_00_SKIN", waist: 0.976, hem: 0.771, cloth: "#1c1d26" },
  { file: "Sendagaya_Shino.vrm", sha256: "ef8f05c5e0c718a07ad6f455b3f302cd4d76c4e526aec68ae362a3c3569d1832", skin: "F00_001_01_Body_00_SKIN", waist: 0.976, hem: 0.771, cloth: "#1c1d26" },
  { file: "Darkness_Shibu.vrm", sha256: "dd2904a46c019e614e17561145a389587e32e475b199246e8bb62bffc81de93b", skin: "F00_002_02_Body_00_SKIN", waist: 1.031, hem: 0.756, cloth: "#1f142d" },
  { file: "Vivi.vrm", sha256: "17b5c9dc2a5c8f0ce68e2e6f220688c4b2a6842a45b9a9917875e5923cc9cb56", skin: "F00_002_02_Body_00_SKIN", waist: 0.85, hem: 0.64, cloth: "#4c5433" },
  { file: "Victoria_Rubin.vrm", sha256: "a6cdd81f10fa710303903851b7cf94aea6694fc0f2d63bc695e9df9673b22fed", skin: "F00_002_02_Body_00_SKIN", waist: 1.109, hem: 0.823, cloth: "#655a57" },
  { file: "toonstudio-hero-v1/academy-female-blazer.vrm", sha256: "733b0cf6c28f95ba5763b605ee1acbf37e2450c07bdaf5c6833630b79859a7e3", skin: "ts_skin_body", waist: 0.888, hem: 0.628, cloth: "#191f2f" },
  { file: "toonstudio-hero-v1/romance-female.vrm", sha256: "5d6279f2748b8b23f69989023a603908ffc61b6563dc5b225fa4459044d85e5c", skin: "ts_skin_body", waist: 0.96, hem: 0.68, cloth: "#7a4752" },
  { file: "toonstudio-hero-v1/rofan-empress.vrm", sha256: "9b02a08a7323dadd901eba7f348a3a5b3703c7169450be6e75b717ca7bad44d4", skin: "ts_skin_body", waist: 0.983, hem: 0.68, cloth: "#470f1c" },
] as const;
/** 손과 팔은 이보다 바깥에 있다. */
const REACH = 0.3;
/** 광택을 가리는 그림의 한 변(px). */
const MATTE = 512;

type Corner = readonly [height: number, u: number, v: number];
interface Pattern { readonly shapes: Corner[][]; readonly borders: Corner[][] }
type Skin = Material & {
  readonly map?: Texture | null;
  readonly shadeMultiplyTexture?: Texture | null;
  readonly matcapTexture?: Texture | null;
  rimMultiplyTexture?: Texture | null;
};

function isMesh(object: Object3D): object is Mesh {
  return "isMesh" in object && object.isMesh === true;
}

/** 높이 `limit`에서 자르고 `side`(위 1, 아래 -1) 쪽만 남긴다. */
function cut(shape: readonly Corner[], limit: number, side: 1 | -1): Corner[] {
  return shape.flatMap((from, i) => {
    const to = shape[(i + 1) % shape.length]!;
    const [a, b] = [(from[0] - limit) * side, (to[0] - limit) * side];
    const kept = a >= 0 ? [from] : [];
    if ((a >= 0) === (b >= 0)) return kept;
    const t = a / (a - b);
    return [...kept, [limit, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t] as const];
  });
}

/**
 * 속바지가 덮는 삼각형을 텍스처 좌표로 옮긴다. 허리와 밑단에 걸친 것은 그 높이에서 자른다.
 * 이웃이 없는 변은 텍스처 조각의 경계다. 거기로 살색이 새지 않게 두르려고 따로 모은다.
 */
function pattern({ geometry }: Mesh, waist: number, hem: number): Pattern {
  const { attributes: { position, uv }, index } = geometry;
  const [shapes, sides]: [Corner[][], Map<string, Corner[] | null>] = [[], new Map()];
  if (!position || !uv || !index) return { shapes, borders: [] };
  const between = (vertices: readonly number[]) => cut(cut(
    vertices.map((vertex) => [position.getY(vertex), uv.getX(vertex), uv.getY(vertex)] as const), waist, -1), hem, 1);
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((corner) => index.getX(i + corner));
    if (corners.some((vertex) => Math.abs(position.getX(vertex)) > REACH) || corners.every((vertex) => position.getY(vertex) > waist)
      || corners.every((vertex) => position.getY(vertex) < hem)) continue;
    const shape = between(corners);
    if (shape.length < 3) continue;
    shapes.push(shape);
    corners.forEach((from, corner) => {
      const side = [from, corners[(corner + 1) % 3]!].toSorted((a, b) => a - b);
      sides.set(side.join(), sides.has(side.join()) ? null : between(side));
    });
  }
  return { shapes, borders: [...sides.values()].filter((side) => !!side) };
}

function draw(width: number, height: number, patterns: readonly Pattern[], cloth: string, base: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext("2d");
  if (!context) return null;
  base(context);
  context.fillStyle = context.strokeStyle = cloth;
  context.lineWidth = width / 256;
  const trace = (corners: readonly Corner[]) => corners.forEach(([, u, v], i) => {
    if (i) context.lineTo(u * width, v * height);
    else context.moveTo(u * width, v * height);
  });
  context.beginPath();
  for (const { shapes } of patterns) for (const shape of shapes) { trace(shape); context.closePath(); }
  context.fill();
  context.beginPath();
  for (const { borders } of patterns) borders.forEach(trace);
  context.stroke();
  return canvas;
}

/**
 * 치마 속에 속바지를 입힌다. 앉거나 눕거나 뛰는 자세를 앞이나 아래에서 보면 몸에 그려진 속옷이 드러나기 때문이다.
 *
 * 텍스처에 직접 그리므로 모든 렌더러와 내보내기에 똑같이 나오고, 체형을 바꿔도 몸을 따라간다. 파일은 바꾸지 않는다.
 */
export function prepareStudioVrmUnderSkirt(root: Object3D, source: StudioVrmPortraitSource): boolean {
  const character = CHARACTERS.find(({ file, sha256 }) => "contentHash" in source
    ? source.contentHash === `sha256:${sha256}` : source.bundledUrl === `/vrm/${file}`);
  if (!character) return false;
  const patterns: Pattern[] = [];
  const skins = new Set<Skin>();
  root.traverse((object) => {
    if (!isMesh(object)) return;
    const materials = [object.material].flat().filter(({ name }) => name.startsWith(character.skin)) as Skin[];
    if (!materials.length) return;
    patterns.push(pattern(object, character.waist, character.hem));
    for (const material of materials) skins.add(material);
  });
  const textures = new Set([...skins].flatMap(({ map, shadeMultiplyTexture }) => [map, shadeMultiplyTexture]).filter((texture) => !!texture));
  for (const picture of new Set([...textures].map((texture) => texture.source))) {
    const image = picture.data as (CanvasImageSource & { readonly width: number; readonly height: number; close?: () => void }) | null;
    if (!image?.width || !image.height) return false;
    const canvas = draw(image.width, image.height, patterns, character.cloth, (context) => { context.drawImage(image, 0, 0); });
    if (!canvas) return false;
    picture.data = canvas;
    image.close?.();
  }
  for (const texture of textures) texture.needsUpdate = true;
  // 피부에 얹은 광택(matcap)이 어두운 천에서는 흰 점으로 비친다. 속바지 자리에서만 끈다.
  const matte = draw(MATTE, MATTE, patterns, "#000", (context) => { context.fillStyle = "#fff"; context.fillRect(0, 0, MATTE, MATTE); });
  for (const skin of skins) {
    if (!matte || !skin.matcapTexture || !skin.map || skin.rimMultiplyTexture) continue;
    skin.rimMultiplyTexture = skin.map.clone();
    // three를 따로 불러오지 않으려고 원래 그림과 같은 클래스로 만든다.
    skin.rimMultiplyTexture.source = new (skin.map.source.constructor as new (data: unknown) => Texture["source"])(matte);
    skin.rimMultiplyTexture.needsUpdate = true;
    skin.needsUpdate = true;
  }
  return textures.size > 0;
}
