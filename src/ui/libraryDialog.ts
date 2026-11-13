import type { DesignEntry } from '../app/storage/designLibrary';
import { el } from './dom';
import type { Overlay } from './overlay';

export interface LibraryActions {
  list(): Promise<DesignEntry[]>;
  load(id: string): Promise<void>;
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
    const row = el('div', 'library-item');
    const name = el('span', 'library-name', entry.name);
    row.append(name);
    if (entry.builtIn) row.append(el('span', 'library-tag', 'Starter'));
    row.append(small('Load', guard(() => actions.load(entry.id))));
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
