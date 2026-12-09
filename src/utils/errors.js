/**
 * An error whose message is written for the person running hud.
 * Anything else that is thrown is a bug and is reported as such.
 */
export class HudError extends Error {
  /**
   * @param {string} message
   * @param {{ hint?: string }} [options]
   */
  constructor(message, { hint } = {}) {
    super(message);
    this.name = 'HudError';
    this.hint = hint;
  }
}

/** Last non-empty lines of a command's output, for error messages. */
export function tail(text, lines = 2) {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-lines)
    .join(' | ');
}
