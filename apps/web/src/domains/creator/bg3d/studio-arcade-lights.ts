import type { Texture } from "three";

// 이름이나 userData가 같아도 외부에서 가져온 그림에는 오락기 발광을 적용하지 않는다.
const atlases = new WeakSet<Texture>();

export function rememberArcadeLights(atlas: Texture): void {
  atlases.add(atlas);
}

export function isArcadeLights(texture: Texture): boolean {
  return atlases.has(texture);
}
