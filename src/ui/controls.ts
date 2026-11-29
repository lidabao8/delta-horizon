import { el, TextCell } from './dom';

/**
 * The controls kit (Milestone LF, A1.4): blue action rows, green value bars,
 * steppers, segmented toggles, checkboxes and orange chips, in one style.
 */

/** A row with a blue button block on its left and its label beside it. */
export function actionRow(label: string, onClick: () => void): { element: HTMLButtonElement; setLabel(text: string): void; setActive(on: boolean): void } {
  const element = el('button', 'ctl-action');
  element.type = 'button';
  const block = el('span', 'ctl-action-block');
  const text = el('span', 'ctl-action-label', label);
  element.append(block, text);
  element.addEventListener('click', onClick);
  const cell = new TextCell(text);
  return {
    element,
    setLabel: (value) => cell.set(value),
    setActive: (on) => element.classList.toggle('ctl-on', on),
  };
}

/** A labelled green bar with "now / max" written inside it. */
export class ValueBar {
  readonly element = el('div', 'ctl-bar');
  private readonly fill = el('div', 'ctl-bar-fill');
  private readonly value: TextCell;
  private readonly name: TextCell;
  private lastFraction = -1;

  constructor(label: string, extraClass = '') {
    if (extraClass) this.element.classList.add(extraClass);
    const nameEl = el('span', 'ctl-bar-name', label);
    const track = el('div', 'ctl-bar-track');
    const valueEl = el('span', 'ctl-bar-value');
    track.append(this.fill, valueEl);
    this.element.append(nameEl, track);
    this.value = new TextCell(valueEl);
    this.name = new TextCell(nameEl);
  }

  setLabel(label: string): void {
    this.name.set(label);
  }

  /** `fraction` from 0 to 1; `text` written inside the bar. */
  set(fraction: number, text: string): void {
    const f = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
    if (Math.abs(f - this.lastFraction) > 0.001) {
      this.lastFraction = f;
      this.fill.style.width = `${(f * 100).toFixed(1)}%`;
    }
    this.value.set(text);
  }

  setTone(tone: 'good' | 'warn' | 'danger' | 'charge'): void {
    this.element.dataset.tone = tone;
  }
}

/** A green slider bar the player drags; the value is written inside. */
export function sliderBar(
  label: string,
  min: number,
  max: number,
  step: number,
  format: (value: number) => string,
  onInput: (value: number) => void,
): { element: HTMLElement; set(value: number): void } {
  const element = el('label', 'ctl-bar ctl-slider');
  const name = el('span', 'ctl-bar-name', label);
  const track = el('div', 'ctl-bar-track');
  const fill = el('div', 'ctl-bar-fill');
  const valueEl = el('span', 'ctl-bar-value');
  const input = el('input', 'ctl-slider-input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  track.append(fill, valueEl, input);
  element.append(name, track);
  const show = (value: number) => {
    fill.style.width = `${(((value - min) / (max - min || 1)) * 100).toFixed(1)}%`;
    valueEl.textContent = format(value);
  };
  input.addEventListener('input', () => {
    const value = Number(input.value);
    show(value);
    onInput(value);
  });
  return {
    element,
    set: (value) => {
      input.value = String(value);
      show(value);
    },
  };
}

/** A value between blue − and + buttons. */
export function stepper(label: string, onStep: (delta: number) => void): { element: HTMLElement; set(text: string): void } {
  const element = el('div', 'ctl-stepper');
  const minus = el('button', 'ctl-step', '−');
  const plus = el('button', 'ctl-step', '+');
  minus.type = plus.type = 'button';
  const value = el('span', 'ctl-step-value');
  minus.addEventListener('click', () => onStep(-1));
  plus.addEventListener('click', () => onStep(1));
  element.append(el('span', 'ctl-stepper-name', label), minus, value, plus);
  const cell = new TextCell(value);
  return { element, set: (text) => cell.set(text) };
}

/** A row of toggle buttons where one is chosen. */
export function segmented<T extends string>(
  options: readonly { readonly value: T; readonly label: string }[],
  onSelect: (value: T) => void,
): { element: HTMLElement; set(value: T): void } {
  const element = el('div', 'ctl-segmented');
  const buttons = new Map<T, HTMLButtonElement>();
  for (const option of options) {
    const button = el('button', 'ctl-segment', option.label);
    button.type = 'button';
    button.addEventListener('click', () => onSelect(option.value));
    buttons.set(option.value, button);
    element.append(button);
  }
  return {
    element,
    set: (value) => {
      for (const [key, button] of buttons) button.classList.toggle('ctl-on', key === value);
    },
  };
}

/** A square checkbox with a label. */
export function checkbox(label: string, onChange: (checked: boolean) => void): { element: HTMLElement; set(checked: boolean): void } {
  const element = el('label', 'ctl-check');
  const input = el('input');
  input.type = 'checkbox';
  input.addEventListener('change', () => onChange(input.checked));
  element.append(input, el('span', 'ctl-check-box'), el('span', 'ctl-check-label', label));
  return { element, set: (checked) => void (input.checked = checked) };
}

/** An orange chip (Δv per stage and similar). */
export function chip(text = ''): { element: HTMLElement; set(text: string): void } {
  const element = el('span', 'ctl-chip', text);
  const cell = new TextCell(element);
  return { element, set: (value) => cell.set(value) };
}

/** A label and a value in one dense row. */
export function statRow(label: string): { element: HTMLElement; set(text: string): void } {
  const element = el('div', 'ctl-stat');
  const value = el('span', 'ctl-stat-value', '—');
  element.append(el('span', 'ctl-stat-label', label), value);
  const cell = new TextCell(value);
  return { element, set: (text) => cell.set(text) };
}
