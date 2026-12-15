import {readFileSync, appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function isDue(scope, eventName, instant = new Date()) {
  if (scope.timezone !== 'Asia/Taipei' || scope.intervalDays !== 3) throw Error('Expected the user’s three-day Taipei cadence.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(scope.anchorDate)) throw Error('Invalid cadence anchor date.');
  const anchor = Date.parse(scope.anchorDate + 'T00:00:00Z');
  if (!Number.isFinite(anchor) || new Date(anchor).toISOString().slice(0, 10) !== scope.anchorDate) throw Error('Invalid cadence anchor date.');
  if (!['schedule', 'workflow_dispatch', 'push'].includes(eventName)) throw Error('Unexpected workflow trigger.');
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone: scope.timezone}).format(instant);
  const days = Math.floor((Date.parse(today + 'T00:00:00Z') - anchor) / 86_400_000);
  return eventName !== 'schedule' || (days >= 0 && days % scope.intervalDays === 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scope = JSON.parse(readFileSync(new URL('./scope.json', import.meta.url), 'utf8'));
  const due = isDue(scope, process.env.EVENT_NAME);
  if (!process.env.GITHUB_OUTPUT) throw Error('This CLI is for the configured GitHub workflow.');
  appendFileSync(process.env.GITHUB_OUTPUT, 'due=' + due + '\n');
}
