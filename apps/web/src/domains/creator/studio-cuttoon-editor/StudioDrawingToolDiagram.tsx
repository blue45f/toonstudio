import { StudioToolArtwork, type StudioArtworkTool } from "../tool-artwork/StudioToolArtwork";

/** 원고 명령과 분류의 그림을 도구 막대와 같은 이름으로 연결한다. */
const artwork: Readonly<Record<string, StudioArtworkTool>> = {
  brush: "brush", fill: "fill", shape: "shapes", layers: "layers", bubble: "bubble", cut: "frame", assets: "references",
  document: "projects", drawing: "drawingDesk", output: "manuscript", workspace: "tools",
};

export function StudioDrawingToolDiagram({ tool }: { readonly tool: string }) {
  return <span className="studio-drawing-tool-diagram" data-studio-tool-diagram={tool} aria-hidden="true">
    <StudioToolArtwork tool={artwork[tool] ?? "tools"} />
  </span>;
}
