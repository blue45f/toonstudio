export const groups = [
  ["story", "아이디어", "Ideas"], ["write", "집필", "Writing"], ["character", "인물", "Cast"],
  ["panel", "컷·페이지", "Panels"], ["place", "배경", "Places"], ["finish", "후반 작업", "Finish"],
] as const;
type Group = typeof groups[number][0];
export type Engine = "writing" | "generate" | "edit" | "tone" | "lettering" | "collage" | "page" | "pose" | "layers" | "video" | "inpaint";
export interface ComicTool {
  id: string; group: Group; ko: string; en: string; engine: Engine; instruction: string;
}
const tool = (group:Group,engine:Engine,id:string,ko:string,en:string,instruction=""):ComicTool =>
  ({ group, engine, id, ko, en, instruction });
const portrait = (suffix:string,ko:string,en:string) => tool("character","generate","character-portrait"+suffix,ko,en,
  "Draw one original full-body character, feet visible, neutral plain backdrop, consistent identifying details. "+en);
const color = (suffix:string,ko:string,en:string) => tool("panel","edit","line-art-coloring"+suffix,ko,en,
  "Keep ink and negative space intact. Apply "+en+" to the supplied line art.");
const place = (suffix:string,ko:string,en:string) => tool("place","generate","manga-background"+suffix,ko,en,
  "Draw a detailed, unoccupied comic setting with coherent perspective and no captions, labels or logos. Setting: "+en);
const outfit = (suffix:string,ko:string,en:string) => tool("character","edit","character-outfit"+suffix,ko,en,
  "Change only the clothing. Preserve face, hair, silhouette, pose and surroundings. Wardrobe: "+en);
const photo = (suffix:string,ko:string,en:string) => tool("finish","edit","photo-to-comic"+suffix,ko,en,
  "Redraw the supplied photograph preserving identity, light, perspective and staging. "+en);

export const comicTools: readonly ComicTool[] = [
  tool("story","writing","story-idea-generator","이야기 시작","Story seed","story-idea"),
  ...[["random","무작위","Random"],["romance","로맨스","Romance"],["isekai","이세계","Other world"],
    ["horror","공포","Horror"],["school-life","학교생활","School life"],["plot-twist","반전","Twist"]].map(([id,ko,en])=>
      tool("story","writing",id+"-story-ideas",ko+" 아이디어",en+" ideas",id+"-story-idea")),
  tool("write","writing","manga-idea-generator","만화 기획","Comic concepts","comic-concept"),
  tool("write","writing","comic-story-generator","스토리 바이블","Story bible","comic-story-bible"),
  tool("write","writing","comic-prompt-generator","그림 지시문","Visual directions","comic-visual-prompt"),
  portrait("","캐릭터 전신","Full body"),portrait("-anime","애니메이션 전신","Anime character"),
  portrait("-realistic","사실적 전신","Realistic comic portrait"),portrait("-chibi","꼬마 캐릭터","Chibi portrait"),
  tool("character","edit","character-background","인물 배경 교체","Change background","Replace the background around the subject while preserving silhouette, expression and clothing."),
  tool("character","edit","camera-angle","카메라 시점","Camera angle","Restage this scene from the chosen camera angle. Keep identity, lighting and spatial relationships."),
  tool("character","writing","character-cast-from-sentence","등장인물 추출","Extract cast","comic-cast-extraction"),
  tool("character","edit","character-expression","표정 바꾸기","Expression","Change the facial expression only, preserving character design and framing."),
  tool("character","pose","character-pose","포즈 조절","Pose guide","Match the supplied joint guide. Preserve face, clothing and body proportions."),
  tool("character","pose","character-pose-action","동작 포즈","Action pose","Create a dynamic action pose following the supplied skeleton and the original character design."),
  outfit("","의상 바꾸기","Custom outfit"),outfit("-school-uniform","교복","School uniform"),outfit("-fantasy-armor","판타지 갑옷","Fantasy armor"),
  tool("panel","edit","line-art-extract","스케치 정리","Clean line art","Extract clean black ink on white. Preserve anatomy and composition. Remove construction lines."),
  color("","선화 채색","Comic colors"),color("-anime","셀 채색","Cel shading"),color("-manga","평면 채색","Flat color"),color("-webtoon","웹툰 채색","Webtoon color"),
  tool("panel","collage","canvas-cutter","컷 나누기·콜라주","Panel collage"),
  tool("panel","page","quick-comic-generator","한 페이지 만화","One-page comic","Follow the numbered frames and panel descriptions in order. Keep gutters empty."),
  tool("panel","page","sketch-edit","스케치로 페이지 제작","Sketch to page","Use the drawn page as a layout guide. Match frame boundaries, pacing and numbers. Remove guide marks."),
  tool("panel","lettering","comic-speech-bubble","말풍선·효과음","Lettering"),
  tool("panel","lettering","comic-speech-bubble-manga","만화 말풍선","Manga balloons"),
  tool("panel","lettering","comic-speech-bubble-webtoon","웹툰 말풍선","Webtoon balloons"),
  tool("panel","lettering","comic-speech-bubble-sfx","효과음","Sound effects"),
  tool("panel","edit","cinematic-crime-style","네온 영화풍","Neon cinema","Restyle the scene with bold ink contours, dramatic neon lighting and poster-like color blocks."),
  tool("panel","edit","comic-style-transfer","만화 화풍 변환","Restyle comic","Restyle ink and coloring without changing dialogue, lettering, panel order or plot."),
  tool("panel","tone","screentone","스크린톤","Screentone","Apply monochrome screentone to shadows and materials. Keep ink and highlights intact."),
  tool("place","edit","street-view-comic","장소 사진을 배경으로","Location photo","Redraw location as a comic background. Keep architecture, perspective and street layout."),
  place("","만화 배경","Custom environment"),place("-classroom","교실","Classroom"),place("-city-street","도시 거리","City street"),
  place("-fantasy-castle","성 내부","Castle interior"),place("-cafe","카페","Cafe"),place("-corridor","학교 복도","School corridor"),place("-factory","폐공장","Abandoned factory"),
  tool("finish","inpaint","infinite-canvas","선택 영역 수정","Repair region"),
  tool("finish","video","image-to-video","컷 영상","Panel video"),
  photo("","사진을 만화로","Comic"),photo("-anime","사진을 애니메이션으로","Anime"),photo("-webtoon","사진을 웹툰으로","Webtoon"),
  tool("finish","edit","comic-translator","만화 번역","Translate page","Translate dialogue and captions into the target language. Replace only lettering, preserving bubble shape, reading order and artwork."),
  tool("finish","generate","manga-cover","만화 표지","Comic cover","Create a striking original cover composition with negative space for the title. Do not draw letters."),
  tool("finish","layers","image-layer-split","이미지 레이어 분리","Separate layers"),
];
