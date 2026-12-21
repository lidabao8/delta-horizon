import { Application } from 'pixi.js';
import { registerMonotoneFill } from './monotoneFill';

const BACKGROUND_COLOR = 0x05070d;

/**
 * Creates the PixiJS application and puts its canvas in `container`.
 * The canvas fills the window, follows resizes and renders at the device
 * pixel ratio, including when that ratio changes (browser zoom, or the
 * window moving to another display). Nothing is drawn until the caller
 * calls `app.render()`.
 */
/**
 * Milestone LF: the canvas draws above the screen's own pixel density (supersampling) and the browser scales it down, so
 * every edge, line and part picture is smoother and sharper. `renderScale` is 1.5 at High quality, 1.25 at Medium, 1 at Low.
 */
let renderScale = 1.5;
const renderResolution = (): number => Math.min(4, window.devicePixelRatio * renderScale);

/** Applies the graphics quality's supersampling to a running app. */
export function setRenderScale(app: Application, scale: number): void {
  if (scale === renderScale) return;
  renderScale = scale;
  app.renderer.resolution = renderResolution();
  app.resize();
}

export async function createPixiApp(container: HTMLElement): Promise<Application> {
  // 2026-12-13 speed pass: big outlines cut into triangles in one sweep where they can be (`monotoneFill.ts`).
  registerMonotoneFill();
  const app = new Application();
  await app.init({
    background: BACKGROUND_COLOR,
    // 3D look plan, L1 (2026-12-21): the canvas is made able to be see-through (the context needs it from the start), so the 3D
    // view can show under it; it is drawn opaque below unless the 3D look is on.
    backgroundAlpha: 0,
    resizeTo: window,
    resolution: renderResolution(),
    autoDensity: true,
    antialias: true,
    // Milestone LF: the part-lighting filter is a WebGL shader.
    preference: 'webgl',
    // The game's own loop decides when to draw.
    autoStart: false,
  });
  app.renderer.background.alpha = 1;
  container.appendChild(app.canvas);
  followDevicePixelRatio(app);
  return app;
}

function followDevicePixelRatio(app: Application): void {
  const watch = (): void => {
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener(
      'change',
      () => {
        app.renderer.resolution = renderResolution();
        app.resize();
        watch();
      },
      { once: true },
    );
  };
  watch();
}
