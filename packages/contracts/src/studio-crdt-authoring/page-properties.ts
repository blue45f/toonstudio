/** 함께 편집하는 사람에게 보내는 페이지의 칸. 웹이 적는 칸, 서버가 받는 칸, 받은 기록을 원고에 합칠 때 지울 수 있는 칸이 모두 이 목록이다. */

/** 기록마다 늘 있어서 지울 수 없는 칸. */
export const STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES = ["bg", "bgGrad", "canvasH"] as const;

/** 없을 수 있는 칸. 없으면 기본값이고, 기본값으로 되돌리면 지웠다고 적는다. */
export const STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES = [
  "canvasW", "name", "note", "hideMaster", "shotType", "cameraAngle",
  "drawingAssist", "drawingPractice", "paperSurface", "paperGrainVisible", "guideColor", "guideLattice", "guideAxis", "printFrames", "layerComps", "colorProof", "grade",
] as const;
