import { sceneMedia } from "./scene/scene-media";
import type { SceneId } from "./scene/scene-media";

/** 표지가 없는 작품에 걸 이야기 장면. 순서를 바꾸면 작품마다 그림이 바뀌니 뒤에만 더한다. */
const COVER_SCENES: readonly SceneId[] = [
  "courier", "chase", "sunset", "harbor", "dusk", "lost", "map", "scroll", "alive", "beast",
  "film", "leap", "story", "draw", "desk", "moon", "sky", "storm", "door", "summit",
];

/** 작품 열쇠(id → slug → 제목)를 고르게 나눠 늘 같은 장면을 돌려준다. */
export function coverSceneFor(seed: string): SceneId {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return COVER_SCENES[hash % COVER_SCENES.length] ?? "courier";
}

/** 빈 표지 대신 까는 장면 한 장. 이름은 곁의 제목이 맡으니 화면 읽기에서는 건너뛴다. */
export function SceneCoverArt({ seed, className }: { readonly seed: string; readonly className?: string }) {
  const scene = coverSceneFor(seed);
  const picture = sceneMedia(scene).wide;
  return (
    <img
      src={picture.small ?? picture.src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      draggable={false}
      data-cover-fallback="true"
      data-cover-scene={scene}
      width={picture.width}
      height={picture.height}
      className={className ?? "pointer-events-none absolute inset-0 size-full object-cover"}
      style={{ objectPosition: picture.focus ?? "50% 50%" }}
    />
  );
}
