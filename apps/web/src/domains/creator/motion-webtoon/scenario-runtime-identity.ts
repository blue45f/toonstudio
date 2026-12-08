import type {
  ScenarioContiCutNode,
  ScenarioDirectorShotNode,
  ScenarioNodeGraphDocument,
  ScenarioSceneNode,
  ShotRetakeVersion,
} from "@toonstudio/contracts/scenario-node-pipeline";

function visualContext(
  graph: ScenarioNodeGraphDocument,
  scene: ScenarioSceneNode
) {
  return {
    projectId: graph.projectId,
    genre: graph.genre,
    worldSetting: graph.worldSetting,
    scene: {
      id: scene.id,
      title: scene.title,
      timeOfDay: scene.timeOfDay,
      mood: scene.mood,
      actionLines: scene.actionLines,
      dialogues: scene.dialogues,
    },
    characters: graph.characters.filter((character) =>
      scene.characterIds.includes(character.id)
    ),
    location: graph.locations.find(
      (location) => location.id === scene.locationId
    ),
  };
}

/** 선택한 씬과 그 씬이 참조하는 연출 맥락이 달라지면 늦은 본문을 자동 적용하지 않는다. */
export function scenarioSceneInputFingerprint(
  graph: ScenarioNodeGraphDocument,
  scene: ScenarioSceneNode
): string {
  return JSON.stringify({ ...visualContext(graph, scene), scene });
}

/** 본문 편집이나 다른 테이크 선택은 이미 생성한 동일 콘티 이미지를 버리지 않는다. */
export function scenarioCutInputFingerprint(
  graph: ScenarioNodeGraphDocument,
  scene: ScenarioSceneNode,
  cut: ScenarioContiCutNode
): string {
  return JSON.stringify({ ...visualContext(graph, scene), cut });
}

/** 채택·탐색 상태와 별개로 실제 생성 입력이 같은 테이크끼리 비교할 수 있다. */
export function scenarioShotInputFingerprint(
  graph: ScenarioNodeGraphDocument,
  scene: ScenarioSceneNode,
  shot: ScenarioDirectorShotNode,
  take: ShotRetakeVersion
): string {
  return JSON.stringify({
    ...visualContext(graph, scene),
    shotId: shot.id,
    cut: scene.cuts.find((cut) => cut.id === shot.cutId),
    generationMode: shot.generationMode,
    take: {
      versionIndex: take.versionIndex,
      seed: take.seed,
      videoPrompt: take.videoPrompt,
      cameraMotion: take.cameraMotion,
      durationSec: take.durationSec,
    },
  });
}
