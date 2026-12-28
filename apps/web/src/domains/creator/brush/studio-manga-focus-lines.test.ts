import { describe, it, expect, vi } from "vitest";

import {
  generateStudioMangaLinesPathData,
  renderStudioMangaLinesToCanvas,
  applyStudioMangaFocusLinesFilter,
  type StudioMangaFocusLinesSettings,
} from "./studio-manga-focus-lines";

describe('StudioMangaFocusLines', () => {
  const baseSettings: StudioMangaFocusLinesSettings = {
    kind: 'radial-focus',
    centerX: 0.5,
    centerY: 0.5,
    innerRadius: 0.2,
    outerRadius: 0.9,
    density: 0.5,
    lineWidth: 5,
    irregularity: 0.5,
    angle: Math.PI / 4,
    color: '#000000',
    seed: 12345,
  };

  it('generates deterministic path data', () => {
    const path1 = generateStudioMangaLinesPathData(1000, 1000, baseSettings);
    const path2 = generateStudioMangaLinesPathData(1000, 1000, baseSettings);
    
    expect(path1).toBe(path2);
    expect(path1.length).toBeGreaterThan(0);
  });

  it('generates different paths for different seeds', () => {
    const path1 = generateStudioMangaLinesPathData(1000, 1000, baseSettings);
    const path2 = generateStudioMangaLinesPathData(1000, 1000, { ...baseSettings, seed: 99999 });
    
    expect(path1).not.toBe(path2);
  });

  it('supports radial-focus kind', () => {
    const path = generateStudioMangaLinesPathData(800, 600, { ...baseSettings, kind: 'radial-focus' });
    expect(path).toContain('M');
    expect(path).toContain('L');
    expect(path).toContain('Z');
  });

  it('supports parallel-speed kind', () => {
    const path = generateStudioMangaLinesPathData(800, 600, { ...baseSettings, kind: 'parallel-speed' });
    expect(path).toContain('M');
  });

  it('supports burst-flash kind', () => {
    const path = generateStudioMangaLinesPathData(800, 600, { ...baseSettings, kind: 'burst-flash' });
    expect(path).toContain('M');
  });

  it('bounds output coordinates within reasonable ranges', () => {
    const path = generateStudioMangaLinesPathData(100, 100, baseSettings);
    // Extract numbers from the SVG path
    const numbers = [...path.matchAll(/-?\d+(\.\d+)?/g)].map(m => parseFloat(m[0]));
    
    for (const num of numbers) {
      expect(Number.isFinite(num)).toBe(true);
      expect(Math.abs(num)).toBeLessThan(10000); 
    }
  });

  it('filter pixel modification preserves alpha or runs correctly', () => {
    const width = 10;
    const height = 10;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i++) {
      data[i] = i % 4 === 3 ? 255 : 0; // Solid alpha
    }
    
    // Create ImageData mock if not available in vitest environment
    let ImageDataCtor;
    if (typeof ImageData !== 'undefined') {
      ImageDataCtor = ImageData;
    } else {
      ImageDataCtor = class ImageDataMock {
        data: Uint8ClampedArray;
        width: number;
        height: number;
        constructor(data: Uint8ClampedArray, width: number, height: number) {
          this.data = data;
          this.width = width;
          this.height = height;
        }
      } as any;
      (global as any).ImageData = ImageDataCtor;
    }

    const source = new ImageDataCtor(data, width, height) as ImageData;

    // We can mock OffscreenCanvas or let the fallback run
    if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') {
       (global as any).document = {
         createElement: vi.fn().mockReturnValue({
           width: 10,
           height: 10,
           getContext: vi.fn().mockReturnValue({
             putImageData: vi.fn(),
             fill: vi.fn(),
             getImageData: vi.fn().mockReturnValue(new ImageDataCtor(data, width, height))
           })
         })
       };
    } else if (typeof document !== 'undefined') {
        // Mock for happy-dom/jsdom if canvas lacks full features
        const originalCreateElement = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
          if (tag === 'canvas') {
            return {
              width: 10,
              height: 10,
              getContext: () => ({
                save: vi.fn(),
                restore: vi.fn(),
                putImageData: vi.fn(),
                fill: vi.fn(),
                getImageData: vi.fn().mockReturnValue(new ImageDataCtor(data, width, height))
              })
            } as unknown as HTMLCanvasElement;
          }
          return originalCreateElement(tag);
        });
     }

    // We also mock Path2D to prevent errors in purely nodish environments without canvas polyfills
    if (typeof Path2D === 'undefined') {
      (global as unknown as Record<string, unknown>).Path2D = class Path2DMock {
        constructor(_path?: string) {}
      };
    }

    const result = applyStudioMangaFocusLinesFilter(source, baseSettings);
    expect(result).toBeDefined();
    expect(result.width).toBe(width);
    expect(result.height).toBe(height);
  });

  it('renders onto canvas context cleanly', () => {
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;

    expect(() => renderStudioMangaLinesToCanvas(mockCtx, 800, 600, baseSettings)).not.toThrow();
    expect(mockCtx.save).toHaveBeenCalled();
    expect(mockCtx.restore).toHaveBeenCalled();
  });

  it('matches the unhoisted reference path string bit-for-bit across all line kinds', () => {
    const reference = (width: number, height: number, settings: StudioMangaFocusLinesSettings): string => {
      let a = settings.seed;
      const rand = () => {
        let t = (a += 0x6d2b79f5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      let path = '';
      const cx = settings.centerX * width;
      const cy = settings.centerY * height;
      const maxDim = Math.max(width, height);
      const rInner = settings.innerRadius * maxDim;
      const rOuter = settings.outerRadius * maxDim;
      const numLines = Math.floor(20 + settings.density * 380);
      if (settings.kind === 'radial-focus' || settings.kind === 'burst-flash') {
        for (let i = 0; i < numLines; i++) {
          const angle = (i / numLines) * Math.PI * 2 + rand() * settings.irregularity * ((Math.PI * 2) / numLines);
          const startR = rInner + rand() * settings.irregularity * (rOuter - rInner) * (settings.kind === 'radial-focus' ? 0.5 : 0.8);
          const sx = cx + Math.cos(angle) * startR, sy = cy + Math.sin(angle) * startR;
          const ex = cx + Math.cos(angle) * rOuter, ey = cy + Math.sin(angle) * rOuter;
          const w = settings.lineWidth * (1 + rand() * settings.irregularity);
          const p = angle + Math.PI / 2;
          path += `M ${sx.toFixed(2)},${sy.toFixed(2)} L ${(ex + (Math.cos(p) * w) / 2).toFixed(2)},${(ey + (Math.sin(p) * w) / 2).toFixed(2)} L ${(ex - (Math.cos(p) * w) / 2).toFixed(2)},${(ey - (Math.sin(p) * w) / 2).toFixed(2)} Z `;
        }
      } else {
        const angle = settings.angle, p = angle + Math.PI / 2, diag = Math.sqrt(width * width + height * height);
        const cw = width / 2, ch = height / 2;
        for (let i = 0; i < numLines; i++) {
          const pp = (rand() - 0.5) * diag * 1.5;
          const ps = (rand() - 0.5) * diag * settings.irregularity;
          const pe = ps + diag * (0.5 + rand() * 0.5);
          const sx = cw + Math.cos(p) * pp + Math.cos(angle) * ps, sy = ch + Math.sin(p) * pp + Math.sin(angle) * ps;
          const ex = cw + Math.cos(p) * pp + Math.cos(angle) * pe, ey = ch + Math.sin(p) * pp + Math.sin(angle) * pe;
          const w = settings.lineWidth * (1 + rand() * settings.irregularity);
          path += `M ${ex.toFixed(2)},${ey.toFixed(2)} L ${(sx + (Math.cos(p) * w) / 2).toFixed(2)},${(sy + (Math.sin(p) * w) / 2).toFixed(2)} L ${(sx - (Math.cos(p) * w) / 2).toFixed(2)},${(sy - (Math.sin(p) * w) / 2).toFixed(2)} Z `;
        }
      }
      return path.trim();
    };
    for (const kind of ['radial-focus', 'burst-flash', 'parallel-speed'] as const) {
      const settings = { ...baseSettings, kind, angle: 0.73, seed: 4242 };
      expect(generateStudioMangaLinesPathData(800, 600, settings)).toBe(reference(800, 600, settings));
    }
  });
});
