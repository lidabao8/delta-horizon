import type { GameRecord, SaveSummary } from '../app/storage/gameStore';
import { TextCell, el } from './dom';
import { MODE_NAMES, numberedNames } from './gameList';
import { formatGameDate } from './format';
import {
  attachMenuNavigation,
  canClaimMenuFocus,
  hasOpenDialogOutside,
  isElementVisible,
  visibleNavItems,
} from './menuNav';
import type { GameExtras } from '../sim/career/rules';
import type { Overlay } from './overlay';

export interface MainMenuActions {
  /** Continues the most recently played game from its latest save. */
  continueGame(): void;
  /** Opens one game at its latest save. */
  playGame(game: GameRecord): void;
  /** Starts a game: a Career (funds, science, research) or a Sandbox (everything unlocked). */
  newGame(
    name: string,
    kind: 'career' | 'sandbox' | 'science',
    preset: 'relaxed' | 'standard' | 'hardcore',
    heatMultiplier: number,
    engineHeat: boolean,
    /** The extras of the dialog: costs, science, reliability, RCS, and the sandbox cheats (which a career or a science game ignores). */
    extras?: GameExtras,
  ): void;
  /** The heat multiplier a preset sets (the slider starts there). */
  presetHeatMultiplier(preset: 'relaxed' | 'standard' | 'hardcore'): number;
  openSettings(): void;
  listGames(): Promise<GameRecord[]>;
  listSaves(gameId: string): Promise<SaveSummary[]>;
  loadSave(game: GameRecord, saveId: string): Promise<void>;
  deleteSave(saveId: string): Promise<void>;
  deleteGame(gameId: string): Promise<void>;
  exportGame(gameId: string): Promise<void>;
  importGame(): Promise<string | null>;
  exportDesigns(): Promise<void>;
  importDesigns(): Promise<string | null>;
}

