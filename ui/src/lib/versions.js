import { isUp } from './states.js';

/**
 * Which version of a tool its card shows (ui/SPEC.md, "Versions").
 *
 * The one the person picked, while the catalog still has it. Until they pick
 * one: the newest that is running, or else the newest that is stopped, or else
 * the newest there is.
 *
 * @param {object[]} versions  the tool's versions, newest first
 * @param {string | null} [picked]  the id the person chose, if they chose one
 */
export function shownVersion(versions, picked = null) {
  return (
    versions.find((version) => version.id === picked) ??
    versions.find((version) => isUp(version.state)) ??
    versions.find((version) => version.state === 'stopped') ??
    versions[0]
  );
}

/** The versions that are running besides the one the card shows. */
export function alsoRunning(versions, shown) {
  return versions.filter((version) => version.id !== shown.id && isUp(version.state));
}
