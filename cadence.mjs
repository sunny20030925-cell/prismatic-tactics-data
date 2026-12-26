import {readFileSync, appendFileSync, existsSync} from 'node:fs';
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

const DAY = 86400000;
export function cycleAt(scope, instant) {
  isDue(scope, 'schedule', new Date(instant));
  if (!/^19\.\d+[a-z]?$/.test(scope.patch) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(scope.collectorLocalTime)) throw Error('Invalid archive scope');
  const anchor = Date.parse(scope.anchorDate + 'T' + scope.collectorLocalTime + ':00+08:00');
  const stride = scope.intervalDays * DAY;
  const end = anchor + Math.floor((new Date(instant).getTime()-anchor)/stride)*stride;
  if (!Number.isFinite(end) || end < anchor) throw Error('No scheduled cycle yet');
  const date = new Date(end + 8*3600000).toISOString().slice(0,10);
  return {date, from:new Date(end-stride).toISOString(), to:new Date(end).toISOString(),
    path:'archive/'+scope.patch+'/'+date+'.json'};
}

// Reuse the existing daily date check to recover a missing three-day file.
// A successful cycle never needs another scheduled capture on an off day.
export function shouldCollect(scope, event, instant, exists) {
  const due=isDue(scope,event,instant);
  const cycle=cycleAt(scope,instant);
  return event==='schedule' ? !exists(cycle.path) : due;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scope = JSON.parse(readFileSync(new URL('./scope.json', import.meta.url), 'utf8'));
  const due = shouldCollect(scope, process.env.EVENT_NAME, new Date(), path=>existsSync(new URL('./data/'+path,import.meta.url)));
  if (!process.env.GITHUB_OUTPUT) throw Error('This CLI is for the configured GitHub workflow.');
  appendFileSync(process.env.GITHUB_OUTPUT, 'due=' + due + '\n');
}
