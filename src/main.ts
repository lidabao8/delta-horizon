import { startGame } from './app/game';
import { showErrorScreen } from './ui/errorScreen';

const root = document.getElementById('game');

startGame(root ?? document.body).catch((error: unknown) => {
  console.error(error);
  showErrorScreen(error);
});
