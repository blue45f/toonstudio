import { DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, SRGBColorSpace, type Object3D } from "three";

// 음료 하나가 작게 보이는 컷에서도 세 가지 맛이 구별되도록 굵은 잎·별·감귤 무늬를 쓴다.
const prints = new Map([
  ["VendingV2_GreenBottle", { ink: 0x008166, shade: 0x09565c, fruit: 0xd2f54e, icon: "leaf" }],
  ["VendingV2_RedCan", { ink: 0xf33842, shade: 0xb91646, fruit: 0xffdd82, icon: "star" }],
  ["VendingV2_YellowCan", { ink: 0xff9b0c, shade: 0xe5571c, fruit: 0xffde49, icon: "citrus" }],
]);
const cream = 0xfff7dc;
const silver = 0xe5f2f5;

function printPixel({ ink, shade, fruit, icon }: NonNullable<ReturnType<typeof prints.get>>, x: number, y: number) {
  const edge = Math.abs(y);
  if (edge > 0.938) return silver;
  if (edge > 0.909) return 0x57707d;
  const d = Math.hypot(x, y * 5 / 3);
  if (d < 0.56) {
    if (d > 0.47) return cream;
    if (icon === "leaf") return Math.abs(y * 1.8 - x * 0.52) + 1.6 * x * x < 0.32 ? fruit : shade;
    if (icon === "star") return Math.abs(x) ** 0.6 + Math.abs(y * 5 / 3) ** 0.6 < 0.62 ? fruit : shade;
    return Math.min(Math.abs(x), Math.abs(y), Math.abs(Math.abs(x) - Math.abs(y * 5 / 3))) < 0.03 ? cream : fruit;
  }
  const wave = y - x * 0.27 + 0.08 * x * x;
  if (Math.abs(wave + 0.49) < 0.043 || Math.abs(wave - 0.48) < 0.023) return cream;
  return wave < -0.52 || x < -0.73 ? shade : ink;
}

/** 투영 좌표를 써서 뒷면도 끊김 없이 잇는다. 네 선반에서 같은 재질끼리는 한 장을 공유한다. */
export function dressDisplayCan(can: Object3D) {
  if (!(can instanceof Mesh) || !(can.material instanceof MeshStandardMaterial)) return;
  const { material, geometry } = can;
  const design = prints.get(material.name);
  if (!design) return;
  const position = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  if (!position || !uv) return;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, 0.5 + position.getX(i) / 0.09, 0.5 + position.getY(i) / 0.15);
  }
  uv.needsUpdate = true;
  if (material.map) return;
  const width = 64, height = 112;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = printPixel(design, (x + 0.5) * 2 / width - 1, (y + 0.5) * 2 / height - 1);
      const offset = (y * width + x) * 4;
      rgba[offset] = color >> 16;
      rgba[offset + 1] = (color >> 8) & 255;
      rgba[offset + 2] = color & 255;
      rgba[offset + 3] = 255;
    }
  }
  const map = new DataTexture(rgba, width, height);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  material.color.set(0xffffff);
  material.map = map;
  material.needsUpdate = true;
}
