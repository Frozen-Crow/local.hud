import { isUp } from './states.js';

/**
 * Every button a tool has: where it is, when it is there, and when it can be
 * pressed. The card and the panel both draw their buttons from this list, so
 * they cannot disagree. The table in ui/SPEC.md ("Buttons") is this list in
 * words.
 *
 * slot     main: a button in the row. menu: an item under "More".
 * on       the surfaces that have it: the card, the panel, or both.
 * shown    when it is there at all. Left out: always.
 * usable   when it can be pressed. Left out: whenever it is shown.
 * run      the action it starts. A tool does one thing at a time, so these
 *          wait while a job is running on it.
 * opens    the panel tab it opens instead.
 */
const BUTTONS = [
  {
    id: 'provision',
    label: 'Provision',
    slot: 'main',
    on: ['card', 'panel'],
    shown: (tool) => tool.state === 'absent',
    run: 'start',
    primary: true,
  },
  {
    id: 'start',
    label: 'Start',
    slot: 'main',
    on: ['card', 'panel'],
    shown: (tool) => tool.state === 'stopped',
    run: 'start',
    primary: true,
  },
  {
    id: 'stop',
    label: 'Stop',
    slot: 'main',
    on: ['card', 'panel'],
    shown: (tool) => isUp(tool.state),
    run: 'stop',
  },
  {
    id: 'databases',
    label: 'Databases',
    slot: 'main',
    on: ['card'],
    shown: (tool) => tool.hasDatabases && tool.state === 'running',
    opens: 'databases',
  },
  { id: 'connect', label: 'How to connect', slot: 'menu', on: ['card'], opens: 'connect' },
  {
    id: 'logs',
    label: 'Logs',
    slot: 'menu',
    on: ['card'],
    usable: (tool) => tool.state !== 'absent',
    opens: 'logs',
  },
  {
    id: 'restart',
    label: 'Restart',
    slot: 'menu',
    on: ['card', 'panel'],
    usable: (tool) => isUp(tool.state),
    run: 'restart',
  },
  {
    id: 'remove',
    // A tool with no volumes has no data to keep.
    label: (tool) => (tool.keepsData ? 'Remove, keep data' : 'Remove'),
    slot: 'menu',
    on: ['card', 'panel'],
    usable: (tool) => tool.state !== 'absent',
    run: 'remove',
  },
  {
    id: 'purge',
    label: 'Delete with all data…',
    slot: 'menu',
    on: ['card', 'panel'],
    // Usable even when not provisioned: "Remove" leaves the data behind.
    shown: (tool) => tool.keepsData,
    run: 'purge',
    danger: true,
  },
];

/** Every button there is, in the order they are drawn. */
export const BUTTON_IDS = BUTTONS.map((button) => button.id);

/**
 * The buttons a tool has on one surface, in the order they are drawn.
 *
 * @param {object} tool  one version of a tool, as the state stream sends it
 * @param {'card' | 'panel'} surface
 */
export function buttonsFor(tool, surface) {
  // With Docker down nothing is known about a tool, so nothing can be done to it.
  if (tool.state === 'unknown') return [];
  return BUTTONS.filter((button) => button.on.includes(surface) && (button.shown?.(tool) ?? true)).map((button) => ({
    id: button.id,
    label: typeof button.label === 'function' ? button.label(tool) : button.label,
    slot: button.slot,
    enabled: (button.usable?.(tool) ?? true) && !(button.run && tool.busy),
    run: button.run ?? null,
    opens: button.opens ?? null,
    primary: Boolean(button.primary),
    danger: Boolean(button.danger),
  }));
}
