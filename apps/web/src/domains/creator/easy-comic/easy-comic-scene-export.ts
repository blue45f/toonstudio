import { getEasyComicFormat, type EasyComicProject } from "./easy-comic-catalog";
import { renderComicPanelSvg } from "./easy-comic-svg-renderer";

/** 대사·캡션·효과음은 편집 가능한 원본에 남기고 장면의 그림만 작화 원고에 보낸다. */
export async function renderEasyComicScenePng(project: EasyComicProject, panelId: string,
  assetDataUrls: Readonly<Record<string, string>> = {}): Promise<Blob> {
  const index = project.panels.findIndex((panel) => panel.id === panelId);
  const panel = project.panels[index];
  if (!panel) throw new Error("작화로 보낼 컷을 찾을 수 없어요.");
  const format = getEasyComicFormat(project.formatId);
  const svg = renderComicPanelSvg(panel, project.characters, project.formatId, index + 1, { assetDataUrls, sceneOnly: true });
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("컷의 장면 그림을 만들지 못했어요.")); image.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = format.panelWidth; canvas.height = format.panelHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이 브라우저에서 장면 그림을 만들 수 없어요.");
    context.drawImage(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("컷 PNG 저장에 실패했어요.")), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}
