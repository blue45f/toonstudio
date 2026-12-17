import { t } from "./engineering-glossary-more-kit";

import type { GlossaryTerm } from "./engineering-glossary-content";

/** 확장 용어집 · 3D · 공간. 입체 모델과 가상 공간을 이루는 말들. */
export const GLOSSARY_MORE_SPATIAL: readonly GlossaryTerm[] = [
  {
    id: "mesh",
    category: "spatial",
    term: t("메시 (삼각형 그물)", "Mesh (triangle net)"),
    definition: t(
      "3D 물체의 표면을 작은 삼각형 수만 개로 이어 붙여 표현한 그물입니다. 정점(점)과 삼각형(면)의 목록으로 이루어집니다.",
      "A net that represents a 3D object's surface as thousands of tiny triangles, stored as lists of vertices (points) and triangles (faces).",
    ),
    analogy: t(
      "철사로 엮은 닭장 그물을 사람 모양으로 구부린 뒤 천을 씌운 조각상과 같습니다. 삼각형이 많을수록 곡선이 매끄럽고, 무거워집니다.",
      "Like a chicken-wire figure bent into a person's shape and covered with cloth: more triangles mean smoother curves and a heavier object.",
    ),
    inToonstudio: t(
      "한도를 코드로 못 박아 브라우저가 멈추지 않게 합니다. 3D 에셋 메타데이터의 삼각형 상한은 2,000,000(studio-bg3d-asset-metadata.ts), 불리언 연산 입력은 삼각형 500,000·출력 1,000,000(workspace/manifold-mesh-provider.ts)입니다. 편집용 메시는 half-edge 구조(studio-editable-half-edge-mesh.ts)로 다룹니다.",
      "Limits are written into code so the browser never stalls: the triangle cap in 3D asset metadata is 2,000,000 (studio-bg3d-asset-metadata.ts), and boolean operations accept 500,000 input and 1,000,000 output triangles (workspace/manifold-mesh-provider.ts). Editable meshes use a half-edge structure (studio-editable-half-edge-mesh.ts).",
    ),
    chapters: ["web-3d-engine", "precision-geometry"],
    atlasIds: ["glb-optimization-pipeline"],
  },
  {
    id: "bvh",
    category: "spatial",
    term: t("BVH (경계 부피 계층)", "BVH (bounding volume hierarchy)"),
    definition: t(
      "수많은 삼각형을 상자 안의 상자로 묶어 두어, ‘이 광선·영역에 닿는 삼각형’을 전부 검사하지 않고 빠르게 찾는 자료구조입니다.",
      "A structure that nests triangles in boxes within boxes so ‘which triangles does this ray or region touch?’ is answered without testing every one.",
    ),
    analogy: t(
      "도서관에서 책을 한 권씩 뒤지는 대신 ‘층, 서가, 칸’ 순서로 좁혀 가는 것과 같습니다.",
      "Like narrowing down a library by floor, then shelf, then slot instead of checking every book.",
    ),
    inToonstudio: t(
      "three-mesh-bvh 0.9.13 위에 예산이 있는 공급자 모듈(studio-three-mesh-bvh-provider.ts: 삼각형 2,000,000·깊이 48·동시 작업 4 등)을 만들어 두었고, 캐릭터 작업대의 3D 펜 선이 대칭 그리기와 지우개 판정에서 이 모듈의 지연 런타임을 불러 씁니다(character-surface-ink-bvh.ts). 불리언 연산 라이브러리 three-bvh-csg도 three-mesh-bvh를 안에서 쓰므로 패키지는 CSG Worker에도 들어 있습니다. LT 변환의 1차 경로는 BVH가 아니라 이미지 기반 Sobel이며, BVH는 향후 숨은선 제거 가속 후보로만 기록돼 있습니다.",
      "A budgeted provider module (studio-three-mesh-bvh-provider.ts: 2,000,000 triangles, depth 48, 4 concurrent operations and so on) exists on top of three-mesh-bvh 0.9.13, and the character workbench's 3D pen lines load its lazy runtime for symmetric drawing and eraser hit tests (character-surface-ink-bvh.ts). The package also ships in the CSG Worker, because the boolean library three-bvh-csg uses it internally. LT conversion's primary path is image-based Sobel, not BVH; BVH is only noted as a future hidden-line speed-up.",
    ),
    chapters: ["web-3d-engine", "web-3d-dcc-pipeline"],
    atlasIds: ["implemented-not-wired-modules"],
  },
  {
    id: "csg-boolean",
    category: "spatial",
    term: t("CSG · 불리언 연산", "CSG · boolean operations"),
    definition: t(
      "입체 두 개를 합치고(union), 빼고(difference), 겹친 부분만 남기는(intersection) 모델링 방식입니다.",
      "A modelling method that merges two solids (union), subtracts one from the other (difference) or keeps only the overlap (intersection).",
    ),
    analogy: t(
      "점토 덩어리 두 개로 하는 놀이와 같습니다. 붙이거나, 쿠키 틀로 도려내거나, 겹친 조각만 남깁니다.",
      "Like playing with two lumps of clay: stick them together, cut one out with a cookie cutter, or keep just the overlapping piece.",
    ),
    inToonstudio: t(
      "manifold-3d 3.5.1을 감싼 공급자(workspace/manifold-mesh-provider.ts)가 union, difference, intersection을 하며, 입력 삼각형 500,000·출력 1,000,000·출력 128MiB·동시 작업 1개로 제한합니다. 하이브리드 DCC의 모디파이어 스택과 3D 전문가 도구의 솔리드 합성이 이를 씁니다(studio-solid-boolean-backend.ts). 원본 manifold-3d의 new Function 호출은 패치로 걷어 unsafe-eval 없이 돕니다.",
      "A provider around manifold-3d 3.5.1 (workspace/manifold-mesh-provider.ts) performs union, difference and intersection, limited to 500,000 input and 1,000,000 output triangles, 128 MiB of output and one concurrent job. The hybrid DCC modifier stack and the 3D specialist solid compound use it (studio-solid-boolean-backend.ts). A patch removes manifold-3d's new Function call so it runs without unsafe-eval.",
    ),
    chapters: ["precision-geometry", "web-3d-dcc-pipeline"],
    atlasIds: ["opencascade-manifold-precision"],
  },
  {
    id: "uv-atlas",
    category: "spatial",
    term: t("UV · UV 아틀라스", "UV · UV atlas"),
    definition: t(
      "UV는 3D 표면을 평평한 그림판에 펴 놓았을 때의 좌표이고, UV 아틀라스는 여러 조각을 한 장의 그림판에 효율적으로 배치한 것입니다.",
      "UV is the flat coordinate system you get by unfolding a 3D surface onto a sheet; a UV atlas packs many such pieces onto one sheet efficiently.",
    ),
    analogy: t(
      "상자를 펼쳐 전개도를 만들고 그 위에 그림을 그리는 것과 같습니다. 전개도를 한 장에 빽빽하게 배치하면 종이를 아낍니다.",
      "Like unfolding a box into a net and drawing on it; packing several nets tightly on one sheet saves paper.",
    ),
    inToonstudio: t(
      "xatlasjs 0.2.0으로 UV를 자동 전개하는 공급자(xatlas-uv/studio-xatlas-uv-provider.ts)가 Worker로 구현돼 있습니다. 다만 xatlas-uv 폴더 밖에서 이 공급자를 부르는 코드는 찾지 못해 ‘구현됨·미연결’ 상태입니다. 발표에서 ‘UV 자동 전개를 제공한다’고 말하지 않습니다.",
      "A Worker-based provider (xatlas-uv/studio-xatlas-uv-provider.ts) that auto-unwraps UVs with xatlasjs 0.2.0 is implemented, but no code outside the xatlas-uv folder calls it, so it is ‘implemented, not wired’. The talk does not claim automatic UV unwrapping as a feature.",
    ),
    chapters: ["web-3d-dcc-pipeline", "precision-geometry"],
    atlasIds: ["implemented-not-wired-modules"],
  },
  {
    id: "ktx2-basis",
    category: "spatial",
    term: t("KTX2 · Basis (GPU 텍스처 압축)", "KTX2 · Basis (GPU texture compression)"),
    definition: t(
      "3D 모델의 텍스처를 작게 압축해 담고, 기기의 GPU가 이해하는 형식으로 바꿔 쓰는 컨테이너(KTX2)와 압축 방식(Basis)입니다.",
      "A container (KTX2) and compression scheme (Basis) that stores 3D textures small and converts them into whatever format the device's GPU understands.",
    ),
    analogy: t(
      "여행용 압축팩에 담아 가서 숙소(기기)에서 그 나라 규격에 맞춰 푸는 것과 같습니다. 짐은 작게, 푸는 방식은 현지에 맞게.",
      "Like packing in a travel vacuum bag and unpacking to local standards at the hotel (the device): small to carry, adapted on arrival.",
    ),
    inToonstudio: t(
      "GLB의 필수 확장 허용 목록에 KHR_texture_basisu가 들어 있고(studio-bg3d-meshopt.ts), 변환기를 쓰기 전에 입력 바이트를 검사하는 입장 한도를 둡니다. 변환 입력 64MiB 상한과 SHA-256으로 인증된 능력만 허용합니다(studio-bg3d-ktx2-transcoder-contract.ts). ktx2-encoder 0.6.0의 new Function 호출은 패치로 걷었습니다.",
      "KHR_texture_basisu is on the GLB required-extension allowlist (studio-bg3d-meshopt.ts), and admission limits inspect the bytes before a transcoder may see them: a 64 MiB input cap and a capability attested by SHA-256 (studio-bg3d-ktx2-transcoder-contract.ts). A patch removes the new Function call from ktx2-encoder 0.6.0.",
    ),
    chapters: ["web-3d-dcc-pipeline", "web-3d-engine"],
    atlasIds: ["glb-optimization-pipeline"],
  },
  {
    id: "meshopt",
    category: "spatial",
    term: t("meshopt 압축 (EXT_meshopt_compression)", "meshopt compression (EXT_meshopt_compression)"),
    definition: t(
      "3D 모델의 점·삼각형 데이터를 작게 줄여 담고, 읽을 때 빠르게 풀 수 있게 하는 glTF 압축 확장입니다.",
      "A glTF extension that shrinks a 3D model's vertex and triangle data and unpacks quickly at load time.",
    ),
    analogy: t(
      "이삿짐 상자의 빈틈을 메우고 부피를 줄여 포개는 것과 같습니다. 같은 짐이 더 적은 트럭에 실립니다.",
      "Like filling the gaps in moving boxes and nesting them so the same load fits fewer trucks.",
    ),
    inToonstudio: t(
      "표준 허용 목록(STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS)에는 EXT_meshopt_compression, KHR_mesh_quantization, KHR_texture_basisu, EXT_texture_webp가 있고 Draco(KHR_draco_mesh_compression)는 없습니다. 디코더는 동적 import로 3D 작업실에 들어갈 때만 내려받아, 3D를 안 쓰는 사용자는 WASM 비용을 내지 않습니다(studio-bg3d-meshopt.ts).",
      "The canonical allowlist (STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS) holds EXT_meshopt_compression, KHR_mesh_quantization, KHR_texture_basisu and EXT_texture_webp, and not Draco (KHR_draco_mesh_compression). The decoder is a dynamic import fetched only when the 3D workspace is entered, so users who never use 3D do not pay the WASM cost (studio-bg3d-meshopt.ts).",
    ),
    chapters: ["web-3d-dcc-pipeline", "performance-budget"],
    atlasIds: ["glb-optimization-pipeline"],
  },
  {
    id: "pbr",
    category: "spatial",
    term: t("PBR (물리 기반 재질)", "PBR (physically based rendering)"),
    definition: t(
      "금속성·거칠기 같은 실제 물질의 성질로 재질을 정의해, 어떤 조명 아래서도 그럴듯하게 보이게 하는 재질 방식입니다.",
      "A material model defined by real-world properties such as metalness and roughness, so surfaces look plausible under any lighting.",
    ),
    analogy: t(
      "‘빨간색으로 칠해라’ 대신 ‘이 소재는 광택 나는 플라스틱이다’라고 적는 것과 같습니다. 낮이든 밤이든 소재의 성질이 알아서 보입니다.",
      "Like writing ‘this is glossy plastic’ instead of ‘paint it red’: day or night, the material's nature shows by itself.",
    ),
    inToonstudio: t(
      "소품 GLB의 재질은 Three.js MeshStandardMaterial로 읽습니다. glTF 구조 복제본은 캐시가 가진 재질을 공유하므로, userData.toonspectrum_tintable이 표시된 재질만 복제해 색을 바꿔 공유 캐시를 오염시키지 않습니다(vrm/studio-vrm-prop-material.ts). 캐릭터는 PBR이 아니라 MToon으로 그립니다.",
      "Prop GLB materials are read as Three.js MeshStandardMaterial. Structural clones of a glTF share cache-owned materials, so only materials flagged userData.toonspectrum_tintable are cloned before recolouring, keeping the shared cache clean (vrm/studio-vrm-prop-material.ts). Characters are drawn with MToon, not PBR.",
    ),
    chapters: ["web-3d-engine", "threejs-r3f"],
    atlasIds: ["three-r3f-viewport"],
  },
  {
    id: "mtoon",
    category: "spatial",
    term: t("MToon (툰 셰이딩)", "MToon (toon shading)"),
    definition: t(
      "캐릭터를 만화·애니메이션처럼 보이게 하는 VRM 표준 셰이더입니다. 부드러운 명암 대신 또렷한 단계와 윤곽선으로 그립니다.",
      "The VRM standard shader that makes characters look like cartoons, with crisp shading steps and outlines instead of smooth gradients.",
    ),
    analogy: t(
      "사진을 셀 애니메이션 종이에 옮겨 그린 것과 같습니다. 그림자는 ‘있다/없다’ 두세 단계로 나뉩니다.",
      "Like redrawing a photo on a cel-animation sheet: shadows come in two or three steps, present or not.",
    ),
    inToonstudio: t(
      "같은 VRM을 WebGPU와 WebGL 두 엔진으로 그리면 색이 다릅니다. 번들 VRM 한 개·한 장면 실측에서 합성 최대 차이가 164~169/255 였고, 같은 엔진 두 번은 0이라 원인은 MToon 구현입니다(docs/studio-bg3d-vrm-mtoon-backend-color-divergence-2026-08-29.md). 윤곽 일치만 게이트로 삼고 색은 비교하지 않았던 빈틈을 이 측정이 드러냈습니다.",
      "The same VRM drawn by the WebGPU and WebGL engines comes out in different colours. One bundled VRM in one scene showed a maximum composite difference of 164-169/255 while two runs on the same engine matched exactly, which points at MToon itself (docs/studio-bg3d-vrm-mtoon-backend-color-divergence-2026-08-29.md). The gate had compared silhouettes only, and this measurement exposed that colour had never been checked.",
    ),
    chapters: ["vrm-standard", "web-3d-engine"],
    atlasIds: ["webgpu-explicit-engine"],
  },
  {
    id: "humanoid-bones",
    category: "spatial",
    term: t("휴머노이드 본 (표준 뼈 이름)", "Humanoid bones (standard bone names)"),
    definition: t(
      "VRM이 정한 사람 뼈대의 표준 이름 목록(hips, spine, head, leftHand …)입니다. 어떤 캐릭터든 같은 이름으로 포즈를 줄 수 있습니다.",
      "VRM's standard list of human skeleton names (hips, spine, head, leftHand ...), letting any character be posed by the same names.",
    ),
    analogy: t(
      "사람 몸의 해부도 용어와 같습니다. 어느 병원에서든 ‘오른쪽 팔꿈치’라고 하면 같은 곳을 가리킵니다.",
      "Like anatomy terms: in any hospital, ‘right elbow’ points to the same place.",
    ),
    inToonstudio: t(
      "vrm/humanoid-bones.ts의 STUDIO_HUMANOID_BONE_NAMES가 단일 허용 목록입니다. 저장된 포즈가 임의의 장면 노드 이름을 가리키지 못하게 해, 한 가져오기 도구에 묶이는 일과 신뢰할 수 없는 파일이 엉뚱한 노드를 건드리는 일을 막습니다. 이 덕에 포즈·손발 IK·웹캠 추적이 어떤 VRM에도 같은 이름으로 적용됩니다.",
      "STUDIO_HUMANOID_BONE_NAMES in vrm/humanoid-bones.ts is the single allowlist. Saved poses cannot address arbitrary scene-node names, which avoids coupling to one importer and stops untrusted files from touching unrelated nodes. Poses, hand and foot IK and webcam tracking therefore work on any VRM by the same names.",
    ),
    chapters: ["vrm-standard", "web-3d-engine"],
    atlasIds: ["vrm-humanoid-rig"],
  },
  {
    id: "webxr",
    category: "spatial",
    term: t("WebXR (VR · AR 세션)", "WebXR (VR and AR sessions)"),
    definition: t(
      "브라우저에서 VR 헤드셋이나 AR 화면을 쓰게 해 주는 표준입니다. 기기가 위치와 방향을 추적하고, 그 위에 3D 장면을 보여 줍니다.",
      "A standard for using VR headsets and AR views in the browser: the device tracks position and orientation, and a 3D scene is shown on top.",
    ),
    analogy: t(
      "안경 대신 쓰는 창문과 같습니다. 창문(기기)이 내 위치를 알려 주고, 창밖 풍경(3D 장면)은 앱이 그립니다.",
      "Like a window you wear instead of glasses: the window (device) tracks where you are and the app paints the view outside.",
    ),
    inToonstudio: t(
      "studio-webxr-session.ts는 기존 Three.js 렌더러용 좁은 세션 권한 모듈로, immersive-ar·immersive-vr 두 모드의 지원 여부(supported / unsupported / unknown)를 먼저 확인합니다. XRSession·참조 공간·프레임은 프로젝트 데이터가 아니므로 문서나 OPFS에 저장하지 않습니다. 실기기 검증 범위는 코드로 확인하지 못했습니다(미확인).",
      "studio-webxr-session.ts is a narrow session-authority module for the existing Three.js renderer; it first reports support (supported / unsupported / unknown) for immersive-ar and immersive-vr. XRSession, reference spaces and frames are not project data and are never serialized into a document or OPFS. How far real-device verification goes could not be confirmed from code (unconfirmed).",
    ),
    chapters: ["nextgen-web-experiments", "web-3d-engine"],
  },
  {
    id: "tiled-map",
    category: "spatial",
    term: t("Tiled 맵 (타일맵)", "Tiled map (tilemap)"),
    definition: t(
      "세계를 같은 크기의 타일 칸으로 나누고 칸마다 어떤 그림 조각을 놓을지 번호로 적어 둔 지도 형식입니다. 무료 지도 편집기 Tiled의 JSON이 널리 쓰입니다.",
      "A map format that divides the world into equal tiles and records, per cell, a number saying which picture piece to place. The JSON of the free editor Tiled is widely used.",
    ),
    analogy: t(
      "모눈종이에 칸마다 스티커 번호를 적어 둔 설계도와 같습니다. 그림은 스티커 시트 한 장이고, 지도는 번호표입니다.",
      "Like graph paper with a sticker number in each square: the pictures live on one sticker sheet, the map is just the numbering.",
    ),
    inToonstudio: t(
      "기본 가상 스튜디오 월드가 Tiled JSON(apps/web/public/assets/virtual-studio/world/default-world.json: orthogonal 640×480칸·칸 크기 2px·레이어 12개)입니다. 타일 번호(gid)는 STUDIO_WORLD_TILE_GID_MASK = 0x0fffffff로 아래 28비트만 번호로 읽고, 월드를 코드가 아니라 데이터로 적어 둡니다.",
      "The default virtual-studio world is Tiled JSON (apps/web/public/assets/virtual-studio/world/default-world.json: orthogonal, 640x480 cells, 2 px per cell, 12 layers). A tile id (gid) is read from the low 28 bits via STUDIO_WORLD_TILE_GID_MASK = 0x0fffffff, and the world is written as data rather than code.",
    ),
    chapters: ["virtual-studio-world-authority", "spatial-collaboration-products"],
    atlasIds: ["tiled-world-data-model"],
  },
  {
    id: "a-star-pathfinding",
    category: "spatial",
    term: t("A* 길찾기", "A* pathfinding"),
    definition: t(
      "격자 위에서 ‘지금까지 온 거리 + 남은 거리 추정’이 가장 작은 칸부터 살피며 가장 짧은 길을 찾는 알고리즘입니다.",
      "An algorithm that searches a grid, always expanding the cell with the smallest (distance so far + estimated distance left), to find the shortest path.",
    ),
    analogy: t(
      "내비게이션이 막다른 골목을 일일이 가 보지 않고, 목적지 방향의 유망한 길부터 시도하는 것과 같습니다.",
      "Like a navigator that skips exploring every dead end and tries the promising roads toward the destination first.",
    ),
    inToonstudio: t(
      "가상 스튜디오에서 클릭한 곳으로 걸어갈 길을 찾습니다(virtual-space/studio-virtual-space-world-pathfinding.ts). 힙(CellHeap)과 gScore, fScore, cameFrom으로 탐색하고, 한 번에 펼치는 칸을 MAX_EXPANSIONS = 150,000으로 제한하며 경로 캐시는 2,000개까지 둡니다. 대각선 모서리를 깎지 않도록 여유(CORNER_CLEARANCE_CELLS = 0.5)를 줍니다.",
      "In the virtual studio it finds the path to a clicked spot (virtual-space/studio-virtual-space-world-pathfinding.ts). It searches with a heap (CellHeap) and gScore, fScore and cameFrom, caps one search at MAX_EXPANSIONS = 150,000 cells and keeps up to 2,000 cached paths. A clearance margin (CORNER_CLEARANCE_CELLS = 0.5) stops paths from cutting diagonal corners.",
    ),
    chapters: ["virtual-studio-world-authority", "spatial-collaboration-products"],
    atlasIds: ["pathfinding-astar-los"],
  },
  {
    id: "proximity-hysteresis",
    category: "spatial",
    term: t("근접 히스테리시스 (들어올 때와 나갈 때 기준 다르게)", "Proximity hysteresis"),
    definition: t(
      "‘가까워졌다’고 판단하는 거리와 ‘멀어졌다’고 판단하는 거리를 다르게 두어, 경계에서 상태가 깜빡이는 것을 막는 규칙입니다.",
      "Using a different distance to decide ‘near’ than to decide ‘far’ so the state does not flicker at the boundary.",
    ),
    analogy: t(
      "에어컨 설정 온도와 같습니다. 26도에서 켜지고 24도에서 꺼지게 하면 25도 언저리에서 계속 켜졌다 꺼지지 않습니다.",
      "Like an air-conditioner thermostat: on at 26 and off at 24 means it does not click on and off around 25.",
    ),
    inToonstudio: t(
      "가상 스튜디오의 근처 대화는 120px 안에 300ms 머물러야 들어가고(STUDIO_ACOUSTIC_ENTER_RADIUS/ENTER_MS), 156px 밖에 800ms 있어야 나갑니다(EXIT_RADIUS/EXIT_MS). 경계에서 어정쩡하게 서 있어도 대화가 켜졌다 꺼지지 않습니다(virtual-space/studio-virtual-space-acoustics.ts). 이 숫자는 설계값이며 부하·체감 시험 결과가 아닙니다. 도감 카드 proximity-hysteresis-160-220의 160/220px는 화면에 연결되지 않은 별도 설계 상수입니다.",
      "Nearby conversation in the virtual studio starts only after staying within 120 px for 300 ms (STUDIO_ACOUSTIC_ENTER_RADIUS/ENTER_MS) and ends only after being beyond 156 px for 800 ms (EXIT_RADIUS/EXIT_MS), so standing on the edge does not toggle the call on and off (virtual-space/studio-virtual-space-acoustics.ts). The numbers are design values, not measured results. The 160/220 px of the atlas card proximity-hysteresis-160-220 is a separate design constant that is not wired to the screen.",
    ),
    chapters: ["virtual-studio-world-authority", "webrtc-media-authority"],
    atlasIds: ["space-is-not-permission", "proximity-hysteresis-160-220"],
  },
  {
    id: "b-rep-tessellation",
    category: "spatial",
    term: t("B-Rep · 테셀레이션", "B-Rep · tessellation"),
    definition: t(
      "B-Rep은 입체를 ‘면, 모서리, 꼭짓점’의 수학 곡면으로 정확히 기록하는 CAD 방식이고, 테셀레이션은 그 곡면을 화면용 삼각형으로 잘게 쪼개는 일입니다.",
      "B-Rep records a solid exactly as mathematical faces, edges and vertices (the CAD way); tessellation slices those curved faces into triangles for display.",
    ),
    analogy: t(
      "구의 정확한 공식(B-Rep)과 지구본의 사각 조각 지도(테셀레이션)의 차이입니다. 공식은 정확하고, 지도는 눈에 보이고 가볍습니다.",
      "The difference between a sphere's exact formula (B-Rep) and a flat gore map glued onto a globe (tessellation): one is exact, the other is visible and light.",
    ),
    inToonstudio: t(
      "opencascade.js 1.1.1(OpenCascade, LGPL-2.1)을 별도 WASM 모듈로 동적 로드해 정밀 입체 연산을 합니다(scene-3d/occt-wasm-facade.ts). 스튜디오 셸 번들에는 들어가지 않고 Worker로 부르며(workspace/occt-worker-client.ts), 결과는 삼각형으로 쪼갠 편집 메시와 ‘위상 영수증’(경계 모서리·비다양체 모서리 수)으로 대조합니다.",
      "opencascade.js 1.1.1 (OpenCascade, LGPL-2.1) is loaded dynamically as a separate WASM module for precise solid operations (scene-3d/occt-wasm-facade.ts). It stays out of the studio shell bundle and is called through a Worker (workspace/occt-worker-client.ts); results are checked against the tessellated edit mesh with a topology receipt (boundary-edge and non-manifold-edge counts).",
    ),
    chapters: ["precision-geometry", "web-3d-dcc-pipeline"],
    atlasIds: ["opencascade-manifold-precision"],
  },
  {
    id: "hiz-occlusion-culling",
    category: "spatial",
    term: t("Hi-Z 계층적 깊이 오클루전 컬링", "Hi-Z hierarchical depth occlusion culling"),
    definition: t(
      "앞쪽 벽이나 큰 물체에 완전히 가려진 뒤쪽 3D 물체를 여러 해상도의 깊이 지도(피라미드)로 빠르게 찾아내, 아예 그리지 않고 건너뛰는 최적화 기법입니다.",
      "An optimization that builds a multi-resolution depth pyramid to detect 3D objects hidden behind closer occluders and skip drawing them.",
    ),
    analogy: t(
      "무대 커튼 뒤에 가려져 관객 눈에 보이지 않는 소품은 조명을 켜거나 칠하지 않는 것과 같습니다. 큰 구역부터 대충 훑어 가려졌으면 그 안의 세세한 물건은 한꺼번에 생략합니다.",
      "Like not lighting or painting props hidden behind a stage curtain. Checking coarse regions first lets you skip an entire hidden cluster in one glance.",
    ),
    inToonstudio: t(
      "crates/studio-wasm64-drawing-core/src/atelier_stage_3d_kernel.rs의 cull_scene_frustum_and_hiz가 64×36·5단계 보수적 소프트웨어 Hi-Z 피라미드와 6평면 프러스텀 컬링을 하고, prism-spatial-render-engine.ts가 4종 웹툰 씬의 4~8단계 Hi-Z·LOD 절감 계획(참조 모델)을 계산합니다.",
      "cull_scene_frustum_and_hiz in crates/studio-wasm64-drawing-core/src/atelier_stage_3d_kernel.rs runs 6-plane frustum culling with a 64x36 five-level conservative software Hi-Z pyramid, while prism-spatial-render-engine.ts models 4-to-8-level Hi-Z and LOD reductions across four webtoon scenes as a CPU reference model.",
    ),
    chapters: ["web-3d-engine", "performance-budget"],
    atlasIds: ["three-r3f-viewport"],
  },
  {
    id: "half-edge-watertight-brep",
    category: "spatial",
    term: t("Half-Edge 수밀 B-Rep 솔리드 위상 검증", "Half-edge watertight B-Rep topology verification"),
    definition: t(
      "모서리를 양방향 반쪽 모서리(half-edge) 쌍으로 연결해 구멍(경계 모서리)이나 세 면이 엉킨 비다양체 모서리가 0개인 닫힌 입체(수밀 솔리드)인지 검증하는 3D 위상 구조입니다.",
      "A 3D topology structure pairing directed half-edges to verify that a solid is closed and watertight, with zero open boundary edges or non-manifold edges.",
    ),
    analogy: t(
      "물을 부었을 때 한 방울도 새지 않는 밀폐 유리병을 검수하는 것과 같습니다. 조각마다 맞닿는 이음새를 앞뒤 한 쌍으로 대조해 틈이나 겹친 벽이 있으면 바로 잡아냅니다.",
      "Like leak-testing a sealed glass bottle before pouring water in: checking every seam as a matched pair catches any gap or triple-joined wall right away.",
    ),
    inToonstudio: t(
      "편집용 3D 메시는 studio-editable-half-edge-mesh.ts가 정점·half-edge(next, prev, twin)·면으로 권위를 쥐고 비다양체 모서리를 사전 차단합니다. OpenCascade(scene-3d/occt-wasm-facade.ts)의 B-Rep 결과도 boundaryEdgeCount=0·nonManifoldEdgeCount=0인 위상 영수증(watertight)을 통과해야 문서에 들어옵니다.",
      "Editable 3D meshes keep geometry authority in studio-editable-half-edge-mesh.ts using vertices, half-edges (next, prev, twin) and faces, blocking non-manifold edges up front. OpenCascade B-Rep results (scene-3d/occt-wasm-facade.ts) must also pass a watertight topology receipt (boundaryEdgeCount=0, nonManifoldEdgeCount=0) before entering the document.",
    ),
    chapters: ["precision-geometry", "web-3d-dcc-pipeline"],
    atlasIds: ["opencascade-manifold-precision"],
  },
  {
    id: "webgpu-compute-gi-pcss-hiz",
    category: "spatial",
    term: t("WebGPU Compute 스크린스페이스 GI · PCSS · SAH BVH", "WebGPU Compute screen-space GI, PCSS & SAH BVH"),
    definition: t(
      "네이티브 하드웨어 RT 코어(DXR·Vulkan RT) 대신 브라우저 표준 WebGPU Compute 셰이더와 32B SAH BVH·Hi-Z 컬링으로 소프트 섀도우, 간접광, 반사를 근사하는 무비용 3D 렌더링 계층입니다.",
      "A zero-cost browser 3D layer approximating soft shadows (PCSS), screen-space GI and reflections with standard WebGPU Compute shaders, a 32B SAH BVH and Hi-Z culling rather than native hardware RT cores.",
    ),
    analogy: t(
      "수천만 원짜리 전용 광선 추적 촬영기(하드웨어 RT) 대신, 브라우저 GPU 계산기(WebGPU Compute)와 가시성 지도(Hi-Z)로 보이는 무대의 부드러운 그림자와 반사광만 알뜰하게 계산하는 조명 설계입니다.",
      "Instead of dedicated hardware ray-tracing rigs, browser GPU compute shaders and Hi-Z visibility maps shade soft shadows and bounce light only where the camera looks.",
    ),
    inToonstudio: t(
      "이 브랜치의 Rust 32B 12-버킷 SAH BVH(bvh3d_sah_raycast_kernel.rs)·Frustum+Hi-Z 커널·4단계 LOD 인스턴싱·무저장소 절차적 BG3D 기반 위에, 병렬 3D 트랙의 WebGPU Compute GI, PCSS, FFT 오디오 반응형 셰이더를 단계 통합합니다.",
      "Builds on this branch's verified Rust 32B SAH BVH, Frustum+Hi-Z culling, 4-tier LOD instancing and procedural BG3D starter pack, staging parallel WebGPU Compute GI, PCSS and FFT audio-reactive 3D shaders.",
    ),
    chapters: ["web-3d-engine", "nextgen-web-experiments"],
    atlasIds: ["nextgen-3d-webgpu-gi-culling-procedural", "webgpu-explicit-engine"],
  },
  {
    id: "xpbd-120hz-qem-retarget-gaze",
    category: "spatial",
    term: t("120Hz XPBD 의상/헤어 물리 · QEM 경량화 · 시선 연동 조명", "120 Hz XPBD cloth/hair, QEM decimation & gaze-linked lighting"),
    definition: t(
      "QEM 메시 경량화와 Mixamo/VRM 55본 리타게팅, 시간 간격에 안정적인 120Hz XPBD 물리(선택적 WebNN 잔차), NPR UV 베이킹, 3D CRDT 메타 동기화·시선 연동 조명을 묶은 캐릭터 3D 파이프라인입니다.",
      "A character 3D stack combining QEM mesh decimation, Mixamo/VRM 55-bone retargeting, 120 Hz XPBD cloth/hair (optional WebNN residual), NPR UV baking, 3D CRDT metadata and gaze-linked lighting.",
    ),
    analogy: t(
      "가져온 3D 인형의 뼈대와 폴리곤을 작업실 규격에 맞게 다듬고(QEM·리타게팅), 옷자락 물리(XPBD)를 자연스럽게 돌리며, 캐릭터 시선 방향에 맞춰 조명이 따라오는 무대 자동화입니다.",
      "Like refitting an imported 3D puppet's mesh and bones (QEM + retargeting), draping cloth smoothly (XPBD), and aiming key lights along the character's gaze.",
    ),
    inToonstudio: t(
      "이 브랜치의 55본 휴머노이드 계약·Rust 2-Bone+CCD IK·가상 3D 물리 커널·WebNN 어시스트 훅·6패스 NPR·시선/조명 스튜디오 기반 위에, QEM·120Hz XPBD·4×4 텍스처 압축·3D CRDT 모듈을 단계적으로 연결합니다.",
      "Extends this branch's 55-bone humanoid spec, Rust 2-Bone+CCD IK, virtual physics kernel, WebNN hook, 6-pass NPR and gaze/lighting studio with staged QEM, 120 Hz XPBD, 4x4 block compression and 3D CRDT integration.",
    ),
    chapters: ["web-3d-engine", "on-device-inference"],
    atlasIds: ["nextgen-3d-xpbd-qem-retarget-gaze", "vrm-humanoid-rig"],
  },
  {
    id: "mesh-topology-healer-3dgs-sh-relight",
    category: "spatial",
    term: t("3D 메시 자동 힐러 & 3DGS 기수 정렬 · SH 리라이팅", "3D mesh topology healer & 3DGS radix/SH relighting"),
    definition: t(
      "중복 정점, 퇴화면, 역법선, 구멍을 0결함 수밀 솔리드로 자동 치유하고, 3D Gaussian Splat의 16/32비트 기수 정렬과 구면조화함수(SH) 시간대·날씨 리라이팅을 로컬로 돌리는 파이프라인입니다.",
      "A local 3D pipeline healing defective meshes to 0-defect watertight solids while running 16/32-bit 3DGS depth radix sorting and spherical-harmonics time-of-day/weather relighting.",
    ),
    analogy: t(
      "구멍 난 종이 모형을 1ms 만에 말끔히 붙이고, 3D 사진 배경에 새벽, 노을, 야간 조명과 눈·비 효과만 갈아 끼워 웹툰 톤으로 맞추는 3D 배경 작업실입니다.",
      "Like repairing a torn prop in 1 ms and swapping dawn, sunset, night and weather lighting onto a 3DGS backdrop for webtoon NPR.",
    ),
    inToonstudio: t(
      "mesh-topology-healer.ts(결함 0·수밀 부피 +1.0·1.01ms), WebGpu3dgsSplatSorter(4,096 스플랫 5.57ms), sh-3dgs-relight-weather.ts(새벽, 정오, 노을, 야간 SH L0/L1 + 안개/비/눈)를 검증했습니다.",
      "Verified across mesh-topology-healer.ts (0 defects, +1.0 volume, 1.01 ms), WebGpu3dgsSplatSorter (4,096 splats in 5.57 ms) and sh-3dgs-relight-weather.ts.",
    ),
    chapters: ["web-3d-engine", "virtual-studio-world-authority"],
    atlasIds: ["supergap-mesh-healer-webcam-vrm-3dgs-relight"],
  },
  {
    id: "webcam-arkit52-pnp-camera-gbuffer-split",
    category: "spatial",
    term: t("웹캠 52 ARKit VRM · 2D→3D PnP 역산 · G-Buffer 6레이어", "Webcam 52 ARKit VRM, 2D→3D PnP & 6-layer G-Buffer"),
    definition: t(
      "웹캠 랜드마크를 52개 ARKit VRM 표정으로 미러링하고, 2D 러프 소실선에서 3D 카메라를 1ms 미만으로 역산하며, G-Buffer Object-ID 6레이어로 말풍선 깊이 샌드위치를 합성합니다.",
      "Mirrors webcam landmarks onto 52 ARKit VRM expressions, recovers 3D cameras from 2D vanishing guides in <1 ms, and splits 6 G-Buffer depth layers for 2D balloon sandwiches.",
    ),
    analogy: t(
      "거울 앞에서 짓는 표정을 인형에 바로 옮겨 멈추고(컷 프리즈), 스케치 투시선으로 카메라 렌즈를 맞춘 뒤 전경 캐릭터와 배경 사이에 말풍선을 끼워 넣는 연출 도구입니다.",
      "Like mirroring expressions onto a puppet with cut-freeze, locking a 3D lens to sketch vanishing lines, and sliding speech balloons between foreground and background.",
    ),
    inToonstudio: t(
      "wasm64/camera-pnp-relight-sfx/ 의 webcam-vrm-pose-solver.ts·camera-pnp-motion-smear.ts(24–135mm <1ms)·webcam-vrm-3dgs-pnp-smear-split.ts(6 RGBA 깊이 레이어)가 단위·엣지 테스트를 통과했습니다.",
      "webcam-vrm-pose-solver.ts, camera-pnp-motion-smear.ts (24–135 mm in <1 ms) and webcam-vrm-3dgs-pnp-smear-split.ts (6 RGBA depth layers) pass unit and edge tests.",
    ),
    chapters: ["web-3d-engine", "browser-local-compute"],
    atlasIds: ["supergap-mesh-healer-webcam-vrm-3dgs-relight", "supergap-pnp-camera-smear-gbuffer-instancing"],
  },
  {
    id: "foveated-5000-instancing-motion-smear",
    category: "spatial",
    term: t("포비에이티드 렌더링 · 5,000 인스턴스 배칭 · 본 스미어", "Foveated rendering, 5,000-instance batching & bone smear"),
    definition: t(
      "시선·펜촉 주변 타일만 정밀 셰이딩하고 5,000개 3D 인스턴스를 64바이트 슬랩으로 압축하며, 3D 본 모션 벡터로 액션 스미어 잔상과 방사 집중선을 생성하는 3D 가속 계층입니다.",
      "A 3D acceleration layer prioritizing gaze/pen foveal tiles, packing 5,000 instances into 64-byte WebGPU slabs and synthesizing bone motion-vector smears and radial speedlines.",
    ),
    analogy: t(
      "눈이 보는 중심만 촘촘히 그리고(포비에이티드) 군중 5,000명을 한 묶음 지시서로 처리하며, 빠르게 움직이는 팔의 잔상과 집중선까지 자동으로 얹어 주는 무대 연출입니다.",
      "Like shading only the focal spot densely, dispatching 5,000 crowd props in one batch and drawing action motion smears from bone velocity.",
    ),
    inToonstudio: t(
      "foveated-instancing-and-haptic-brush.ts가 셰이딩 75.38% 절감·5,000 인스턴스 99.02% 드로우콜 절감(4.74ms)을, camera-pnp-motion-smear.ts가 본 스미어·방사 집중선 합성을 검증했습니다.",
      "foveated-instancing-and-haptic-brush.ts verified 75.38% shading and 99.02% draw-call reduction (4.74 ms for 5,000 instances), paired with bone smear/speedline synthesis.",
    ),
    chapters: ["web-3d-engine", "performance"],
    atlasIds: ["supergap-pnp-camera-smear-gbuffer-instancing"],
  },
  {
    id: "split-csm-shadow-compute-meshlet",
    category: "spatial",
    term: t("Split CSM 더티 타일 캐시 & 수밀 컴퓨트 메시렛", "Split CSM dirty-tile cache & watertight compute meshlet"),
    definition: t(
      "정적 건축 배경 그림자는 캐시하고 이동한 캐릭터 본 타일만 갱신하며, 공유 모서리 용접 컴퓨트 메시렛으로 균열 없는 동적 곡면 변위를 생성하는 3D 기법입니다.",
      "Caches static architectural shadows to update only bone-dirty cascade tiles while generating crack-free displaced surfaces via shared-edge compute meshlets.",
    ),
    analogy: t(
      "무대 배경 그림자는 사진으로 고정해 두고 배우가 움직인 발밑 타일만 다시 그리며, 의상 주름은 솔기 중점을 맞물려 틈이 벌어지지 않게 세분화하는 방식입니다.",
      "Like caching static stage shadows to repaint only tiles under moving actors while welding seam midpoints so subdivided cloth never cracks.",
    ),
    inToonstudio: t(
      "단위 장면의 그림자 갱신 대상 타일은 85% 이상 줄었고, 별도 정팔면체 세분화 입력에서 열린 경계 모서리 0개를 확인했습니다. /studio 3D 배경 연결은 후속 단계입니다.",
      "Unit fixtures selected over 85% fewer shadow tiles and found zero open boundary edges after subdividing an octahedron. Integration into the /studio 3D background viewport is a follow-up.",
    ),
    chapters: ["web-3d-engine", "performance"],
    atlasIds: ["split-csm-shadow-compute-meshlet-spatial-hash"],
  },
  {
    id: "dqs-rbf-skinning-15dof-hand-ik",
    category: "spatial",
    term: t("듀얼 쿼터니언(DQS)+RBF 스키닝 & 15-DOF 힘줄 연동 손 파지 IK", "Dual-Quaternion + RBF skinning & 15-DOF tendon-coupled hand IK"),
    definition: t(
      "팔목·어깨 비틀림 시 부피 붕괴(0.000%)를 막는 반구 정렬 듀얼 쿼터니언·RBF 보정 스키닝과, 수지 힘줄 비율(DIP ≈ 0.67·PIP)로 소품을 관통 없이 감싸 쥐는 15자유도 손가락 IK입니다.",
      "Combines hemisphere-aligned Dual-Quaternion + Gaussian RBF skinning (0.000% twist volume loss) with 15-DOF tendon-coupled (DIP ≈ 0.67·PIP) prop grasp IK.",
    ),
    analogy: t(
      "비틀어도 사탕 봉지처럼 홀쭉해지지 않는 관절 인형 뼈대와, 컵이나 검 자루에 가까이 대면 다섯 손가락이 표면에 맞춰 자연스럽게 감기는 의수를 결합한 장치입니다.",
      "Like a mannequin limb that never pinches when twisted paired with five prosthetic fingers that curl naturally onto a cup or hilt.",
    ),
    inToonstudio: t(
      "dqs-psd-neural-skinning.ts(180° 비틀림 부피 손실 0.000%), hand-grasp-contact-ik.ts(SDF 접촉 파지), 수밀 2-다양체 3D 한글 효과음 메쉬와 박막 CoC 보케·스윙-트위스트 관절 가드를 검증했습니다.",
      "Verified across dqs-psd-neural-skinning.ts (0.000% volume loss), hand-grasp-contact-ik.ts, watertight 2-manifold 3D Korean SFX meshes and swing-twist joint guards.",
    ),
    chapters: ["web-3d-engine", "blender-mcp-boundary"],
    atlasIds: ["wave13-to-20-dqs-skinning-sfx-mesh-hand-ik", "wave5-to-10-acoustic-sh-bokeh-joint-guard"],
  },
  {
    id: "geodesic-expmap-bent-wall-shadow",
    category: "spatial",
    term: t("이산 지수 사상(r, θ) 측지선 의복 래퍼 & 꺾인 벽 원근 그림자", "Discrete ExpMap (r, θ) geodesic garment wrap & bent-wall shadow"),
    definition: t(
      "곡면 소매·망토 위에서 등거리 측지 극좌표(r, θ)로 체크무늬·문장을 접힘 없이 감싸고, 2D 캐릭터 그림자가 바닥에서 수직 벽 모서리를 만나 위로 꺾여 올라가게 투영하는 기법입니다.",
      "Wraps tartan and emblem decals across curved garments with zero pinching via geodesic polar (r, θ) coordinates and bends 2D cast shadows cleanly up vertical walls.",
    ),
    analogy: t(
      "둥근 어깨 위에서도 눈금이 늘어나지 않는 재단사의 천 줄자와, 복도 모서리에 손전등을 비췄을 때 바닥 그림자가 벽을 타고 꺾여 올라가는 물리 법칙을 그대로 옮긴 도구입니다.",
      "Like a tailor's non-stretching cloth tape over curved shoulders paired with real flashlight shadow geometry at a hallway corner.",
    ),
    inToonstudio: t(
      "geodesic-garment-color-script.ts(끼임 0건 곡면 의복 래핑), perspective-shadow-opfs-scrubber.ts(2D 동차좌표 벽면 굴절 그림자), hdr-pq-ribbon-brush-lookat.ts(안구 ±28° 시선 협응)를 검증했습니다.",
      "Unit-verified across geodesic-garment-color-script.ts (0-pinch wrap), perspective-shadow-opfs-scrubber.ts (bent-wall shadow) and oculo-cephalic (±28° eye) gaze coordination.",
    ),
    chapters: ["web-3d-engine"],
    atlasIds: ["wave22-to-23-oculo-cephalic-bent-shadow-geodesic"],
  },
];
