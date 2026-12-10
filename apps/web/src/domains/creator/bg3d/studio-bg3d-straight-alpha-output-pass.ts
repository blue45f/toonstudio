import * as THREE from "three";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const OUTPUT_SHADER_SAMPLE_STATEMENT = "gl_FragColor = texture2D( tDiffuse, vUv );";

/**
 * Three's normal alpha blending stores a premultiplied linear RGB composite in a transparent render
 * target. Studio's raster contract is straight alpha, so restore straight linear RGB before the
 * inherited OutputPass applies tone mapping and the sRGB transfer function.
 */
export const STUDIO_BG3D_LINEAR_UNPREMULTIPLY_SHADER_CHUNK = /* glsl */ `
			if ( gl_FragColor.a > 0.0 ) {

				gl_FragColor.rgb /= gl_FragColor.a;

			} else {

				gl_FragColor.rgb = vec3( 0.0 );

			}
`;

/** Creates an OutputPass whose readback satisfies Studio's non-premultiplied RGBA contract. */
export function createStudioBg3dStraightAlphaOutputPass(options: { readonly premultiplyOutput?: boolean } = {}): OutputPass {
  const pass = new OutputPass();
  const source = pass.material.fragmentShader;
  const firstSample = source.indexOf(OUTPUT_SHADER_SAMPLE_STATEMENT);
  if (
    firstSample < 0 ||
    source.indexOf(OUTPUT_SHADER_SAMPLE_STATEMENT, firstSample + OUTPUT_SHADER_SAMPLE_STATEMENT.length) >= 0
  ) {
    pass.material.dispose();
    throw new Error("Three OutputPass shader contract changed; straight-alpha capture is unavailable.");
  }
  pass.material.name = "Studio straight-alpha output";
  // 직선 알파를 대상 버퍼에 그대로 기록해야 배경 투명 픽셀과 경계 알파가 기존 버퍼 색과 섞이지 않는다.
  pass.material.blending = THREE.NoBlending;
  pass.material.transparent = false;
  pass.material.fragmentShader = source.replace(
    OUTPUT_SHADER_SAMPLE_STATEMENT,
    `${OUTPUT_SHADER_SAMPLE_STATEMENT}${STUDIO_BG3D_LINEAR_UNPREMULTIPLY_SHADER_CHUNK}`
  );
  if (options.premultiplyOutput) {
    // 브라우저의 premultiplied-alpha canvas에는 표시색 전환 뒤 다시 alpha를 곱한다.
    const end = pass.material.fragmentShader.lastIndexOf("}");
    pass.material.fragmentShader = `${pass.material.fragmentShader.slice(0, end)}gl_FragColor.rgb *= gl_FragColor.a;\n${pass.material.fragmentShader.slice(end)}`;
  }
  pass.material.needsUpdate = true;
  return pass;
}
