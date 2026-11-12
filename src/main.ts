import { createPixiApp } from './render/pixiApp';

async function start(): Promise<void> {
  const container = document.getElementById('game');
  if (!container) throw new Error('The page is missing its #game element.');
  await createPixiApp(container);
}

function showFatalError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const screen = document.createElement('div');
  screen.className = 'fatal-error';
  const heading = document.createElement('h1');
  heading.textContent = 'Delta Horizon could not start';
  const detail = document.createElement('p');
  detail.textContent = message;
  screen.append(heading, detail);
  document.body.replaceChildren(screen);
}

start().catch((error: unknown) => {
  console.error(error);
  showFatalError(error);
});
