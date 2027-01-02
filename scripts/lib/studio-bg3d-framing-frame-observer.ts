/** Browser-verifier-only observer. Injected before navigation; not imported by the product. */
export interface StudioFramingFrame {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
  /** 24-bit packed depth (RGBA), same bottom-up pixel coordinates as color. */
  readonly depth: ArrayLike<number>;
}

interface EncodedFrame {
  readonly width: number;
  readonly height: number;
  readonly rgba: string;
  readonly depth: string;
}
interface StudioFramingObserver {
  arm(expectedButton: string | null): void;
  ready(): boolean;
  take(canvas: HTMLCanvasElement): EncodedFrame;
  stop(): void;
}

declare global {
  interface Window { __studioVerifierFramingObserver?: StudioFramingObserver }
}

/**
 * Observe completed default-framebuffer draws in the real animation callback, before compositing
 * discards its depth buffer. Never request/apply a camera, alter a model, or load product internals.
 * A receipt is unavailable when no matching real draw occurs or depth cannot be read safely.
 */
export function installStudioFramingObserver(): void {
  if (window.__studioVerifierFramingObserver) return;
  type RawFrame = { width: number; height: number; rgba: Uint8Array; depth: Uint8Array };
  type Request = {
    expectedButton: string | null;
    frame?: RawFrame;
    canvas?: HTMLCanvasElement;
    error?: string;
    lastError?: string;
    consecutiveErrors: number;
    stale: boolean;
  };
  let request: Request | null = null;
  let reading = false, inFrame = false;
  const dirty = new Set<WebGL2RenderingContext>();
  const nativeRaf = window.requestAnimationFrame;
  const prototype = WebGL2RenderingContext.prototype;
  const names = ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"] as const;
  const wrappers: Array<{ name: typeof names[number]; original: (...args: number[]) => void; wrapped: (...args: number[]) => void }> = [];
  const viewport = (canvas: HTMLCanvasElement) => canvas.closest('[data-testid="studio-bg3d-viewport"]');
  const matches = (ctx: WebGL2RenderingContext): ctx is WebGL2RenderingContext & { canvas: HTMLCanvasElement } =>
    ctx.canvas instanceof HTMLCanvasElement && viewport(ctx.canvas)?.querySelector("canvas") === ctx.canvas;
  const encode = (data: Uint8Array) => {
    let binary = "";
    for (let i = 0; i < data.length; i += 16_384) binary += String.fromCharCode(...data.subarray(i, i + 16_384));
    return btoa(binary);
  };

  const readFrame = (gl: WebGL2RenderingContext): RawFrame => {
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    if (gl.isContextLost() || width < 1 || height < 1 || width * height > 16_777_216 ||
        gl.getParameter(gl.DEPTH_BITS) !== 24 || gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE) ||
        gl.getQuery(gl.ANY_SAMPLES_PASSED, gl.CURRENT_QUERY) || gl.getQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, gl.CURRENT_QUERY) || gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) !== null ||
        gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) !== null) {
      throw new Error("실제 24비트 깊이가 있는 WebGL2 기본 프레임버퍼가 필요해요.");
    }
    // Preserve every binding/state touched below; no product renderer cache is invalidated.
    const old = {
      read: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
      draw: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
      active: gl.getParameter(gl.ACTIVE_TEXTURE) as number,
      texture: gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null,
      sampler: gl.getParameter(gl.SAMPLER_BINDING) as WebGLSampler | null,
      program: gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null,
      vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null,
      viewport: gl.getParameter(gl.VIEWPORT) as Int32Array,
      mask: gl.getParameter(gl.COLOR_WRITEMASK) as boolean[],
      pack: gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null,
      packAlignment: gl.getParameter(gl.PACK_ALIGNMENT) as number,
      packRowLength: gl.getParameter(gl.PACK_ROW_LENGTH) as number,
      packSkipPixels: gl.getParameter(gl.PACK_SKIP_PIXELS) as number,
      packSkipRows: gl.getParameter(gl.PACK_SKIP_ROWS) as number,
    };
    const capabilities = [gl.BLEND, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.DITHER, gl.CULL_FACE, gl.RASTERIZER_DISCARD];
    const enabled = capabilities.map(capability => gl.isEnabled(capability));
    const depthF = gl.createFramebuffer(), colorF = gl.createFramebuffer();
    const depthT = gl.createTexture(), colorT = gl.createTexture();
    const vertex = gl.createShader(gl.VERTEX_SHADER), fragment = gl.createShader(gl.FRAGMENT_SHADER);
    const program = gl.createProgram(), vao = gl.createVertexArray();
    const color = new Uint8Array(width * height * 4), depth = new Uint8Array(color.length);
    try {
      if (!depthF || !colorF || !depthT || !colorT || !vertex || !fragment || !program || !vao) throw new Error("3D 구도 검증 버퍼를 할당하지 못했어요.");
      if (gl.getError() !== gl.NO_ERROR) throw new Error("3D 구도 검사 전에 WebGL 오류가 발생했어요.");
      // Both reads use the same framebuffer, same resolution and native bottom-up orientation.
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1); gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.PACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.PACK_SKIP_ROWS, 0);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, color);
      // Chromium implements default 24-bit depth as DEPTH24_STENCIL8 even for stencil:false.
      // Never fall back to an unrelated offscreen depth camera if the exact blit fails.
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, depthF); gl.bindTexture(gl.TEXTURE_2D, depthT);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH24_STENCIL8, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.TEXTURE_2D, depthT, 0);
      gl.drawBuffers([gl.NONE]);
      gl.disable(gl.SCISSOR_TEST); // blit obeys the active scissor; read the complete backing frame.
      if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("깊이 프레임버퍼를 완성하지 못했어요.");
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      if (gl.getError() !== gl.NO_ERROR) throw new Error("실제 화면의 깊이를 복사하지 못했어요.");
      gl.shaderSource(vertex, "#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}");
      gl.shaderSource(fragment, "#version 300 es\nprecision highp float;precision highp int;uniform highp sampler2D t;out vec4 c;void main(){uint d=uint(round(texelFetch(t,ivec2(gl_FragCoord.xy),0).r*16777215.0));c=vec4(float((d>>16u)&255u),float((d>>8u)&255u),float(d&255u),255.0)/255.0;}");
      gl.compileShader(vertex); gl.compileShader(fragment);
      gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("깊이 읽기 셰이더 생성에 실패했어요.");
      gl.bindFramebuffer(gl.FRAMEBUFFER, colorF); gl.bindTexture(gl.TEXTURE_2D, colorT);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorT, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("깊이 읽기 프레임버퍼를 완성하지 못했어요.");
      capabilities.forEach(capability => gl.disable(capability));
      gl.viewport(0, 0, width, height); gl.colorMask(true, true, true, true);
      gl.useProgram(program); gl.bindVertexArray(vao); gl.bindTexture(gl.TEXTURE_2D, depthT);
      const unit = old.active - gl.TEXTURE0;
      gl.bindSampler(unit, null); gl.uniform1i(gl.getUniformLocation(program, "t"), unit);
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, depth);
      if (gl.getError() !== gl.NO_ERROR) throw new Error("실제 화면 깊이를 읽지 못했어요.");
    } finally {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old.read); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, old.draw);
      gl.activeTexture(old.active); gl.bindTexture(gl.TEXTURE_2D, old.texture); gl.bindSampler(old.active - gl.TEXTURE0, old.sampler);
      gl.useProgram(old.program); gl.bindVertexArray(old.vao);
      gl.viewport(old.viewport[0]!, old.viewport[1]!, old.viewport[2]!, old.viewport[3]!);
      gl.colorMask(old.mask[0]!, old.mask[1]!, old.mask[2]!, old.mask[3]!);
      capabilities.forEach((capability, index) => enabled[index] ? gl.enable(capability) : gl.disable(capability));
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, old.pack);
      gl.pixelStorei(gl.PACK_ALIGNMENT, old.packAlignment); gl.pixelStorei(gl.PACK_ROW_LENGTH, old.packRowLength);
      gl.pixelStorei(gl.PACK_SKIP_PIXELS, old.packSkipPixels); gl.pixelStorei(gl.PACK_SKIP_ROWS, old.packSkipRows);
      gl.deleteFramebuffer(depthF); gl.deleteFramebuffer(colorF); gl.deleteTexture(depthT); gl.deleteTexture(colorT);
      gl.deleteProgram(program); gl.deleteShader(vertex); gl.deleteShader(fragment); gl.deleteVertexArray(vao);
    }
    if (gl.getError() !== gl.NO_ERROR) throw new Error("3D 화면 읽기 후 WebGL 상태 복원에 실패했어요.");
    return { width, height, rgba: color, depth };
  };

  for (const name of names) {
    const original = prototype[name] as (...args: number[]) => void;
    const wrapped = function(this: WebGL2RenderingContext, ...args: number[]) {
      Reflect.apply(original, this, args);
      if (request && inFrame && !reading && !dirty.has(this) && matches(this) && this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) === null) dirty.add(this);
    };
    wrappers.push({ name, original, wrapped });
    Object.defineProperty(prototype, name, { value: wrapped, configurable: true, writable: true });
  }
  const raf = function(callback: FrameRequestCallback): number {
    return nativeRaf.call(window, time => {
      dirty.clear(); inFrame = true;
      try { callback(time); }
      finally { inFrame = false; }
      const pending = request;
      if (!pending || reading || !dirty.size) return;
      const drawn = [...dirty]; dirty.clear();
      const gl = drawn.find(matches);
      if (!gl) return;
      // Any newer native draw invalidates a receipt. Never return an old frame after the
      // browser has already rendered another one, including while the layer label settles.
      pending.stale = true;
      const modal = viewport(gl.canvas)?.closest('[role="dialog"]');
      if (pending.expectedButton && ![...(modal?.querySelectorAll("button[aria-label]") ?? [])]
        .some(button => button.getAttribute("aria-label") === pending.expectedButton)) return;
      reading = true;
      try {
        pending.frame = readFrame(gl);
        pending.canvas = gl.canvas;
        pending.stale = false;
        pending.consecutiveErrors = 0;
        pending.error = undefined;
        pending.lastError = undefined;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        pending.consecutiveErrors += 1;
        pending.lastError = message;
        pending.frame = undefined;
        if (pending.consecutiveErrors >= 5) pending.error = message;
      } finally { reading = false; }
    });
  };
  window.requestAnimationFrame = raf;
  window.__studioVerifierFramingObserver = {
    arm(expectedButton) {
      dirty.clear(); request = { expectedButton, consecutiveErrors: 0, stale: false };
    },
    ready() { return Boolean(request?.error || (request?.frame && !request.stale)); },
    take(canvas) {
      const pending = request; request = null; dirty.clear();
      if (!pending || pending.error || pending.stale || !pending.frame || pending.canvas !== canvas ||
          pending.frame.width !== canvas.width || pending.frame.height !== canvas.height) {
        throw new Error(pending?.error ?? pending?.lastError ?? "현재 캔버스 크기와 일치하는 실제 렌더 프레임이 없어요.");
      }
      const { width, height, rgba, depth } = pending.frame;
      return { width, height, rgba: encode(rgba), depth: encode(depth) };
    },
    stop() {
      request = null; dirty.clear();
      if (window.requestAnimationFrame === raf) window.requestAnimationFrame = nativeRaf;
      for (const { name, original, wrapped } of wrappers) if (prototype[name] === wrapped) {
        Object.defineProperty(prototype, name, { value: original, configurable: true, writable: true });
      }
      delete window.__studioVerifierFramingObserver;
    },
  };
}

/** tsx/esbuild retains function names with a local helper; keep it inside the init script. */
export function buildStudioFramingObserverInitScript(): string {
  return `(() => { const __name = (value) => value; (${installStudioFramingObserver.toString()})(); })();`;
}