const smallButton = (label: string, onClick: () => void): HTMLButtonElement => {
  const button = el('button', 'button button-small', label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
};

const when = (savedAt: number): string =>
  new Date(savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** A game's saves as a list, each with Load (Play in the main menu) and Delete. Used by the main menu and the in-game load screen. */
export async function savesList(
  game: GameRecord,
  dayLengthS: number,
  actions: Pick<MainMenuActions, 'listSaves' | 'loadSave' | 'deleteSave'>,
  onError: (message: string) => void,
  refresh: () => void,
  /** The per-save button's label: Play from the main menu, Load in a game. */
  openLabel = 'Load',
): Promise<HTMLElement> {
  const list = el('div', 'library-list');
  const saves = await actions.listSaves(game.id);
  if (saves.length === 0) list.append(el('div', 'builder-empty', 'This game has no saves yet.'));
  for (const save of saves) {
    const row = el('div', 'library-item');
    const text = el('div', 'library-name');
    text.append(
      el('div', undefined, save.name),
      el('div', 'library-tag', `${formatGameDate(save.gameTimeS, dayLengthS)} · saved ${when(save.savedAt)}`),
    );
    row.append(
      text,
      smallButton(openLabel, () => {
        actions.loadSave(game, save.id).catch((error: unknown) => onError(error instanceof Error ? error.message : String(error)));
      }),
      smallButton('Delete', () => {
        actions.deleteSave(save.id).then(refresh, (error: unknown) => onError(String(error)));
      }),
    );
    list.append(row);
  }
  return list;
}

/** The main menu: continue, new game, saved games, and moving games and designs in and out as files. */
export class MainMenu {
  readonly element = el('div', 'space-center main-menu');
  private readonly continueButton: HTMLButtonElement;
  private readonly newGameButton: HTMLButtonElement;
  private readonly primaryDivider: HTMLDivElement;
  private readonly navButtons: readonly HTMLButtonElement[];
  private readonly continueNote: TextCell;
  private readonly detachNav: () => void;
  private readonly scene = el('div', 'main-menu-scene');
  private readonly sceneEra = el('div', 'main-menu-scene-era');
  private readonly sceneTitle = el('div', 'main-menu-scene-title');
  private readonly sceneDots = el('div', 'main-menu-scene-dots');
  private sceneTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly overlay: Overlay,
    private readonly dayLengthS: number,
    private readonly actions: MainMenuActions,
  ) {
    const panel = el('div', 'main-menu-panel');
    const body = el('div', 'main-menu-body');
    const header = el('header', 'main-menu-header');
    // 2026-12-18 (the user: make the main menu look better): a wide-set title over a thin glowing horizon line.
    const title = el('h1', 'main-menu-title');
    title.setAttribute('aria-label', 'Delta Horizon');
    title.append(el('span', 'main-menu-title-word', 'Delta'), el('span', 'main-menu-title-word', 'Horizon'));
    header.append(
      title,
      el('div', 'main-menu-horizon'),
      el('div', 'main-menu-tagline', 'Build a rocket. Reach orbit. Explore the worlds of Halcyon, and the stars beyond.'),
    );

    const makeButton = (label: string, onClick: () => void, extraClass = ''): HTMLButtonElement => {
      const button = el('button', extraClass ? `button ${extraClass}` : 'button', label);
      button.type = 'button';
      button.addEventListener('click', onClick);
      return button;
    };
    this.continueButton = makeButton('Continue', actions.continueGame, 'button-primary');
    this.newGameButton = makeButton('New game', () => this.showNewGame());
    const loadGameButton = makeButton('Saved games', () => void this.showGames());
    const settingsButton = makeButton('Settings', actions.openSettings, 'main-menu-btn-utility');
    const filesButton = makeButton('Import and export', () => this.showFiles(), 'main-menu-btn-utility');
    this.navButtons = [this.continueButton, this.newGameButton, loadGameButton, settingsButton, filesButton];

    const note = el('div', 'main-menu-note');
    this.continueNote = new TextCell(note);
    this.primaryDivider = el('div', 'main-menu-divider');
    const utilityDivider = el('div', 'main-menu-divider');

    const column = el('nav', 'main-menu-buttons');
    column.setAttribute('aria-label', 'Main menu');
    column.append(
      this.continueButton,
      note,
      this.primaryDivider,
      this.newGameButton,
      loadGameButton,
      utilityDivider,
      settingsButton,
      filesButton,
    );
    body.append(header, column);

    const footer = el('footer', 'main-menu-footer');
    const hint = (keyText: string, label: string): HTMLSpanElement => {
      const item = el('span', 'main-menu-hint');
      item.append(el('span', 'main-menu-key', keyText), el('span', undefined, label));
      return item;
    };
    footer.append(hint('↑↓', 'Navigate'), hint('Enter', 'Select'));

    panel.append(body, footer);
    // The scene behind the menu: its name and the stage of the game it is from, with a dot for each scene.
    this.scene.setAttribute('aria-hidden', 'true');
    this.scene.append(this.sceneEra, this.sceneTitle, this.sceneDots);
    this.element.append(panel, this.scene);
    this.detachNav = attachMenuNavigation(this.element, () => this.navButtons);
  }

  /** Refreshes the Continue button and primary hierarchy for the most recently played game. */
  async refresh(): Promise<void> {
    const latest = (await this.actions.listGames())[0];
    const hasSave = Boolean(latest);
    this.continueButton.hidden = !hasSave;
    this.primaryDivider.hidden = !hasSave;
    this.setPrimaryButton(hasSave ? this.continueButton : this.newGameButton);
    this.continueNote.set(latest ? `${latest.name} · last played ${when(latest.lastPlayedAt)}` : 'No saved games yet.');
    this.focusPrimary();
  }

  /** Moves focus to the primary visible menu action when the menu is active and nothing else holds focus. */
  focusPrimary(): void {
    if (!isElementVisible(this.element) || hasOpenDialogOutside(this.element) || !canClaimMenuFocus(this.element)) {
      return;
    }
    const visible = visibleNavItems(this.navButtons);
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active && visible.some((button) => button === active)) return;
    visible[0]?.focus();
  }

  /** Names the scene behind the menu (2026-12-18): the old name fades out and the new one in. */
  showScene(caption: { readonly title: string; readonly era: string; readonly index: number; readonly count: number }): void {
    if (this.sceneTimer !== null) clearTimeout(this.sceneTimer);
    const write = (): void => {
      this.sceneEra.textContent = caption.era;
      this.sceneTitle.textContent = caption.title;
      if (this.sceneDots.childElementCount !== caption.count) {
        this.sceneDots.replaceChildren(...Array.from({ length: caption.count }, () => el('span', 'main-menu-scene-dot')));
      }
      Array.from(this.sceneDots.children).forEach((dot, index) => dot.classList.toggle('is-current', index === caption.index));
      this.scene.classList.remove('is-changing');
      this.sceneTimer = null;
    };
    if (!this.sceneTitle.textContent) {
      write();
      return;
    }
    this.scene.classList.add('is-changing');
    this.sceneTimer = setTimeout(write, 450);
  }

  /** Releases the keyboard listener when the main menu is torn down. */
  destroy(): void {
    this.detachNav();
  }

  private setPrimaryButton(primary: HTMLButtonElement): void {
    for (const button of this.navButtons) {
      button.classList.toggle('button-primary', button === primary);
    }
  }

  private close = (): void => {
    this.overlay.hide();
    void this.refresh();
  };

  private showNewGame(): void {
    const input = el('input', 'builder-name');
    input.type = 'text';
    input.maxLength = 40;
    input.value = 'My space program';
    const rulesSelect = el('select', 'builder-name');
    for (const [value, text] of [
      ['relaxed', 'Relaxed: bigger rewards, cheaper parts, 1.5x starting funds'],
      ['standard', 'Standard'],
      ['hardcore', 'Hardcore: smaller rewards, dearer parts, half the starting funds, no reverting or quickloading'],
    ] as const) {
      const option = el('option', '', text);
      option.value = value;
      rulesSelect.append(option);
    }
    rulesSelect.value = 'standard';
    const rulesLabel = el('label', 'overlay-field');
    rulesLabel.append(el('span', 'readout-label', 'Rules (career; fixed once the game starts)'), rulesSelect);
    const preset = (): 'relaxed' | 'standard' | 'hardcore' => rulesSelect.value as 'relaxed' | 'standard' | 'hardcore';
    // The heat slider (0 to 2) starts at the preset's value; moving it away from that makes the rules Custom.
    const heatSlider = el('input', 'overlay-slider');
    heatSlider.type = 'range';
    heatSlider.min = '0';
    heatSlider.max = '2';
    heatSlider.step = '0.05';
    heatSlider.value = String(this.actions.presetHeatMultiplier('standard'));
    const heatText = el('span', 'readout-value');
    const showHeat = (): void => {
      const value = Number(heatSlider.value);
      heatText.textContent = value === 0 ? 'off: nothing overheats' : `${value.toFixed(2)}x${value === this.actions.presetHeatMultiplier(preset()) ? '' : ' (custom rules)'}`;
    };
    rulesSelect.addEventListener('change', () => {
      heatSlider.value = String(this.actions.presetHeatMultiplier(preset()));
      showHeat();
    });
    heatSlider.addEventListener('input', showHeat);
    showHeat();
    const heatLabel = el('label', 'overlay-field');
    heatLabel.append(el('span', 'readout-label', 'Heat from re-entry (0 = none, 1 = standard, 2 = double)'), heatSlider, heatText);
    const engineHeat = el('input');
    engineHeat.type = 'checkbox';
    engineHeat.checked = true;
    const engineHeatLabel = el('label', 'overlay-field');
    engineHeatLabel.append(el('span', 'readout-label', 'Burning engines heat their own parts (off: only the air heats)'), engineHeat);
    // Sandbox cheats (Milestone UX): only a sandbox game takes them.
    const checkbox = (text: string): { label: HTMLLabelElement; box: HTMLInputElement } => {
      const box = el('input');
      box.type = 'checkbox';
      const label = el('label', 'overlay-field');
      label.append(el('span', 'readout-label', text), box);
      return { label, box };
    };
    // Sliders for the rest of the rules (2026-11-30): each starts at the standard game and says what it does.
    const slider = (text: string, min: number, max: number, step: number, value: number, show: (value: number) => string): { label: HTMLLabelElement; input: HTMLInputElement } => {
      const input = el('input', 'overlay-slider');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      const out = el('span', 'readout-value', show(value));
      input.addEventListener('input', () => (out.textContent = show(Number(input.value))));
      const label = el('label', 'overlay-field');
      label.append(el('span', 'readout-label', text), input, out);
      return { label, input };
    };
    const { label: costLabel, input: costSlider } = slider('Part prices (career)', 0.25, 2, 0.05, 1, (v) => `${v.toFixed(2)}x`);
    const { label: scienceLabel, input: scienceSlider } = slider('Science rewards', 0.25, 3, 0.05, 1, (v) => `${v.toFixed(2)}x`);
    const ignition = slider('Engines can fail to light', 0, 30, 1, 0, (v) => (v === 0 ? 'never' : `${v}% of lightings`));
    const shutdown = slider('Engines can shut down by themselves', 0, 20, 1, 0, (v) => (v === 0 ? 'never' : `${v} a burn-hour per engine`));
    const noRcs = checkbox('No RCS: thrusters never fire');
    // Milestone F: fusion fuel at launch.
    const fusionSelect = el('select', 'builder-name');
    for (const [value, text] of [
      ['default', 'Mode default: full in Sandbox, empty in Science and Career'],
      ['full', 'Full'],
      ['empty', 'Empty: harvest the first fuel at a gas giant'],
    ] as const) {
      const option = el('option', '', text);
      option.value = value;
      fusionSelect.append(option);
    }
    fusionSelect.value = 'default';
    const fusionLabel = el('label', 'overlay-field');
    fusionLabel.append(el('span', 'readout-label', 'Fusion tanks start'), fusionSelect);
    const infinite = checkbox('Sandbox only: infinite propellant (tanks never drain)');
    const noCrash = checkbox('Sandbox only: no crash damage (any touchdown is survived)');
    const start = (kind: 'career' | 'sandbox' | 'science'): void => {
      this.overlay.hide();
      this.actions.newGame(input.value, kind, preset(), Number(heatSlider.value), engineHeat.checked, {
        infinitePropellant: infinite.box.checked,
        noCrashDamage: noCrash.box.checked,
        partCostMult: Number(costSlider.value),
        scienceRewardMult: Number(scienceSlider.value),
        ignitionFailureChance: Number(ignition.input.value) / 100,
        engineShutdownPerHour: Number(shutdown.input.value),
        noRcs: noRcs.box.checked,
        fusionTanks: fusionSelect.value as 'default' | 'full' | 'empty',
      });
    };
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') start('career');
    });
    const label = el('label', 'overlay-field');
    label.append(el('span', 'readout-label', 'Name of the game'), input);
    this.overlay.show('New game', [
      label,
      rulesLabel,
      heatLabel,
      engineHeatLabel,
      costLabel,
      scienceLabel,
      ignition.label,
      shutdown.label,
      noRcs.label,
      fusionLabel,
      infinite.label,
      noCrash.label,
      'Career (incomplete): earn funds and science by flying, and research new parts on the way to the other worlds. It can be played, but money, contracts and facilities are still being worked on and will change. Science: the same tree with no money, and every building fully upgraded. Sandbox: every part unlocked and nothing costs anything.',
    ], [
      { label: 'Start a career (incomplete)', onClick: () => start('career'), primary: true },
      { label: 'Start a science game', onClick: () => start('science') },
      { label: 'Start a sandbox game', onClick: () => start('sandbox') },
      { label: 'Cancel', onClick: this.close },
    ]);
    input.focus();
    input.select();
  }

  private async showGames(notice = ''): Promise<void> {
    const games = await this.actions.listGames();
    const list = el('div', 'library-list');
    if (games.length === 0) list.append(el('div', 'builder-empty', 'No saved games yet.'));
    // 2026-12-16: games that share a name are numbered by age, and each shows its kind.
    const numbered = numberedNames(games);
    for (const game of games) {
      const row = el('div', 'library-item');
      const text = el('div', 'library-name');
      const mode = game.mode ? `${MODE_NAMES[game.mode]} · ` : '';
      text.append(el('div', undefined, numbered.get(game.id) ?? game.name), el('div', 'library-tag', `${mode}Last played ${when(game.lastPlayedAt)}`));
      // 2026-12-17: Play opens the game's latest save straight away; Saves still lists the older ones.
      const play = smallButton('Play', () => this.actions.playGame(game));
      play.classList.add('button-primary');
      row.append(
        text,
        play,
        smallButton('Saves', () => void this.showSaves(game)),
        smallButton('Export', () => {
          this.actions.exportGame(game.id).catch((error: unknown) => void this.showGames(String(error)));
        }),
        smallButton('Delete', () => this.confirmDelete(game)),
      );
      list.append(row);
    }
    this.overlay.show('Saved games', [...(notice ? [notice] : []), list], [{ label: 'Close', onClick: this.close, primary: true }]);
  }

  private async showSaves(game: GameRecord, notice = ''): Promise<void> {
    const list = await savesList(
      game,
      this.dayLengthS,
      this.actions,
      (message) => void this.showSaves(game, message),
      () => void this.showSaves(game),
      'Play',
    );
    this.overlay.show(game.name, [...(notice ? [notice] : []), list], [
      { label: 'Back', onClick: () => void this.showGames(), primary: true },
    ]);
  }

  private confirmDelete(game: GameRecord): void {
    this.overlay.show(`Delete "${game.name}"?`, ['The game and all of its saves will be removed. This cannot be undone.'], [
      { label: 'Cancel', onClick: () => void this.showGames(), primary: true },
      {
        label: 'Delete the game',
        onClick: () => {
          this.actions.deleteGame(game.id).then(() => this.showGames(`Deleted "${game.name}".`), (error: unknown) => this.showGames(String(error)));
        },
      },
    ]);
  }

  private showFiles(notice = ''): void {
    const report = (work: Promise<string | null | void>): void => {
      work.then(
        (message) => {
          if (message) this.showFiles(message);
        },
        (error: unknown) => this.showFiles(error instanceof Error ? error.message : String(error)),
      );
    };
    this.overlay.show(
      'Import and export',
      [
        ...(notice ? [notice] : []),
        'Games and rocket designs are kept in this browser. Export them to a file to keep a copy or move them to another computer. To export a game, use Saved games.',
      ],
      [
        { label: 'Import a game from a file', onClick: () => report(this.actions.importGame()) },
        { label: 'Export my rocket designs', onClick: () => report(this.actions.exportDesigns()) },
        { label: 'Import rocket designs from a file', onClick: () => report(this.actions.importDesigns()) },
        { label: 'Close', onClick: this.close, primary: true },
      ],
    );
  }
}
