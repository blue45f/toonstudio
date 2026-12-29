import { AnimationClip, DirectionalLight, Group, NumberKeyframeTrack, Object3D, PerspectiveCamera } from "three";
import { expect, it } from "vitest";

import { detachScenePresentation, markScenePresentation } from "./studio-bg3d-scene-glb-presentation";

function sceneFile() {
  const root = new Group();
  root.userData.toonstudioSceneExport = {
    format: "toonstudio.bg3d-scene-glb", version: 1, units: "meters", upAxis: "Y", geometryScope: "effectively-visible",
  };
  const subject = new Object3D();
  subject.userData.toonstudioSceneNode = { id: "desk", kind: "model" };
  const camera = new PerspectiveCamera(), key = new DirectionalLight(), fill = new DirectionalLight();
  markScenePresentation(camera, "camera");
  camera.name = "ToonStudio Scene Camera";
  for (const [lamp, role] of [[key, "key"], [fill, "fill"]] as const) {
    markScenePresentation(lamp, role);
    lamp.name = role === "key" ? "ToonStudio 주광" : "ToonStudio 보조광";
    lamp.target.position.set(0, 0, -1);
    lamp.add(lamp.target, lamp.target.clone());
  }
  root.add(subject, camera, key, fill);
  return { root, subject, camera, key, fill };
}

const track = (name: string) => new AnimationClip("밝기", 1, [
  new NumberKeyframeTrack(name + ".intensity", [0, 1], [0.1, 0.5]),
]);

it.each(["일반 파일", "이름만 같음", "조명 순서", "자식 물체", "목표점", "카메라 소품", "사용자 애니메이션", "다른 물체"])(
  "앱에서 만든 촬영용 노드를 확인할 수 없으면 전체를 유지한다 · %s", variation => {
    const { root, subject, camera, key, fill } = sceneFile();
    const clips: AnimationClip[] = [];
    if (variation === "일반 파일") root.userData = {};
    if (variation === "이름만 같음") camera.userData = key.userData = fill.userData = {};
    if (variation === "조명 순서") root.add(key);
    if (variation === "자식 물체") key.target.add(new Object3D());
    if (variation === "목표점") fill.target.position.x = 0.5;
    if (variation === "카메라 소품") camera.add(new Object3D());
    if (variation === "사용자 애니메이션") clips.push(track(key.uuid));
    if (variation === "다른 물체") subject.userData = {};
    const before = root.children.slice();
    detachScenePresentation(root, clips);
    expect(root.children).toEqual(before);
  },
);

it("현재 촬영 장비만 한 번 분리하고 모델 안의 카메라와 조명·재질 경로를 보존한다", () => {
  const { root, subject, key, camera } = sceneFile();
  const lens = camera.clone(), lamp = key.clone();
  subject.add(lens, lamp);
  detachScenePresentation(root, [track(lamp.uuid)]);
  detachScenePresentation(root, []);
  expect(root.children).toEqual([subject]);
  expect(subject.children).toEqual([lens, lamp]);
});
