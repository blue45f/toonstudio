/**
 * 필터 이름·설명과 조절값 이름의 영어 짝. 한국어는 필터 목록과 각 조절 표에서 온다.
 *
 * 필터 대화상자의 종류와 스마트 필터의 엔진은 이름이 다를 때가 있어 둘 다 여기서 찾는다. 대화상자 종류의
 * 영어 이름은 위쪽 «필터» 메뉴가 쓰는 이름과 같아야 하고, 시험이 메뉴 사전과 견준다.
 */
type Bilingual = (ko: string, en: string) => string;

const FILTERS_EN: Readonly<Record<string, readonly [title: string, description: string]>> = {
  "gaussian-blur": ["Gaussian blur", "Spreads pixels evenly to soften backgrounds and shadows."],
  "motion-blur": ["Motion blur", "Streaks the picture at an angle for speed and movement."],
  "spin-blur": ["Spin blur", "Streaks in circles around the center, for spinning, impact, or dizziness."],
  "radial-blur": ["Radial blur", "Streaks in circles around the center, for spinning, impact, or dizziness."],
  "zoom-blur": ["Zoom blur", "Streaks out from the center, for a rush or a strong focus."],
  "lens-blur": ["Lens blur", "Makes bokeh and soft depth, like a photo lens."],
  "field-iris-blur": ["Field / iris blur", "Keeps a round area in focus and gradually blurs everything outside it."],
  "tilt-shift-blur": ["Tilt-shift blur", "Blurs outside a band you can turn, for a miniature look or stronger depth."],
  "selective-gaussian-blur": ["Selective Gaussian blur", "Smooths small bumps and noise in flat areas and protects color edges."],
  "tileable-blur": ["Tileable blur", "Blurs across opposite edges so backgrounds and patterns repeat without a seam."],
  blur: ["Quick blur", "Adds a light box blur quickly."],
  curves: ["Curves", "Shapes light, dark, and contrast with tone curve presets."],
  "color-curves": ["Color curves", "Shapes light, dark, and contrast with tone curves."],
  levels: ["Levels", "Sets the range of light and dark with black points, white points, and gamma."],
  "brightness-contrast": ["Brightness / Contrast", "Adjusts overall brightness and contrast together."],
  "shadow-highlight": ["Shadows / Highlights", "Lifts dark areas, brings back blown-out light ones, and refines midtone contrast."],
  exposure: ["Exposure / Gamma / Offset", "Adjusts exposure in stops, midtone gamma, and offset together."],
  posterize: ["Posterize", "Limits the number of tones, for flat areas like cel shading or posters."],
  solarize: ["Solarize", "Partly inverts bright areas for a surreal film look."],
  "hue-saturation": ["Hue / Saturation", "Shifts the hue and adjusts how vivid colors are."],
  "hue-saturation-brightness": ["Hue / Saturation / Brightness", "Shifts the hue and adjusts how vivid and bright colors are."],
  "color-balance": ["Color balance", "Tints shadows, midtones, and highlights with presets."],
  "channel-mixer": ["Channel mixer", "Mixes the red, green, and blue channels for black-and-white or special color looks."],
  "gradient-map": ["Gradient map", "Maps light and dark onto a gradient for one consistent color mood."],
  grayscale: ["Grayscale", "Removes color and leaves neutral light and dark."],
  sepia: ["Sepia", "Brown tones like an old photo, for flashbacks and past scenes."],
  duotone: ["Sepia / Duotone", "Maps dark and light areas onto two colors for one unified look."],
  "chromatic-aberration": ["Chromatic aberration", "Shifts red and blue apart, for a lens-like fringe and a sense of speed."],
  "color-to-alpha": ["Color to alpha", "Makes white paper, off-white scans, or chroma-key backgrounds transparent without halos."],
  sharpen: ["Sharpen", "Raises contrast around outlines for quick, crisp edges."],
  "smart-sharpen": ["Smart sharpen", "Sharpens real edges and holds back noise in flat areas."],
  "median-despeckle": ["Remove specks", "Clears small specks and keeps edges."],
  "high-pass": ["High pass", "Separates outlines and fine texture onto neutral gray."],
  "unsharp-mask": ["Unsharp mask", "Sharpens precisely with amount, radius, and threshold while holding back noise."],
  morphology: ["Dilate / Erode", "Grows light areas or dark lines, to refine line width and mask edges."],
  "ink-threshold": ["Threshold", "Splits the picture into pure black and pure white to clean up scanned line art."],
  threshold: ["Threshold", "Splits the picture into pure black and pure white to clean up scanned line art."],
  "line-extraction": ["Extract line art", "Pulls clean black-and-white outlines from light and dark edges."],
  "line-cleanup": ["Line art cleanup", "Turns a faint sketch into crisp ink with grayscale, auto contrast, and sharpening in one go."],
  "screentone-removal": ["Screentone removal", "Reduces screentone dots and scan patterns and protects ink lines and silhouettes."],
  "jpeg-artifact-reduction": ["JPEG artifact reduction", "Softens blocks and ringing from JPEG compression and keeps strong lines and transparency."],
  "edge-aware-denoise": ["Edge-aware denoise", "Cuts noise in flat areas and keeps lines and color edges."],
  "dust-scratches": ["Dust and scratches", "Repairs only stray dust and scratches from nearby pixels and keeps your lines."],
  "difference-of-gaussians": ["Difference of Gaussians", "Pulls clean black lines from photos and 3D renders."],
  "edge-detect": ["Find edges", "Finds outlines where brightness changes and shows them in soft tones."],
  emboss: ["Emboss", "Looks pressed into paper, with raised edges on neutral gray."],
  "custom-convolution": ["Custom 3×3 filter", "Set the numbers in a 3×3 grid yourself to sharpen, emboss, or outline."],
  invert: ["Invert", "Inverts colors, for negatives or for checking masks."],
  offset: ["Pixel offset", "Moves the image and fills the gap with transparency, a repeat, or stretched edges."],
  pixelate: ["Mosaic / Pixelate", "Turns the picture into big pixel blocks, for censoring or a retro look."],
  mosaic: ["Mosaic / Pixelate", "Turns the picture into big pixel blocks, for censoring or a retro look."],
  noise: ["Noise", "Adds fine random grain, like film."],
  "noise-add": ["Add noise", "Adds fine random grain, like film."],
  clouds: ["Cloud texture", "Blends in natural clouds, fog, or paper stains."],
  screentone: ["Black-and-white screentone", "Turns tones into black dots, for a black-and-white manga look."],
  "color-halftone": ["Color halftone", "Layers rotated CMYK dots, for a comic print or newspaper look."],
  "oil-paint": ["Oil paint", "Flattens areas into their main colors, for a thick paint texture."],
  "surface-blur": ["Surface blur", "Smooths small blemishes and keeps strong edges."],
  "crystal-mosaic": ["Crystal mosaic", "Breaks colors into facets, like cut crystal."],
  "pencil-sketch": ["Pencil sketch", "Draws dark pencil lines on blank paper, like a first draft."],
  crosshatch: ["Crosshatch", "Layers hatching in two directions by tone, like a pen drawing."],
  "ordered-dither": ["Ordered dither", "Turns tones into a fixed pattern of black and white dots, for a retro print look."],
  "glowing-edges": ["Glowing edges", "Finds color edges and makes only the bright lines glow, like neon."],
  cutout: ["Paper cutout", "Simplifies colors into smooth layers, like stacked colored paper."],
  "retro-film": ["Retro film", "Combines sepia, gentle grain, a light fade, and color fringing."],
  watercolor: ["Watercolor", "Adds spreading pigment, soft edges, paper fibers, and granulation."],
  "diffuse-glow": ["Diffuse glow", "Adds a soft glow around light areas and fine grain, for a dreamy tone."],
  "wave-warp": ["Wave warp", "Ripples the picture with waves, for water or heat haze."],
  "ripple-warp": ["Ripple warp", "Spreads rings from a center, for water impacts or energy waves."],
  fisheye: ["Fisheye", "Bulges or pinches the center, like a fisheye lens."],
  twirl: ["Twirl", "Twists the picture around its center, for whirlpools and magic."],
  "pinch-bloat": ["Pinch / bloat", "Gently shrinks or swells the center, to exaggerate faces and shapes."],
  "lens-distortion": ["Lens distortion", "Adjusts barrel and pincushion distortion and zoom, to shape camera depth."],
  "film-grain-pro": ["Cinema film grain", "Adds natural grain that follows the midtones, like scanned film."],
  "salt-pepper": ["Salt and pepper noise", "Scatters black and white dots, like signal errors or dust."],
  "rgb-noise": ["RGB channel noise", "Shakes each color channel separately, like a digital sensor or VHS."],
  "perlin-texture": ["Fractal value texture", "Layers soft grains into natural fog, stone, or paper."],
  pointillize: ["Pointillize", "Dabs round color dots over white paper, like a pointillist painting."],
  "stained-glass": ["Stained glass", "Turns the picture into pieces of glass with dark lead lines."],
  "poster-edges": ["Poster edges", "Reduces colors and darkens edges, for a bold graphic look."],
  photocopy: ["Photocopy", "Clumped ink and white gaps, like a photocopier."],
  "normal-map": ["Normal map", "Turns brightness slopes into surface directions for 3D lighting."],
  "polar-coordinates": ["Polar coordinates", "Bends the picture into or out of a circle, for panoramas and kaleidoscopes."],
  "god-rays": ["God rays", "Adds warm shafts of light that cut across the scene from a light source."],
  "flow-based-abstraction": ["Illustration style (ETF abstraction)", "Blends color areas along the lines, to turn a photo into an illustrated background."],
  "pencil-art": ["Pencil art (hatching sketch)", "Builds a pencil drawing from outlines and layered hatching."],
  smoothing: ["Smoothing (soften jaggies)", "Softens stair-stepped diagonals and corners."],
  "sharp-strong": ["Sharpen more", "Strongly sharpens fine detail and line edges in every direction."],
  "sphere-warp": ["Spherize", "Bends the center in or out, like a glass ball."],
  "zigzag-warp": ["Zigzag ripple", "Spreads sharp rings from the center, for ripples or shock waves."],
  "panorama-warp": ["Panorama distortion", "Wraps the picture onto a wide panorama and curves its edges."],
  "line-width-correct": ["Adjust line width", "Thickens or thins dark lines by the radius you set, for print or effect."],
  "film-camera-style": ["Film camera", "Adds amber highlights, cyan shadows, faded blacks, and grain, like analog film."],
  glitch: ["Glitch", "Shifts strips sideways and splits the colors, like a digital error."],
  scanline: ["Scanline (CRT)", "Adds scan lines and screen shading, like an old TV."],
  vignette: ["Vignette", "Softly darkens the edges to hold the eye in the middle."],
  "lens-flare": ["Lens flare", "Adds a light source and lens reflections, for backlit scenes."],
  "filter-gallery": ["Filter Gallery", "Stacks several effects and previews them together."],
};

