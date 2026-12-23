/**
 * 화면에 그려 둔 원고에서 문서만 떠낸다.
 *
 * 무대에는 문서 말고도 선택 장식, 격자, 도구 초안이 함께 놓인다. 문서는 이름을 붙인 그룹 하나에 모여 있고, 종이는 그 아래 레이어에 있다.
 */
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";

/** 가리고 되돌릴 노드. Konva의 노드와, 스포이드가 쓰는 화면 모양이 모두 맞는다. */
interface StageNode {
  getAttr(name: string): unknown;
  setAttr(name: string, value: unknown): unknown;
  visible(value: boolean): unknown;
  isVisible(): boolean;
  getClassName(): string;
  getParent(): StageNode | null;
  getLayer(): StageLayer | null;
}
interface StageLayer extends StageNode {
  getChildren(): readonly StageNode[];
}
interface DocumentStage {
  findOne(selector: string): StageNode | undefined;
  getLayers(): readonly StageLayer[];
  draw(): unknown;
}

/** 종이가 놓인 레이어와, 문서를 담은 그룹과 그 레이어. */
export interface StudioStageDocument {
  readonly background: StageLayer;
  readonly artwork: StageLayer;
  readonly group: StageNode;
}

/** 무대에서 문서를 찾는다. GPU 화면이 문서를 맡는 동안처럼 문서가 무대에 온전히 놓여 있지 않으면 null이다. */
export function findStudioStageDocument(stage: DocumentStage): StudioStageDocument | null {
  const group = stage.findOne(`.${STUDIO_KONVA_DOCUMENT_SHADOW_NAME}`);
  const background = stage.findOne(".bg")?.getLayer();
  const artwork = group?.getLayer();
  const layers = stage.getLayers();
  if (!group || !background || !artwork || background === artwork || !group.isVisible()
    || !background.isVisible() || group.getClassName() !== "Group" || group.getParent() !== artwork
    || layers.indexOf(background) < 0 || layers.indexOf(artwork) <= layers.indexOf(background)) return null;
  return { background, artwork, group };
}

/** 문서만 남기고 가린 동안 `read`를 부르고, 정확히 가리기 전으로 되돌린다. `paper`가 거짓이면 종이도 가린다. */
export function readStudioStageDocumentOnly<Result>(
  stage: DocumentStage, { background, artwork, group }: StudioStageDocument, { paper }: { readonly paper: boolean }, read: () => Result,
): Result {
  const others = [
    ...stage.getLayers().filter((layer) => layer !== background && layer !== artwork),
    ...artwork.getChildren().filter((child) => child !== group),
    ...(paper ? [] : [".bg", ".paper-grain"].flatMap((selector) => stage.findOne(selector) ?? [])),
  ];
  const hidden: { readonly node: StageNode; readonly value: unknown }[] = [];
  try {
    for (const node of others) {
      hidden.push({ node, value: node.getAttr("visible") });
      node.visible(false);
    }
    return read();
  } finally {
    try {
      for (const { node, value } of hidden) node.setAttr("visible", value);
    } finally {
      stage.draw();
    }
  }
}
