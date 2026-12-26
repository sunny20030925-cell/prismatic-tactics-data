import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {buildEnvelope, saveCapture} from '../bundle.mjs';
import {parsePatchEvidence} from '../coverage.mjs';

function fixture() {
  const scope = {patch: '19.1c', queue: 'Ranked', rank: 'Emerald+', window: 'Full Patch', timezone: 'Asia/Taipei', retrievedDate: '2026-12-15'};
  const common = {...scope, capturedAt: '2026-12-15T09:30:00.000+08:00', compsAnalyzed: 10000};
  const sources = {
    comps: {...common, source: 'https://www.metatft.com/comps', rows: [['430010', 'test fixture']]},
    paths: {...common, source: 'https://www.metatft.com/comps', rows: [{id: '430010'}]},
    units: {...common, source: 'https://www.metatft.com/units', rows: [['DA_Rakan19']]},
    items: {...common, source: 'https://www.metatft.com/items', rows: [{id: 'DA_AdaptiveHelm'}]},
    augments: {source: 'https://www.metatft.com/augments', patch: scope.patch, retrievedDate: scope.retrievedDate,
      scope: 'Set 19 · MetaTFT Esports Team', idNamespace: 'metatft', rows: [['da_threefourtime', 'S']], extra: []},
  };
  const metadata={patch:'19.1',b_patch_version:'c',start:'2026-12-09T04:01:30.447Z'};
  return {scope, sources, counts: {comps: 1, units: 1, items: 1, augments: 1},
    evidence: {comps: {fixture: true}, units: {fixture: true}, items: {fixture: true}, augments: {fixture: true},
      patchAtStart:parsePatchEvidence(metadata,scope,'2026-12-15T01:00:01.000Z'),patchAtFinish:parsePatchEvidence(metadata,scope,'2026-12-15T01:59:59.000Z')},
    startedAt: '2026-12-15T01:00:00.000Z', finishedAt: '2026-12-15T02:00:00.000Z'};
}

test('a complete source bundle records collection, never pretends publication', () => {
  const input = fixture();
  const output = buildEnvelope(input);
  assert.equal(output.publicationStatus, 'collected-awaiting-site-cross-validation');
  assert.equal(output.capturedDate, '2026-12-15');
  assert.equal(output.sha256, createHash('sha256').update(JSON.stringify(input.sources)).digest('hex'));
  assert.equal(output.sources.artifacts, undefined);
  assert.equal(output.collectorVersion,2);
  assert.equal(output.evidence.finishCoverage.verifiedAt,input.finishedAt);
});

test('date relabelling cannot turn an old observation into this run’s capture', () => {
  const input = fixture(); input.sources.units.capturedAt = '2026-12-14T09:30:00.000+08:00';
  assert.throws(() => buildEnvelope(input), {code: 'BUNDLE_STALE_SOURCE'});
});

test('a partial or mixed-window bundle cannot replace a complete snapshot', () => {
  const missing = fixture(); delete missing.sources.items;
  assert.throws(() => buildEnvelope(missing), {code: 'BUNDLE_MISSING_SOURCE'});
  const mixed = fixture(); mixed.sources.units.window = 'Last 3 Days';
  assert.throws(() => buildEnvelope(mixed), {code: 'BUNDLE_MIXED_FILTERS'});
  const count = fixture(); count.counts.units = 2;
  assert.throws(() => buildEnvelope(count), {code: 'BUNDLE_COUNT_MISMATCH'});
});

test('matching counts with wrong path identities are still rejected', () => {
  const input = fixture(); input.sources.paths.rows[0].id = '430011';
  assert.throws(() => buildEnvelope(input), {code: 'BUNDLE_PATH_MISMATCH'});
});

test('Taipei midnight is used instead of UTC midnight', () => {
  const input = fixture();
  input.startedAt = '2026-12-15T15:59:00.000Z'; input.finishedAt = '2026-12-15T16:01:00.000Z';
  assert.throws(() => buildEnvelope(input), {code: 'BUNDLE_CROSSED_DATE'});
});

test('unverified rolling windows cannot bypass the coverage gate through packaging', () => {
  const input = fixture(); input.scope.window = 'Last 7 Days';
  for (const kind of ['comps', 'paths', 'units', 'items']) input.sources[kind].window = 'Last 7 Days';
  assert.equal(buildEnvelope(input).evidence.finishCoverage.method,'exact-patch-start-with-conservative-day-bound');
  delete input.evidence.patchAtStart;
  assert.throws(() => buildEnvelope(input), {code: 'BUNDLE_PATCH_EVIDENCE_MISSING'});
});

test('old patch metadata and a patch switch during capture cannot prove full coverage',()=>{
  const old=fixture();old.evidence.patchAtStart.fetchedAt='2026-12-14T01:00:00Z';
  assert.throws(()=>buildEnvelope(old),{code:'BUNDLE_STALE_PATCH_EVIDENCE'});
  const switched=fixture();switched.evidence.patchAtFinish.patch='19.1d';
  assert.throws(()=>buildEnvelope(switched),{code:'PATCH_CHANGED_DURING_CAPTURE'});
  const ending=fixture();ending.scope.window='Last 7 Days';
  for(const kind of ['comps','paths','units','items'])ending.sources[kind].window=ending.scope.window;
  ending.finishedAt='2026-12-15T04:01:30.448Z';
  assert.throws(()=>buildEnvelope(ending),{code:'WINDOW_COVERAGE_INSUFFICIENT'});
});

test('invalid captures retain the exact previous output bytes', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'collector-atomic-'));
  try {
    const file = join(folder, 'current.json');
    const previous = '{"previous":"complete"}\n';
    await writeFile(file, previous);
    const bad = fixture(); bad.counts.augments = 2;
    await assert.rejects(saveCapture(bad, file), {code: 'BUNDLE_COUNT_MISMATCH'});
    assert.equal(await readFile(file, 'utf8'), previous);
    const result = await saveCapture(fixture(), file);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), result);
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
});

test('a relative sample disagreement vetoes a bundle even when its scope labels match',()=>{
  const input=fixture();
  input.sources.items.compsAnalyzed=28000;
  assert.throws(()=>buildEnvelope(input),{code:'BUNDLE_POPULATION_MISMATCH'});
  input.sources.items.compsAnalyzed=10100;
  assert.doesNotThrow(()=>buildEnvelope(input));
});

test('end-of-run window evidence must still match every ranked source',()=>{
  const input=fixture();
  input.evidence.dateSelection={selected:'Full Patch',menus:{comps:['Full Patch'],units:['Full Patch'],items:['Full Patch']}};
  assert.equal(buildEnvelope(input).scope.window,'Full Patch');
  input.evidence.dateSelection.menus.items=['Last 7 Days'];
  assert.throws(()=>buildEnvelope(input),{code:'WINDOW_COVERAGE_UNVERIFIED'});
});
