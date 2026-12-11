/** 159383552 -> "152 MB" */
export function bytes(value) {
  if (value === null || value === undefined) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || amount >= 100 ? 0 : 1;
  return `${amount.toFixed(digits)} ${units[unit]}`;
}

/** 0.96 -> "1.0%" */
export function percent(value) {
  if (value === null || value === undefined) return '';
  return `${value.toFixed(value >= 10 ? 0 : 1)}%`;
}

/** 12345 -> "12,345" */
export function count(value) {
  return new Intl.NumberFormat().format(value ?? 0);
}

function span(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d`;
}

/** How long something that started at `since` has been running, as of `now`. */
export function uptime(since, now) {
  if (!since) return '';
  return span(now - new Date(since).getTime());
}

/** "3m ago", "just now" */
export function ago(time, now) {
  if (!time) return '';
  const ms = now - time;
  return ms < 10_000 ? 'just now' : `${span(ms)} ago`;
}

/** The last two parts of a path, which is what tells project folders apart. */
export function shortPath(path) {
  if (!path) return '';
  const parts = path.split('/').filter(Boolean);
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join('/')}`;
}

/**
 * What a tool calls one of its project databases, in the forms the page needs:
 * { one: 'namespace', many: 'namespaces', One: 'Namespace', Many: 'Namespaces' }.
 */
export function databaseWords(tool) {
  const one = tool?.databaseCalled ?? 'database';
  const many = `${one}s`;
  const upper = (word) => word.charAt(0).toUpperCase() + word.slice(1);
  return { one, many, One: upper(one), Many: upper(many) };
}
