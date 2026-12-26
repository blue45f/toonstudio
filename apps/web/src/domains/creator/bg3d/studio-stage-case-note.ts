import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Object3D } from "three";

// 이 판본의 문자 돌출부만 실측했다. 같은 카탈로그 항목의 파일이 바뀌면 다시 맞춰야 한다.
const officeHash = "sha256:55dc1ff9b660849dc4b7c88248e639a6fc3470fbd39a600c5010276e585e4895";

/** 종이 단면과 사진, 붉은 실, 압정을 정점 색 한 장으로 묶어 텍스처·투명 정렬을 쓰지 않는다. */
function caseNoteGeometry() {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const tint = new Color();
  // 원본 GLB의 정면은 +X, 오른쪽은 -Z다. 종이 중앙에서 잰 mm를 장면 정규화 전에 적용한다.
  function vertex(u: number, v: number, depth: number, color: number) {
    const index = positions.length / 3;
    positions.push((depth - 141) / 1000, (v + 288) / 1000, (-12 - u) / 1000);
    tint.setHex(color);
    colors.push(tint.r, tint.g, tint.b);
    return index;
  }
  function quad(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, a, c, d);
  }
  function rectangle(u: number, v: number, depth: number, width: number, height: number,
    color: number, angle = 0, top = color) {
    const x = Math.cos(angle), y = Math.sin(angle);
    const corner = (a: number, b: number, shade: number) =>
      vertex(u + (x * a * width - y * b * height) / 2, v + (y * a * width + x * b * height) / 2, depth, shade);
    quad(corner(-1, -1, color), corner(1, -1, color), corner(1, 1, top), corner(-1, 1, top));
  }

  // 글자가 약 6mm 솟아 있어 옆에서도 보이지 않도록 뒤쪽은 게시판에 묻고 단면을 잇는다.
  const sides = [[-137, -24], [136, -25], [135, 25], [-136, 26]] as const;
  for (const [i, [u, v]] of sides.entries()) {
    const [a, b] = sides[(i + 1) % sides.length];
    quad(vertex(u, v, -10, 0x68412a), vertex(a, b, -10, 0x68412a),
      vertex(a, b, 0, 0xbf9261), vertex(u, v, 0, 0xbf9261));
  }
  const edge = sides.map(([u, v]) => vertex(u, v, 0, v > 0 ? 0xe4c18c : 0x98623e));
  quad(edge[0], edge[1], edge[2], edge[3]);
  rectangle(-0.5, 1, 0.45, 268, 46, 0xe3bd88, -0.003, 0xffe9bd);

  // 살짝 기울어진 증거 사진과 가로등 아래 건물 실루엣.
  rectangle(-103, -1, 0.95, 48, 37, 0xb48b5e, -0.07);
  rectangle(-104, 1, 1.45, 48, 37, 0xfff0cd, -0.07);
  rectangle(-104, 2, 2, 42, 28, 0xc6a37a, -0.07, 0x576078);
  rectangle(-104.5, -6, 2.55, 41, 11, 0x393043, -0.07);
  rectangle(-112, -1, 3.1, 11, 18, 0x493e48, -0.07);
  rectangle(-97, -3, 3.1, 13, 11, 0x302e3c, -0.07);
  rectangle(-113, 3, 3.6, 4, 3, 0xffd590, -0.07);
  rectangle(-96, -1, 3.6, 5, 3, 0xfbb967, -0.07);
  for (const y of [-13, -4, 5, 14]) rectangle(20, y, 1, 181, 0.85, 0xc9a575);
  rectangle(119, 8, 1, 12, 28, 0xbb6742, 0.04);

  function pin(u: number, v: number, depth: number) {
    const center = vertex(u, v, depth + 4, 0xf78a59);
    const rim: number[] = [];
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6;
      rim.push(vertex(u + 5.5 * Math.cos(angle), v + 5.5 * Math.sin(angle), depth, 0x822933));
    }
    for (let i = 0; i < rim.length; i++) indices.push(center, rim[i], rim[(i + 1) % rim.length]);
  }
  pin(-106, 15, 2.3);
  const clues = [[-58, 9], [18, -9], [93, 11]] as const;
  for (const [i, [u, v]] of clues.entries()) {
    const next = clues[i + 1];
    if (next) {
      const dx = next[0] - u, dy = next[1] - v;
      rectangle(u + dx / 2, v + dy / 2, 1.6, Math.hypot(dx, dy), 2, 0x9a413a, Math.atan2(dy, dx));
    }
    pin(u, v, 2.1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 원본 메시·재질·선택 면을 건드리지 않고 복제본 또는 인스턴스 묶음이 자원을 소유한다. */
export function createStageCaseNote(root: Object3D, hash: string | undefined) {
  if (hash !== officeHash) return;
  const source = root.getObjectByProperty("isMesh", true);
  if (!source) return;
  const mesh = new Mesh(caseNoteGeometry(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  mesh.name = "사건 메모";
  mesh.castShadow = source.castShadow;
  mesh.receiveShadow = source.receiveShadow;
  mesh.layers.mask = source.layers.mask;
  mesh.raycast = () => undefined;
  function dispose() {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  return { mesh, dispose };
}

export function attachStageCaseNote(root: Object3D, hash: string | undefined) {
  const note = createStageCaseNote(root, hash);
  if (!note) return;
  root.add(note.mesh);
  return note.dispose;
}
