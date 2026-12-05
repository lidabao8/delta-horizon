/**
 * Dragging parts between stages in a staging list (2026-12-05), shared by the builder and flight lists. Pointer events, not the
 * browser's drag and drop: a part icon is pressed and dragged; let go on a stage it moves into that stage, let go between two
 * stages (or above the top or below the bottom) it makes a new stage there. Hovering an icon, or dragging it, reports the part
 * so the view can mark it on the rocket.
 */

/** Where a dragged part goes: into a stage, or into a new stage made at `at` (every stage numbered `at` or more moves up one). */
export type StageDrop = { readonly kind: 'into'; readonly stage: number } | { readonly kind: 'insert'; readonly at: number };

export interface StageRowBox {
  /** The stage's stored number. */
  readonly stage: number;
  readonly top: number;
  readonly bottom: number;
  /** False for a stage that may not take parts (one already fired). */
  readonly open: boolean;
}

/** How near a row's top or bottom edge (px) a drop makes a new stage rather than joining the row. */
export const EDGE_PX = 7;

/**
 * Where a drop at screen height `y` goes, given the rows as drawn (any order; a higher stage number is drawn higher, as KSP does).
 * Null when it lands nowhere a part may go.
 */
export function dropAt(rows: readonly StageRowBox[], y: number): StageDrop | null {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => a.top - b.top);
  for (let index = 0; index < sorted.length; index += 1) {
    const row = sorted[index]!;
    if (y < row.top - EDGE_PX * 2 && index === 0) return { kind: 'insert', at: row.stage + 1 };
    if (y >= row.top + EDGE_PX && y <= row.bottom - EDGE_PX) return row.open ? { kind: 'into', stage: row.stage } : null;
    if (y < row.top + EDGE_PX) {
      // Between the row above and this one (or above the top row): a new stage just above this row.
      return { kind: 'insert', at: row.stage + 1 };
    }
    const below = sorted[index + 1];
    if (y <= row.bottom + (below ? (below.top - row.bottom) / 2 : EDGE_PX * 4)) {
      // Just under this row: a new stage just below it, which may not go under a fired stage.
      return row.open ? { kind: 'insert', at: row.stage } : null;
    }
  }
  return null;
}

export interface StageDragHost {
  /** The rows of the list now, with their screen boxes. */
  rows(): readonly (StageRowBox & { readonly element: HTMLElement })[];
  /** The part was let go somewhere it may go. */
  drop(partId: string, where: StageDrop): void;
  /** The part under the pointer or being dragged (null for none), to mark on the rocket. */
  hover(partId: string | null): void;
}

const THRESHOLD_PX = 4;

/** Makes a part icon draggable between the host's stages, and reports hovering it. */
export function attachStageDrag(chip: HTMLElement, partId: string, host: StageDragHost): void {
  chip.draggable = false;
  chip.addEventListener('pointerenter', () => {
    if (!dragging) host.hover(partId);
  });
  chip.addEventListener('pointerleave', () => {
    if (!dragging) host.hover(null);
  });
  chip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let ghost: HTMLElement | null = null;
    let line: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    const clear = (): void => {
      over?.classList.remove('staging-over');
      over = null;
      if (line) line.hidden = true;
    };
    const show = (y: number): StageDrop | null => {
      clear();
      const rows = host.rows();
      const where = dropAt(rows, y);
      if (!where) return null;
      if (where.kind === 'into') {
        over = rows.find((row) => row.stage === where.stage)?.element ?? null;
        over?.classList.add('staging-over');
      } else {
        // A line in the gap where the new stage goes.
        const sorted = [...rows].sort((a, b) => a.top - b.top);
        const below = sorted.find((row) => row.stage < where.at);
        const above = [...sorted].reverse().find((row) => row.stage >= where.at);
        const lineY = below && above ? (above.bottom + below.top) / 2 : below ? below.top - 3 : above ? above.bottom + 3 : y;
        const box = (below ?? above)!.element.getBoundingClientRect();
        line ??= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'stage-drop-line' }));
        Object.assign(line.style, { left: `${box.left}px`, width: `${box.width}px`, top: `${lineY - 1}px` });
        line.hidden = false;
      }
      return where;
    };
    const move = (e: PointerEvent): void => {
      if (!dragging) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < THRESHOLD_PX) return;
        dragging = true;
        host.hover(partId);
        ghost = chip.cloneNode(true) as HTMLElement;
        ghost.classList.add('stage-drag-ghost');
        document.body.append(ghost);
      }
      e.preventDefault();
      if (ghost) Object.assign(ghost.style, { left: `${e.clientX - 14}px`, top: `${e.clientY - 14}px` });
      show(e.clientY);
    };
    const up = (e: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!dragging) return;
      // The click that ends a drag is not a click on the icon.
      const swallow = (click: Event): void => click.stopImmediatePropagation();
      chip.addEventListener('click', swallow, { capture: true });
      setTimeout(() => chip.removeEventListener('click', swallow, { capture: true }), 0);
      const where = show(e.clientY);
      clear();
      ghost?.remove();
      line?.remove();
      dragging = false;
      host.hover(null);
      if (where) host.drop(partId, where);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

/** Whether any stage drag is under way (only one pointer drags at a time). */
let dragging = false;
