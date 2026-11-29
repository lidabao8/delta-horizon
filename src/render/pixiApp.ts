import { Application } from 'pixi.js';

const BACKGROUND_COLOR = 0x05070d;

/**
 * Creates the PixiJS application and puts its canvas in `container`.
 * The canvas fills the window, follows resizes and renders at the device
 * pixel ratio, including when that ratio changes (browser zoom, or the
 * window moving to another display). Nothing is drawn until the caller
 * calls `app.render()`.
 */
export async function createPixiApp(container: HTMLElement): Promise<Application> {
  const app = new Application();
  await app.init({
    background: BACKGROUND_COLOR,
    resizeTo: window,
    resolution: window.devicePixelRatio,
    autoDensity: true,
    antialias: true,
    // Milestone LF: the part-lighting filter is a WebGL shader.
    preference: 'webgl',
    // The game's own loop decides when to draw.
    autoStart: false,
  });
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
        app.renderer.resolution = window.devicePixelRatio;
        app.resize();
        watch();
      },
      { once: true },
    );
  };
  watch();
}
