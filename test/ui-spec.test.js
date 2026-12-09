import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BUTTON_IDS, buttonsFor } from '../ui/src/lib/buttons.js';
import { JOB_WORDS, STATE_WORDS, isUp, jobWord } from '../ui/src/lib/states.js';
import { alsoRunning, shownVersion } from '../ui/src/lib/versions.js';

/**
 * ui/SPEC.md says what the page shows and what its buttons do. The rules the
 * page runs on are in ui/src/lib. These tests read the spec and fail when the
 * two say different things, so neither can change without the other.
 */

const spec = readFileSync(new URL('../ui/SPEC.md', import.meta.url), 'utf8');

/** The first table under a heading, as one object per row keyed by column. */
function table(heading) {
  const start = spec.indexOf(`\n### ${heading}\n`);
  assert.ok(start >= 0, `ui/SPEC.md has a "${heading}" section`);
  const lines = spec.slice(start).split('\n');
  const first = lines.findIndex((line) => line.startsWith('|'));
  const rows = [];
  for (let i = first; i < lines.length && lines[i].startsWith('|'); i += 1) {
    rows.push(lines[i].split('|').slice(1, -1).map((cell) => cell.trim()));
  }
  const [columns, , ...body] = rows;
  return body.map((cells) => Object.fromEntries(columns.map((column, index) => [column, cells[index]])));
}

const STATES = Object.keys(STATE_WORDS).filter((state) => state !== 'unknown');
const SURFACES = ['card', 'panel'];
/** A tool that has everything, so every button has its chance to appear. */
const tool = (changes = {}) => ({ state: 'running', hasDatabases: true, keepsData: true, busy: null, ...changes });

test('the badge words in the spec are the ones the page shows', () => {
  assert.deepEqual(
    table('States').map((row) => row.Badge),
    Object.values(STATE_WORDS),
  );
  // The words for jobs are listed in a sentence, in the order of the code.
  assert.ok(
    spec.replace(/\s+/g, ' ').includes(`(${Object.values(JOB_WORDS).join(', ')})`),
    'ui/SPEC.md lists the word for every job',
  );
});

test('the buttons table in the spec is what the card and the panel draw', () => {
  /** What the code does, in the shape of the spec's table. */
  const drawn = new Map();
  const row = ({ id, label }) => {
    if (!drawn.has(id)) drawn.set(id, { Button: label, where: [], states: {}, busy: new Set(), needs: new Set() });
    return drawn.get(id);
  };
  for (const surface of SURFACES) {
    for (const state of STATES) {
      for (const button of buttonsFor(tool({ state }), surface)) {
        const entry = row(button);
        const where = button.slot === 'menu' ? `${surface} menu` : surface;
        if (!entry.where.includes(where)) entry.where.push(where);
        const cell = button.enabled ? 'yes' : 'off';
        assert.equal(entry.states[state] ?? cell, cell, `${button.label} is the same on the card and in the panel`);
        entry.states[state] = cell;
      }
      // The same tool with a job running on it.
      for (const button of buttonsFor(tool({ state, busy: 'restart' }), surface)) {
        const calm = buttonsFor(tool({ state }), surface).find((other) => other.id === button.id);
        if (calm.enabled) row(button).busy.add(button.enabled ? 'yes' : 'off');
      }
      // The same tool without project databases, and without volumes.
      for (const [field, lack] of [['projects', { hasDatabases: false }], ['volumes', { keepsData: false }]]) {
        const without = buttonsFor(tool({ state, ...lack }), surface).map((button) => button.id);
        for (const button of buttonsFor(tool({ state }), surface)) {
          if (!without.includes(button.id)) row(button).needs.add(field);
        }
      }
    }
  }

  assert.deepEqual([...drawn.keys()].sort(), [...BUTTON_IDS].sort(), 'every button appears in some state');
  // The table lists the buttons in the order they are drawn.
  const expected = BUTTON_IDS.map((id) => drawn.get(id)).map((entry) => {
    assert.equal(entry.busy.size, 1, `${entry.Button} behaves one way while a job runs`);
    return {
      Button: entry.Button,
      Where: entry.where.join(', '),
      ...Object.fromEntries(STATES.map((state) => [STATE_WORDS[state], entry.states[state] ?? '–'])),
      'While a job runs': [...entry.busy][0],
      'Only for tools with': [...entry.needs].map((field) => `\`${field}\``).join(', '),
    };
  });
  assert.deepEqual(table('Buttons'), expected);
});

