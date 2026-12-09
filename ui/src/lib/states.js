/**
 * The states a tool can be in, and the word its badge shows for each.
 *
 * This file, buttons.js and versions.js are the rules of the page. ui/SPEC.md
 * describes them in words, and test/ui-spec.test.js fails when the two differ.
 */
export const STATE_WORDS = {
  absent: 'Not provisioned',
  stopped: 'Stopped',
  starting: 'Starting',
  running: 'Running',
  unhealthy: 'Unhealthy',
  unknown: 'Unknown',
};

/**
 * While a job is running on a tool, its badge says what is being done to it
 * in place of its state. Keyed by the job's action.
 */
export const JOB_WORDS = {
  start: 'Starting',
  stop: 'Stopping',
  restart: 'Restarting',
  remove: 'Removing',
  purge: 'Deleting',
  'create-database': 'Creating database',
  'save-database': 'Saving',
  'remove-database': 'Deleting database',
};

/** The word for what is being done to a tool, or '' when nothing is. */
export function jobWord(tool) {
  return tool?.busy ? (JOB_WORDS[tool.busy] ?? 'Working') : '';
}

/** Its container is running, whether or not the tool in it is ready. */
export function isUp(state) {
  return state === 'starting' || state === 'running' || state === 'unhealthy';
}
