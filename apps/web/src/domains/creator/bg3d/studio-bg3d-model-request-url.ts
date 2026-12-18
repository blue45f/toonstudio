const PUBLIC_MODEL_PATH =
  /^\/(?!\/)[a-z0-9_./-]+\.(?:glb|vrm)$/iu;

export function studioBg3dModelRequestUrl(url: string, expectedSha256: string): string {
  // 외부 URL과 기존 쿼리·fragment는 원문을 유지한다.
  if (!PUBLIC_MODEL_PATH.test(url)) return url;
  if (url.split("/").includes("..")) throw new TypeError("invalid-model-request-path");
  const digest = /^(?:sha256:)?([0-9a-f]{64})$/u.exec(expectedSha256)?.[1];
  if (!digest) throw new TypeError("invalid-model-request-sha256");
  // 이미 내용주소인 모델 요청에는 중복 식별자를 붙이지 않는다.
  if (url.endsWith(`/${digest}.glb`) || url.endsWith(`/${digest}.vrm`)) return url;
  return `${url}?sha256=${digest}`;
}