const PARAMS_EN: Readonly<Record<string, string>> = {
  "가는 선 기준": "Thin lines", "가로": "Across", "가장자리 번짐": "Edge bleed", "각도": "Angle", "감마": "Gamma", "강도": "Strength", "거리": "Distance", "거리·방향": "Distance · direction",
  "결정 크기": "Crystal size", "결함 임계값": "Flaw threshold", "결함 탐색 반경": "Flaw radius", "경계 감도": "Edge sensitivity", "경계 강도": "Edge strength",
  "경계 대비": "Edge contrast", "경계 보호": "Protect edges", "경계 부드러움": "Edge softness", "경계 임계": "Edge threshold", "경계 임계값": "Edge threshold",
  "계조 수": "Tones", "곡률": "Curve", "광선 강도": "Ray strength", "광원 X": "Light X", "광원 Y": "Light Y", "광학 배율": "Lens zoom", "광학 중심 X": "Lens center X",
  "광학 중심 Y": "Lens center Y", "구면 곡률": "Ball curve", "구면 반경": "Ball radius", "국소 반경": "Local radius", "굴곡 강도": "Bend strength",
  "굵게 ↔ 가늘게": "Thick ↔ thin", "굵은 선 기준": "Thick lines", "기본 크기": "Size", "기울기": "Tilt", "기울기 반경": "Slope radius", "기준 각도": "Base angle",
  "깊이": "Depth", "나눗수": "Divisor", "납선 농도": "Lead darkness", "납선 두께": "Lead width", "노이즈 제거": "Reduce noise", "노출": "Exposure",
  "능선 밀도": "Ridge density", "대각선 강조": "Diagonals", "대비": "Contrast", "둥글기": "Roundness", "디더 강도": "Dither strength", "랩 반경": "Wrap radius",
  "레벨": "Level", "링잉 임계": "Ringing threshold", "링잉 제거": "Reduce ringing", "망점 크기": "Dot size", "먹선 보호": "Protect ink", "면 평활": "Smooth areas", "명도": "Brightness",
  "모서리 감도": "Corner sensitivity", "무늬 번호": "Pattern", "무늬 섞기": "Pattern", "무늬 세밀함": "Pattern detail", "무늬 크기": "Pattern size",
  "미드톤 대비": "Midtone contrast", "밀도": "Density", "바랜 암부": "Faded blacks", "바랜 암부 / 비네트": "Faded blacks / vignette", "바이어스": "Bias",
  "반경": "Radius", "반지름": "Radius", "반전 범위": "Invert range", "발광 임계값": "Glow threshold", "밝기": "Brightness", "밝기 임계": "Light threshold",
  "밝기/명도": "Brightness", "밝은 영역 색": "Highlight color", "방향 / 세기": "Direction / strength", "배럴 / 핀쿠션": "Barrel / pincushion", "배치 번호": "Layout",
  "변환 강도": "Strength", "보정 강도": "Strength", "보존 반경": "Keep radius", "복사 강도": "Copy strength", "복원 강도": "Repair strength", "분할 번호": "Pattern",
  "붓 반경": "Brush radius", "블록 임계": "Block threshold", "블록 제거": "Remove blocks", "블록 크기": "Block size", "빛 강도": "Glow strength", "빛 반경": "Glow radius",
  "빛 색상": "Light color", "빛 임계": "Glow threshold", "색 경계 보호": "Protect color edges", "색 계조 단계": "Color steps", "색 분리": "Color split",
  "색면 강도": "Facet strength", "색면 수": "Color areas", "색면 혼합": "Blend areas", "색상 단계": "Color steps", "색수차": "Color fringe", "색온도 크로스": "Warm/cool split",
  "색온도 크로스오버": "Warm/cool split", "색조": "Hue", "샘플 반경": "Sample radius", "샘플 수": "Samples", "섀도우": "Shadows", "섀도우 톤 범위": "Shadow range",
  "선 굵기": "Line width", "선 농도": "Line darkness", "선 두께": "Line width", "선 디테일": "Line detail", "선명 범위": "Sharpen range", "선명도": "Sharpness",
  "선명화 강도": "Sharpness", "선폭 반경": "Line radius", "세기": "Strength", "세로": "Down", "셀 크기": "Cell size", "수축 / 팽창": "Shrink / swell",
  "수평 시야 배율": "View width", "스무딩 강도": "Smoothing", "스케치 강도": "Sketch strength", "안료 과립": "Granulation", "안료 농도": "Pigment", "양": "Amount",
  "양각 깊이": "Relief depth", "어두운 영역 색": "Shadow color", "어둡기": "Darkness", "연필 농도": "Pencil darkness", "오프셋": "Offset", "용지 임계": "Paper threshold",
  "용지 임계값": "Paper threshold", "위상": "Wave start", "윤곽 임계": "Edge threshold", "윤곽선 강도": "Outline strength", "윤곽선 농도": "Outline darkness",
  "이진화 임계": "Black/white point", "임계값": "Threshold", "입력 검정": "Input black", "입력 흰색": "Input white", "입자": "Grain", "입자 강도": "Grain strength",
  "입자 번호": "Grain pattern", "입자 크기": "Grain size", "잉크 농도": "Ink darkness", "점 간격": "Dot spacing", "점 크기": "Dot size", "점 혼합": "Dot blend",
  "제거 강도": "Removal strength", "조각 수": "Strips", "조각 크기": "Piece size", "조리개 날": "Aperture blades", "조리개 회전": "Aperture angle", "종이 결 번호": "Paper grain",
  "종이 질감": "Paper texture", "줄 간격": "Line spacing", "줌 거리": "Zoom distance", "줌 범위": "Zoom range", "중심 X": "Center X", "중심 Y": "Center Y", "진폭": "Wave height",
  "채널 간격": "Color shift", "채널 강도": "Channel strength", "채도": "Saturation", "초점 X": "Focus X", "초점 Y": "Focus Y", "초점 반경": "Focus radius", "초점 축": "Focus angle",
  "초점 폭": "Focus width", "최대 블러": "Most blur", "추상화 강도": "Strength", "출력 검정": "Output black", "출력 흰색": "Output white", "크기": "Size",
  "탐색 반경": "Search radius", "투명화 강도": "Transparency", "투명화할 배경색": "Background to clear", "파노라마 곡률": "Panorama curve", "파장": "Wavelength",
  "파장 간격": "Wave spacing", "패턴 크기": "Pattern size", "퍼짐 넓이": "Spread", "페더": "Feather", "페이드": "Fade", "평활 강도": "Smoothing", "평활 반경": "Smoothing radius",
  "표면 강도": "Surface strength", "표면 깊이": "Surface depth", "품질 샘플": "Quality", "필름 농도": "Film strength", "필름 입자": "Film grain", "하이라이트": "Highlights",
  "하이라이트 톤 범위": "Highlight range", "합성량": "Blend amount", "해칭 각도": "Hatch angle", "해칭 간격": "Hatch spacing", "혼합": "Blend", "혼합 강도": "Blend strength",
  "확산 반경": "Spread radius", "회전": "Rotation", "회전 각도": "Rotation", "회전 범위": "Rotation range", "효과 강도": "Effect strength", "흐림 깊이": "Blur depth",
  // 고르는 칸의 이름과 보기
  "가장자리": "Edges", "가장자리 늘이기": "Stretch edges", "곱하기": "Multiply", "균형 흑백": "Balanced black and white", "단색 흑백 망점": "Black dots",
  "따뜻하게": "Warm", "레드 부스트": "Red boost", "매트": "Matte", "박스 블러": "Box blur", "반복": "Repeat", "부드러운 S 커브": "Soft S curve", "색상 모드": "Colors",
  "샤픈": "Sharpen", "석양": "Sunset", "스크린": "Screen", "시네마틱": "Cinematic", "엠보스": "Emboss", "연산": "Action", "오버레이": "Overlay", "외곽선": "Outline",
  "차갑게": "Cool", "침식 · 어두운 선 확장": "Erode · grow dark lines", "투명": "Transparent", "팽창 · 밝은 영역 확장": "Dilate · grow light areas", "프리셋": "Preset",
  "하이패스": "High pass", "합성": "Blend mode", "CMYK 컬러 망점": "CMYK color dots",
};

/** 화면 언어로 보여 줄 필터 이름. 모르는 필터는 받은 이름 그대로다. */
export function studioFilterTitle(bt: Bilingual, id: string, title: string): string {
  const english = FILTERS_EN[id]?.[0];
  return english === undefined ? title : bt(title, english);
}

/** 화면 언어로 보여 줄 필터 설명. */
export function studioFilterDescription(bt: Bilingual, id: string, description: string): string {
  const english = FILTERS_EN[id]?.[1];
  return english === undefined ? description : bt(description, english);
}

/** 영어로 찾아도 필터가 나오게 검색 글에 더하는 말. */
export function studioFilterEnglishWords(id: string): string {
  return FILTERS_EN[id]?.join(" ") ?? "";
}

/** 화면 언어로 보여 줄 조절값과 보기의 이름. */
export function studioFilterParamName(bt: Bilingual, label: string): string {
  const english = PARAMS_EN[label];
  return english === undefined ? label : bt(label, english);
}
