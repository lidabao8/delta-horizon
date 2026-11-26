import type { DesignEntry } from '../app/storage/designLibrary';
import { el } from './dom';
import type { Overlay } from './overlay';

/** What a design card shows (Milestone UX): an outline drawing and the key figures. */
export interface DesignCard {
  /** SVG markup of the parts' outlines. */
  readonly svg: string;
  readonly massKg: number;
  readonly parts: number;
  readonly deltaVMS: number;
  readonly costFunds: number;
}

export interface LibraryActions {
  list(): Promise<DesignEntry[]>;
  load(id: string): Promise<void>;
  /** The card for a design, or null if it cannot be read. */
  card(id: string): Promise<DesignCard | null>;
  /** Subassemblies (Milestone UX): pick one up to add to the rocket on the table. Absent where a whole rocket is wanted (the launchpad). */
  add?(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  close(): void;
}

/** Shows the design library: load, rename or delete a saved design. */
export async function showLibrary(overlay: Overlay, actions: LibraryActions, title = 'Designs', notice = ''): Promise<void> {
  const entries = await actions.list();
  const list = el('div', 'library-list');
  const refresh = (message = ''): void => void showLibrary(overlay, actions, title, message);
  const guard = (work: () => Promise<void>) => (): void => {
    work().catch((error: unknown) => refresh(error instanceof Error ? error.message : String(error)));
  };
  const small = (label: string, onClick: () => void): HTMLButtonElement => {
    const button = el('button', 'button button-small', label);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  };

  for (const entry of entries) {
    // A subassembly cannot be launched on its own: only listed where it can be added to a rocket.
    if (entry.subassembly && !actions.add) continue;
    const row = el('div', 'library-item');
    const name = el('span', 'library-name', entry.name);
    const picture = el('div', 'library-picture');
    const figures = el('div', 'library-figures');
    const text = el('div', 'library-text');
    text.append(name, figures);
    row.append(picture, text);
    void actions.card(entry.id).then((card) => {
      if (!card) return;
      picture.innerHTML = card.svg;
      figures.textContent = `${(card.massKg / 1000).toFixed(2)} t · ${card.parts} part${card.parts === 1 ? '' : 's'} · Δv ${Math.round(card.deltaVMS).toLocaleString('en-US')} m/s · ₣${Math.round(card.costFunds).toLocaleString('en-US')}`;
    });
    if (entry.builtIn) row.append(el('span', 'library-tag', 'Starter'));
    if (entry.subassembly) row.append(el('span', 'library-tag', 'Subassembly'));
    row.append(entry.subassembly ? small('Add to rocket', guard(() => actions.add!(entry.id))) : small('Load', guard(() => actions.load(entry.id))));
    if (!entry.builtIn) {
      row.append(
        small('Rename', () => {
          const input = el('input', 'builder-name');
          input.type = 'text';
          input.maxLength = 40;
          input.value = entry.name;
          const commit = guard(async () => {
            await actions.rename(entry.id, input.value);
            refresh();
          });
          input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape') refresh();
            event.stopPropagation();
          });
          input.addEventListener('blur', commit);
          name.replaceWith(input);
          input.focus();
          input.select();
        }),
        small(
          'Delete',
          guard(async () => {
            await actions.remove(entry.id);
            refresh(`Deleted "${entry.name}".`);
          }),
        ),
      );
    }
    list.append(row);
  }

  overlay.show(title, [...(notice ? [notice] : []), list], [{ label: 'Close', onClick: actions.close, primary: true }]);
}