test('with Docker down a tool has no buttons, and a tool without volumes has no data to keep or delete', () => {
  for (const surface of SURFACES) assert.deepEqual(buttonsFor(tool({ state: 'unknown' }), surface), []);
  const labels = buttonsFor(tool({ keepsData: false }), 'card').map((button) => button.label);
  assert.ok(labels.includes('Remove'));
  assert.ok(!labels.includes('Remove, keep data'));
  assert.ok(!labels.some((label) => label.startsWith('Delete')));
});

test('a button either starts an action or opens a tab of the panel, and only the first two stand out', () => {
  for (const state of STATES) {
    for (const button of buttonsFor(tool({ state }), 'card')) {
      assert.ok(Boolean(button.run) !== Boolean(button.opens), `${button.label} does exactly one thing`);
      assert.equal(button.primary, ['Provision', 'Start'].includes(button.label), button.label);
      assert.equal(button.danger, button.id === 'purge', button.label);
    }
  }
  // The actions are the ones the server knows.
  const actions = new Set(STATES.flatMap((state) => buttonsFor(tool({ state }), 'card').map((button) => button.run)));
  actions.delete(null);
  assert.deepEqual([...actions].sort(), ['purge', 'remove', 'restart', 'start', 'stop']);
});

test('a tool is up while its container runs, ready or not', () => {
  assert.deepEqual(Object.keys(STATE_WORDS).filter(isUp), ['starting', 'running', 'unhealthy']);
  assert.equal(jobWord({ busy: 'purge' }), 'Deleting');
  assert.equal(jobWord({ busy: 'something-new' }), 'Working');
  assert.equal(jobWord({ busy: null }), '');
});

// ---------------------------------------------------------------------------
// Versions (ui/SPEC.md, "Which version a card shows")
// ---------------------------------------------------------------------------

/** versions('8 absent', '7 running') -> a tool's versions, newest first */
const versions = (...list) =>
  list.map((text) => {
    const [version, state] = text.split(' ');
    return { id: `mongo-${version}`, version, state };
  });
const shown = (list, picked) => shownVersion(list, picked).version;

test('1. the card shows the version the person picked, for as long as the catalog has it', () => {
  const list = versions('8 absent', '7 running', '6 stopped');
  assert.equal(shown(list, 'mongo-6'), '6');
  assert.equal(shown(list, 'mongo-8'), '8', 'even when another one is running');
  // A pick from before a version left the catalog counts as no pick.
  assert.equal(shown(list, 'mongo-5'), '7');
});

test('2. until they pick one, it shows the newest version that is up', () => {
  assert.equal(shown(versions('8 absent', '7 running', '6 running')), '7');
  assert.equal(shown(versions('8 stopped', '7 absent', '6 starting')), '6');
  assert.equal(shown(versions('8 absent', '7 unhealthy', '6 stopped')), '7');
});

test('3. if none is up, the newest that is stopped; 4. otherwise the newest', () => {
  assert.equal(shown(versions('8 absent', '7 stopped', '6 stopped')), '7');
  assert.equal(shown(versions('8 absent', '7 absent', '6 absent')), '8');
  assert.equal(shown(versions('8 unknown', '7 unknown')), '8', 'with Docker down nothing is known');
  assert.equal(shown(versions('16 absent')), '16');
});

test('a version that is up is never hidden: the card names the others that are running', () => {
  const list = versions('8 absent', '7 running', '6 starting', '5 stopped');
  assert.deepEqual(alsoRunning(list, list[0]).map((v) => v.version), ['7', '6']);
  assert.deepEqual(alsoRunning(list, list[1]).map((v) => v.version), ['6']);
  assert.deepEqual(alsoRunning(versions('8 running', '7 stopped'), { id: 'mongo-8' }), []);
});
