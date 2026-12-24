import type Konva from "konva";

/**
 * 묶음에 화면용으로 줄여 그리는 큰 그림(`render/studio-screen-picture`)이 들었는지.
 *
 * 화면용으로 만든 캐시에는 그런 그림이 줄인 채로 담긴다. 화면에서는 가릴 수 없지만, 그대로 떠내면 가는 선과 망점이 뭉개진다.
 */
export const hasStudioReducedPicture = (group: Konva.Group): boolean =>
  group.findOne((node: Konva.Node) => node.getAttr("studioScreenPicture") !== undefined) !== undefined;
