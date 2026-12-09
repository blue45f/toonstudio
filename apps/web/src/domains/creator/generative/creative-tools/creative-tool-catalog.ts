import type { CreativeOperation } from "./creative-provider-schema";

export type CreativeCategory = "image" | "video" | "marketing" | "camera" | "workflow";
export interface CreativeCopy { readonly ko: string; readonly en: string }
type CreativeToolAction =
  | { readonly kind: "provider"; readonly operation: CreativeOperation; readonly instruction?: string }
  | { readonly kind: "resize" }
  | { readonly kind: "link"; readonly href: string }
  | { readonly kind: "unavailable"; readonly reason: CreativeCopy };
export interface CreativeTool {
  readonly id: string; readonly category: CreativeCategory;
  readonly title: CreativeCopy; readonly description: CreativeCopy; readonly action: CreativeToolAction;
}

/** 도구 목록은 실행기·레시피·기존 작업실·미지원 기능을 구분하며 완료율을 나타내지 않는다. */
export const CREATIVE_TOOLS: readonly CreativeTool[] = [
  {"id":"smart-edit","category":"image","title":{"ko":"부분 편집","en":"Smart edit"},"description":{"ko":"칠한 영역을 원하는 모습으로 수정해요.","en":"Paint the region you want to change."},"action":{"kind":"provider","operation":"image-inpaint"}},
  {"id":"creative-upscale","category":"image","title":{"ko":"선명하게","en":"Creative upscale"},"description":{"ko":"디테일을 보강하며 이미지를 확대해요.","en":"Enlarge an image with generative detail."},"action":{"kind":"provider","operation":"image-upscale"}},
  {"id":"video-recreate","category":"video","title":{"ko":"영상 재창작","en":"Recreate video"},"description":{"ko":"참조 영상을 바탕으로 새로운 클립을 만들어요.","en":"Generate a new clip using a reference video."},"action":{"kind":"provider","operation":"video-reference","instruction":"Use the reference video for composition and motion, and apply the requested changes in a newly generated clip."}},
  {"id":"segment-edit","category":"video","title":{"ko":"영상 구간 수정","en":"Edit a segment"},"description":{"ko":"지정한 구간만 생성형으로 수정해요.","en":"Regenerate a selected time segment."},"action":{"kind":"unavailable","reason":{"ko":"구간 마스크를 받는 영상 편집 엔진이 아직 연결되지 않았어요. 일반 자르기와 이어 붙이기는 영상 편집기를 이용해 주세요.","en":"A temporal-mask editing engine is not connected. Trimming and stitching are available in the video editor."}}},
  {"id":"visual-prompt","category":"image","title":{"ko":"이미지 설명 추출","en":"Visual to prompt"},"description":{"ko":"이미지의 구도와 표현을 프롬프트로 옮겨요.","en":"Describe an image's composition and style."},"action":{"kind":"unavailable","reason":{"ko":"검증된 이미지 이해 실행기가 아직 연결되지 않았어요.","en":"A verified image-understanding executor is not connected yet."}}},
  {"id":"plugins-cli","category":"workflow","title":{"ko":"MCP·CLI 연결","en":"MCP and CLI"},"description":{"ko":"툰스튜디오 자동화 도구를 연결해요.","en":"Connect ToonStudio automation tools."},"action":{"kind":"link","href":"/studio/mcp"}},
  {"id":"video-create","category":"video","title":{"ko":"영상 만들기","en":"Create video"},"description":{"ko":"참조 자료나 시작·끝 프레임으로 생성해요.","en":"Generate with references or first and last frames."},"action":{"kind":"provider","operation":"video-reference"}},
  {"id":"video-extend","category":"video","title":{"ko":"영상 연장","en":"Extend video"},"description":{"ko":"원본 뒤에 이어지는 새 장면을 만들어요.","en":"Generate a continuation of a source clip."},"action":{"kind":"provider","operation":"video-extend"}},
  {"id":"video-reframe","category":"video","title":{"ko":"영상 화면 맞추기","en":"Reframe video"},"description":{"ko":"편집기에서 비율·여백·출력 크기를 맞춰요.","en":"Set aspect, padding and output size in the editor."},"action":{"kind":"link","href":"/studio/generate?view=media#creative-video-editor"}},
  {"id":"video-dubbing","category":"video","title":{"ko":"영상 더빙","en":"Video dubbing"},"description":{"ko":"영상과 녹음한 음성의 입 모양을 맞춰요.","en":"Synchronize a video to your recorded audio."},"action":{"kind":"provider","operation":"video-lipsync"}},
  {"id":"avatar-create","category":"video","title":{"ko":"말하는 캐릭터","en":"Create avatar"},"description":{"ko":"캐릭터 이미지와 음성으로 발화 영상을 만들어요.","en":"Animate a character image with your audio."},"action":{"kind":"provider","operation":"avatar"}},
  {"id":"image-create","category":"image","title":{"ko":"이미지 만들기","en":"Create image"},"description":{"ko":"설명을 이미지로 만들고 후보를 비교해요.","en":"Turn a prompt into images and compare variations."},"action":{"kind":"provider","operation":"image-generate"}},
  {"id":"background-remove","category":"image","title":{"ko":"배경 제거","en":"Remove background"},"description":{"ko":"피사체를 남긴 투명 이미지를 만들어요.","en":"Create a transparent cutout of the subject."},"action":{"kind":"provider","operation":"image-remove-background"}},
  {"id":"image-resize","category":"image","title":{"ko":"크기 변경","en":"Resize image"},"description":{"ko":"기기에서 크기와 여백을 바꾸고 PNG로 저장해요.","en":"Resize locally and export a PNG."},"action":{"kind":"resize"}},
  {"id":"image-expand","category":"image","title":{"ko":"이미지 확장","en":"Expand image"},"description":{"ko":"상하좌우에 새 장면을 이어 그려요.","en":"Generate content beyond the image edges."},"action":{"kind":"provider","operation":"image-expand"}},
  {"id":"layer-separate","category":"image","title":{"ko":"레이어 분리","en":"Separate layers"},"description":{"ko":"이미지를 여러 투명 레이어로 나눠요.","en":"Decompose an image into transparent layers."},"action":{"kind":"provider","operation":"image-layers"}},
  {"id":"image-recreate","category":"image","title":{"ko":"이미지 재창작","en":"Recreate image"},"description":{"ko":"여러 참조 이미지로 스타일과 구성을 바꿔요.","en":"Remix style and composition using references."},"action":{"kind":"provider","operation":"image-edit"}},
  {"id":"look-swap","category":"image","title":{"ko":"의상·스타일 변경","en":"Restyle a character"},"description":{"ko":"인물을 참조해 의상과 스타일 변경을 요청해요.","en":"Request new outfits using a character reference."},"action":{"kind":"provider","operation":"image-edit","instruction":"Image 1 defines the character identity. Preserve the face and body identity while applying the requested outfit or styling. Additional images are styling references."}},
  {"id":"image-localize","category":"image","title":{"ko":"이미지 문구 바꾸기","en":"Localize image"},"description":{"ko":"새 문구와 언어를 지정하고 결과를 검토해요.","en":"Specify replacement text and language, then review."},"action":{"kind":"provider","operation":"image-edit","instruction":"Replace the text in Image 1 with the exact wording and language supplied below. Preserve visual hierarchy, composition, subjects and brand marks. Do not invent additional copy."}},
  {"id":"listing-images","category":"marketing","title":{"ko":"상품 소개 이미지","en":"Listing images"},"description":{"ko":"상품 참조로 판매용 이미지 후보를 만들어요.","en":"Create listing-image variations from a product."},"action":{"kind":"provider","operation":"image-edit","instruction":"Create an e-commerce listing image of the exact product in Image 1. Preserve geometry, materials, color, packaging and labels. Additional images are scene references. Do not invent product claims."}},
  {"id":"short-drama","category":"marketing","title":{"ko":"짧은 드라마","en":"Short drama"},"description":{"ko":"대본 작업실에서 장면과 대사를 영상으로 이어가요.","en":"Develop scenes and dialogue in the script workspace."},"action":{"kind":"link","href":"/studio/motion-webtoon#scenario-node-studio"}},
  {"id":"product-shoot","category":"marketing","title":{"ko":"상품 촬영","en":"Product shoot"},"description":{"ko":"상품을 유지하며 배경과 조명을 바꿔요.","en":"Explore backgrounds and lighting for a product."},"action":{"kind":"provider","operation":"image-edit","instruction":"Create product photography from Image 1. Preserve product identity, proportions, branding and material. Apply only the requested scene, light and camera treatment."}},
  {"id":"product-ad","category":"marketing","title":{"ko":"상품 광고 영상","en":"Product ad"},"description":{"ko":"상품 이미지로 짧은 광고 클립을 만들어요.","en":"Create a short product-showcase clip."},"action":{"kind":"provider","operation":"video-reference","instruction":"Create a concise product showcase using the reference product. Preserve its identity and labels. Use deliberate camera motion and the requested pacing. Do not add unsupported claims or unrequested text."}},
  {"id":"poster-recreate","category":"marketing","title":{"ko":"포스터 재구성","en":"Recreate poster"},"description":{"ko":"참조 구성에 새 소재와 문구를 적용해요.","en":"Rework a poster with your assets and wording."},"action":{"kind":"provider","operation":"image-edit","instruction":"Image 1 is a layout reference. Remaining images are replacement subjects. Create a new poster with the exact supplied wording, preserving visual hierarchy and legibility."}},
  {"id":"product-swap","category":"marketing","title":{"ko":"상품 교체","en":"Product swap"},"description":{"ko":"장면과 교체할 상품을 참조로 넣어요.","en":"Provide the scene and replacement product."},"action":{"kind":"provider","operation":"image-edit","instruction":"Image 1 is the scene. Image 2 is the replacement product. Replace the scene's product with the exact product from Image 2, matching lighting and perspective. Preserve the surrounding scene as closely as possible."}},
  {"id":"camera-angles","category":"camera","title":{"ko":"시점 바꾸기","en":"Explore angles"},"description":{"ko":"참조 장면의 새로운 시점을 생성해요.","en":"Generate another viewpoint of a reference scene."},"action":{"kind":"provider","operation":"image-edit","instruction":"Generate the requested new camera view of Image 1. Keep subject identity and scene elements consistent, applying the requested viewpoint."}},
  {"id":"relight","category":"camera","title":{"ko":"조명 바꾸기","en":"Relight"},"description":{"ko":"참조 장면의 조명과 분위기를 다시 만들어요.","en":"Reimagine lighting and mood in a scene."},"action":{"kind":"provider","operation":"image-edit","instruction":"Relight Image 1 using the lighting direction, color and mood supplied below. Preserve subject identity, composition and geometry. Change lighting rather than redesigning the scene."}},
  {"id":"panorama","category":"camera","title":{"ko":"파노라마","en":"Panorama"},"description":{"ko":"회전하며 볼 수 있는 전방위 장면을 만들어요.","en":"Create a scene for panoramic viewing."},"action":{"kind":"unavailable","reason":{"ko":"전방위 출력의 연속성과 이음새를 검증하는 생성 엔진이 아직 연결되지 않았어요.","en":"A generator with validated panoramic continuity is not connected yet."}}},
  {"id":"director-console","category":"camera","title":{"ko":"3D 연출","en":"3D direction"},"description":{"ko":"3D 구도를 잡아 생성용 이미지로 준비해요.","en":"Prepare a 3D camera composition as a reference."},"action":{"kind":"link","href":"/studio/generate?view=media&mode=render-to-2d"}},
  {"id":"motion-capture","category":"camera","title":{"ko":"동작 캡처","en":"Motion capture"},"description":{"ko":"포즈 작업실의 캐릭터 동작 도구로 이동해요.","en":"Open character motion tools in the pose workspace."},"action":{"kind":"link","href":"/studio/poser"}},
  {"id":"clay-renderer","category":"camera","title":{"ko":"클레이 렌더","en":"Clay render"},"description":{"ko":"단순한 3D 렌더 영상을 참조로 사용해요.","en":"Use simplified 3D renders as motion references."},"action":{"kind":"unavailable","reason":{"ko":"클레이 영상 렌더와 외부 DCC 플러그인은 아직 연결되지 않았어요. 이미 만든 렌더 영상은 영상 만들기의 참조로 넣을 수 있어요.","en":"Clay rendering and external DCC plugins are not connected. Existing renders can be used as video references."}}},
];

export const CREATIVE_CATEGORIES: readonly { readonly id: CreativeCategory | "all"; readonly title: CreativeCopy }[] = [
  { id: "all", title: { ko: "전체", en: "All" } },
  { id: "image", title: { ko: "이미지", en: "Image" } },
  { id: "video", title: { ko: "영상", en: "Video" } },
  { id: "marketing", title: { ko: "홍보", en: "Marketing" } },
  { id: "camera", title: { ko: "시점·동작", en: "Camera and motion" } },
  { id: "workflow", title: { ko: "연결", en: "Workflow" } },
];
export function creativeTool(id: string): CreativeTool {
  const tool = CREATIVE_TOOLS.find((entry) => entry.id === id);
  if (!tool) throw new RangeError("알 수 없는 제작 도구입니다.");
  return tool;
}
export function creativeToolPrompt(tool: CreativeTool, prompt: string): string {
  const instruction = tool.action.kind === "provider" ? tool.action.instruction : undefined;
  return instruction ? instruction + "\n\n" + prompt.trim() : prompt.trim();
}
