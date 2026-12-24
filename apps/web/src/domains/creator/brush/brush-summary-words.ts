/**
 * 브러시 요약에 나오는 낱말의 영어 짝. 촉·질감·필압 이름은 렌더러 표가 한국어로만 갖고 있어서, 저장하거나
 * 비교하는 값은 그대로 두고 보여 줄 때만 옮긴다.
 */
const WORDS_EN: Readonly<Record<string, string>> = {
  // 재료
  "펜·잉크": "Pen and ink", "연필·흑연": "Pencil", 마커: "Marker", "수채·수묵": "Watercolor and ink wash", "유화·아크릴": "Oil and acrylic",
  에어브러시: "Airbrush", "목탄·파스텔": "Charcoal and pastel", 질감: "Texture", "망점·해칭": "Dots and hatching", "빛·효과": "Light and effects", 지우개: "Eraser",
  // 촉
  "납작 촉": "Flat tip", "부드러운 촉": "Soft tip", "질감 촉": "Textured tip", "입자 촉": "Particle tip", "톤 촉": "Tone tip", "유화 촉": "Oil tip", "발광 촉": "Glowing tip",
  "건식 촉": "Dry tip", "원형 촉": "Round tip", "필압 원형 촉": "Round pressure tip", "치즐 촉": "Chisel tip", "사각 촉": "Square tip", "방향성 리본 촉": "Ribbon tip",
  "확산 촉": "Spreading tip", "소프트 입자 촉": "Soft particle tip", "플레이크 촉": "Flake tip", "하드 촉": "Hard tip", "스펀지 촉": "Sponge tip", "강모 촉": "Bristle tip",
  "그레인 촉": "Grain tip", "반짝임 입자 촉": "Glitter tip", "망점 촉": "Dot tone tip", "잉크 스탬프 촉": "Ink stamp tip", "에어브러시 스탬프 촉": "Airbrush stamp tip",
  "연필 스탬프 촉": "Pencil stamp tip", "웻 엣지 스탬프 촉": "Wet edge stamp tip",
  // 표면
  매끈: "Smooth", "소프트 그라데이션": "Soft gradient", "웻 엣지": "Wet edge", "절차형 그레인": "Grain", "절차형 강모": "Bristles", "결정적 반짝임": "Glitter",
  "문서 고정 망점": "Dots fixed to the page", "알파 질감": "Texture image",
  // 반응
  "필압 추종": "Follows pressure", "필압·유량": "Pressure and flow", "기울기·필압": "Tilt and pressure", "윤곽 필압": "Outline pressure", "고정 경로": "Fixed path",
  "시드 입자": "Scattered particles", "리본 필압": "Ribbon pressure", "수채 필압": "Watercolor pressure", "강모 필압": "Bristle pressure", "다중 매핑": "Several inputs",
  "그레인·지터": "Grain and jitter", "파스텔 필압": "Pastel pressure", "문서 고정 격자": "Grid fixed to the page",
  // 하는 일
  선화: "Line art", "번짐·수채": "Bleed and watercolor", "에어·분사": "Air and spray", "건식 매체": "Dry media", 페인트: "Paint", "특수 브러시": "Special brush", "수채 번짐": "Watercolor bleed",
  "크기, 농도, 색으로 선을 조절해요. 다른 선 브러시와 조작이 같아요.": "Set the line with size, opacity, and color, like any other line brush.",
  "크기, 농도, 색은 다른 브러시와 같고, 종이에 번지는 표현만 더해져요.": "Size, opacity, and color work as usual, plus the paint bleeds into the paper.",
  "크기와 농도로 연하게 쌓아요. 선 브러시와 같은 색, 크기 칩을 써요.": "Builds up softly with size and opacity. It uses the same color and size chips as line brushes.",
  "연필과 목탄 질감이에요. 크기, 농도, 색 조작은 선화와 같아요.": "Pencil and charcoal texture. Size, opacity, and color work like a line brush.",
  "면과 붓 표현이에요. 크기, 농도, 색은 하단이나 속성 패널에서 함께 맞춰요.": "For areas and brushwork. Set size, opacity, and color below or in Properties.",
  "마커와 형광 표현이에요. 크기, 농도, 색을 다루는 방법은 다른 그리기 도구와 같아요.": "Marker and highlighter looks. Size, opacity, and color work like other drawing tools.",
  "입자, 톤 같은 특수 표현이에요. 크기, 농도, 색을 다루는 방법은 다른 브러시와 같아요.": "Special looks such as particles and tones. Size, opacity, and color work like other brushes.",
  // 손떨림 보정
  "고정 주기": "Steady", "속도 적응": "Adapts to speed", "정밀 추적": "Precise", "무게 추": "Weighted",
};

export function brushSummaryWord(bt: (ko: string, en: string) => string, word: string): string {
  return bt(word, WORDS_EN[word] ?? word);
}
