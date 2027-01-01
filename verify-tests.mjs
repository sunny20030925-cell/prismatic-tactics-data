import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function requireFullSuite(tap, minimum) {
  const counts = {};
  for (const field of ['tests', 'pass', 'fail', 'skipped', 'cancelled', 'todo']) {
    const lines = tap.split(/\r?\n/).filter(line => line.startsWith('# ' + field + ' '));
    if (lines.length !== 1 || !/^\d+$/.test(lines[0].split(' ').slice(2).join(' '))) {
      throw Error('Incomplete test report: ' + field);
    }
    counts[field] = Number(lines[0].split(' ')[2]);
  }
  if (counts.tests < minimum || counts.pass !== counts.tests ||
      counts.fail || counts.skipped || counts.cancelled || counts.todo) {
    throw Error('Incomplete or unsuccessful test suite: ' + JSON.stringify(counts));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tests = readdirSync('tests').filter(f => f.endsWith('.test.mjs')).sort().map(f => 'tests/' + f);
  if (!tests.length) throw Error('No tests discovered');
  const run = spawnSync(process.execPath, ['--test','--test-reporter=tap',...tests], {encoding:'utf8'});
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.status !== 0) throw run.error || Error('Collector tests failed');
  requireFullSuite(run.stdout, 104);
}
