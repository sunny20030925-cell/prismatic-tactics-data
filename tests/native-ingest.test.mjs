import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';

const code = await readFile(new URL('../native-ingest.cjs', import.meta.url), 'utf8');
const moduleObject = {exports: {}};
// The production functions isolate has neither Node dependencies nor a
// guaranteed Web Crypto/TextEncoder. Exercise that exact absence here.
runInNewContext(code, {module: moduleObject, exports: moduleObject.exports,
  crypto: undefined, TextEncoder: undefined, Buffer: undefined, require: undefined, fetch: undefined});
const {validateEnvelope, runNativeIngest} = moduleObject.exports;
const HASH = text => createHash('sha256').update(text, 'utf8').digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const REPO = 'sunny20030925-cell/prismatic-tactics-data';
const CAPTURE_URL = 'https://raw.githubusercontent.com/' + REPO + '/refs/heads/main/data/current.json';
const NOW = Date.parse('2026-12-15T01:21:00.000Z');
const OLD_SNAPSHOT = 's_' + '0'.repeat(40);
const NEW_SNAPSHOT = 's_' + '1'.repeat(40);
const BLOB = '2'.repeat(40);
const release = 'a'.repeat(64);
function proof(state, batch, repairs=0, totalBatches=24) {
  return {release, state, total:188, passed:state==='passed'?188:batch*7, failed:state==='rebuilding'?1:0,
    skipped:0, batches:totalBatches, completed_batches:batch, repairs, checkedAt:new Date(NOW).toISOString()};
}
const KINDS = ['comps', 'paths', 'units', 'items', 'artifacts', 'augments'];
const NAMES = Object.fromEntries(['get_repo', 'fetch_file'].map(name => [name, 'mcp__codex_apps__github_' + name])
  .concat(['read_source_requirements', 'start_refresh', 'stage_source', 'continue_refresh', 'finalize_refresh', 'read_refresh_status']
    .map(name => [name, 'mcp__codex_apps__s19_' + name])));
const taipei = milliseconds => new Date(milliseconds + 28800000).toISOString().replace('Z', '+08:00');

function rehash(envelope) {
  envelope.sha256 = HASH(JSON.stringify(envelope.sources));
  return envelope;
}

function fixture() {
  const common = {patch: '19.1c', retrievedDate: '2026-12-15', timezone: 'Asia/Taipei', queue: 'Ranked', rank: 'Emerald+', window: 'Last 7 Days'};
  const unitKeys = ['rakan19', 'annie19', 'ashe19', 'camille19', 'elise19', 'gnar19', 'katarina19'];
  const unitIds = unitKeys.map(key => 'da_' + key);
  const team = unitIds.map(id => [id, 2, 'DA_AdaptiveHelm']);
  const compIds = ['430010', '430012'];
  const captureAt = minute => taipei(Date.parse('2026-12-15T01:00:00.000Z') + minute * 60000);
  const sources = {
    comps: {...common, source: 'https://www.metatft.com/comps', capturedAt: captureAt(5), compsAnalyzed: 10000,
      rows: compIds.map(id => [id, '稜鏡 🎵 Seraphine', 'S', 'lvl 7|Medium', 'DA_Test:2', copy(team), '4.25', '0.7', '15%', '52%'])},
    paths: {...common, source: 'https://www.metatft.com/comps', rows: compIds.map(id => ({id,
      early: [4, 5, 6, 7].map(level => [unitKeys.slice(0, level), '52% Round Win Rate']),
      levelling: [4, 5, 6, 7, 8].map(level => ['Lvl ' + level, '3-2', '0']), positions: unitKeys.map((key, index) => [key, index])}))},
    units: {...common, source: 'https://www.metatft.com/units', capturedAt: captureAt(8), compsAnalyzed: 12000,
      rows: unitIds.map(id => [id, 'A', 4.4, 14, 1200, 10, ['DA_AdaptiveHelm']])},
    items: {...common, source: 'https://www.metatft.com/items', capturedAt: captureAt(10), compsAnalyzed: 11000,
      rows: [{id: 'DA_AdaptiveHelm', name: '適性神盔', kind: 'item', base: null, tier: 'S', avgPlace: 4.2, winRate: 15, games: 1100, pickRate: 10, holders: unitIds},
        {id: 'DA_InfinityForce', name: '無盡之力', kind: 'artifact', base: null, tier: 'A', avgPlace: 4.3, winRate: 14, games: 550, pickRate: 5, holders: unitIds}]},
    augments: {source: 'https://www.metatft.com/augments', patch: common.patch, retrievedDate: common.retrievedDate,
      scope: 'Set 19 · MetaTFT Esports Team', idNamespace: 'metatft', rows: [['da_vipaccessii', 'S'], ['da_threefourtime', 'A']],
      extra: [['Component Buffet', '散裝自助餐', 'A銀', '裝備']],
      identityChecks: [{sourceId: 'da_vipaccessii', name: 'Blind Box II', rarity: '金', effect: 'Gain a random Prismatic Augment, but lose 8 gold.'}]},
  };
  const start = '2026-12-15T01:00:00.000Z', finish = '2026-12-15T01:20:00.000Z';
  const patchStart = '2026-12-09T04:01:30.447Z';
  const patch = fetchedAt => ({source: 'https://api-hc.metatft.com/tft-stat-api/patch', patch: common.patch, startedAt: patchStart, fetchedAt,
    metadata: {patch: '19.1', b_patch_version: 'c', start: patchStart}});
  const census = minute => ({countMethod: 'rendered-row-id-census', sourceIds: [...compIds], independentCount: 2,
    passes: 2, stablePasses: 2, loadedTitles: 2, pageEnd: {scrollY: 1000, viewport: 800, height: 1800}, capturedAt: captureAt(minute)});
  const evidence = {
    patchAtStart: patch('2026-12-15T01:00:01.000Z'), patchAtFinish: patch('2026-12-15T01:19:59.000Z'),
    comps: {header: {denominator: 10000, filters: ['Ranked', common.patch, common.window, 'Emerald +'], independentCount: 2, countMethod: 'rendered-row-id-census'},
      countMethod: 'rendered-row-id-census', sourceIds: [...compIds], censusAtStart: census(1), censusAtFinish: census(4), expanded: 2, earlyBoards: 8},
    units: {header: {denominator: 12000, count: 7}, independentObservedCount: 7},
    items: {header: {denominator: 11000, count: 2}, independentObservedCount: 2},
    augments: {capturedAt: captureAt(13), independentCounts: {tierList: {count: 3}, table: {count: 3}, finalTable: 3},
      identityChecks: copy(sources.augments.identityChecks)},
    coverage: {comps: {visible: true}, units: {visible: true}, items: {visible: true}},
  };
  const rolling = Date.parse(finish) - 7 * 86400000, calendar = Date.parse(finish) - 6 * 86400000;
  evidence.finishCoverage = {method: 'exact-patch-start-with-conservative-day-bound', patch: common.patch, window: common.window,
    patchSource: evidence.patchAtFinish.source, patchStartedAt: patchStart, patchFetchedAt: evidence.patchAtFinish.fetchedAt, verifiedAt: finish, days: 7,
    rollingLowerBound: new Date(rolling).toISOString(), latestCalendarLowerBound: new Date(calendar).toISOString(),
    conservativeLowerBound: new Date(calendar).toISOString(), marginMs: Date.parse(patchStart) - calendar};
  return rehash({schemaVersion: 1, collectorVersion: 2, publicationStatus: 'collected-awaiting-site-cross-validation',
    capturedDate: common.retrievedDate, patch: common.patch, scope: {queue: common.queue, rank: common.rank, window: common.window},
    startedAt: start, finishedAt: finish, independentCounts: {comps: 2, units: 7, items: 2, augments: 3}, sources, evidence});
}

function mockTools(envelope, options = {}) {
  let clock = NOW, run = null, lastFetch = null;
  const calls = [], stored = {}, original = copy(envelope), counts = [2, 7, 2, 3];
  let pointer = options.bundled ? 'bundled-1234567890abcdef' : OLD_SNAPSHOT;
  let data = {snapshotId: pointer, patch: original.patch, observedAt: '2026-12-14', capturedAt: '2026-12-14T09:05:00.000+08:00',
    scope: 'Ranked / Emerald+ / Last 7 Days', counts, artifacts: 1, denominators: {comps: 10000, units: 12000, items: 11000}, runId: 'r_' + '9'.repeat(40)};
  const complete = kind => {
    const source = original.sources[kind === 'artifacts' ? 'items' : kind];
    return {status: 'complete', observed_count: kind === 'paths' ? 2 : kind === 'artifacts' ? 1 : original.independentCounts[kind],
      captured_at: source.capturedAt || source.retrievedDate, attempts: 1};
  };
  const wrapper = value => {
    if (options.wrap === 'text') return {content: [{type: 'text', text: JSON.stringify({result: {structuredContent: value}})}]};
    return {structuredContent: {structuredContent: copy(value)}};
  };
  const tools = {};
  function tool(name, implementation) {
    tools[NAMES[name]] = async args => {
      calls.push({name, args: copy(args)});
      if (options.fail === name || options.fail === name + ':' + args.kind) return {structuredContent: {isError: true, error: {code: 'SOURCE_BLOCKED', message: 'fixture native failure'}}};
      const value = await implementation(args);
      return wrapper(value);
    };
  }
  tool('get_repo', () => ({repository_full_name: REPO, owner: {login: 'sunny20030925-cell'}, name: 'prismatic-tactics-data',
    default_branch: 'main', visibility: options.private ? 'private' : 'public'}));
  tool('fetch_file', () => ({content: options.content === undefined ? JSON.stringify(original) : options.content, encoding: 'utf-8', sha: BLOB,
    display_url: 'https://github.com/' + REPO + '/blob/main/data/current.json', ...(options.file || {})}));
  tool('read_source_requirements', () => ({release_gate:options.noGate?null:'finalize_refresh',supported_patch: options.supportedPatch || '19.1c', capture_date: '2026-12-15', timezone: 'Asia/Taipei',
    queue: 'Ranked', rank: 'Emerald+', source_mode: options.mode || 'connected-cloud-browser'}));
  tool('start_refresh', ({request_id}) => {
    if (run) return run;
    run = {run_id: 'r_' + HASH(request_id).slice(0, 40), status: 'collecting', started_at: new Date(clock).toISOString(),
      source_mode: options.startMode || 'connected-cloud-browser', snapshot_id: null, completed_at: null, error: null,
      sources: Object.fromEntries(KINDS.map(kind => [kind, {status: 'pending', observed_count: null, captured_at: null}])), missing: [...KINDS]};
    if (options.wrongRun) run.run_id = 'r_' + 'f'.repeat(40);
    if (options.resume) {
      run.sources=Object.fromEntries(KINDS.map(kind=>[kind,complete(kind)])); run.missing=[];
      Object.assign(run,copy(options.resume));
    }
    if (options.already) {
      run.status = 'published'; run.sources = Object.fromEntries(KINDS.map(kind => [kind, complete(kind)])); run.missing = [];
      run.completed_at = new Date(Date.parse(original.finishedAt) + 1000).toISOString(); run.snapshot_id = NEW_SNAPSHOT;
      pointer = NEW_SNAPSHOT; lastFetch = run.completed_at;
      run.verification={...proof('passed',24),checkedAt:run.completed_at};
      data = {...data, snapshotId: pointer, runId: run.run_id, observedAt: original.capturedDate, capturedAt: original.sources.comps.capturedAt};
    }
    return run;
  });
  tool('stage_source', ({kind, raw}) => {
    stored[kind] = copy(raw); run.sources[kind] = complete(kind);
    run.missing = KINDS.filter(key => run.sources[key].status !== 'complete'); run.status = run.missing.length ? 'collecting' : 'ready';
    if (options.wrongCount === kind) run.sources[kind].observed_count++;
    return run;
  });
  tool('continue_refresh', ({kind}) => {
    assert.equal(kind, 'artifacts'); assert(stored.items);
    stored.artifacts = {derivedFrom: 'items', rows: stored.items.rows.filter(row => row.kind === 'artifact'), collectorEvidence: copy(stored.items.collectorEvidence)};
    run.sources.artifacts = complete('artifacts'); run.missing = []; run.status = 'ready'; return run;
  });
  tool('finalize_refresh', () => {
    if (options.finalReady) return run;
    if (options.steps?.length) return Object.assign(run,copy(options.steps.shift()));
    run.verification=proof('passed',24,run.verification?.repairs||0);
    run.error=null;
    run.status = options.unchanged ? 'unchanged' : 'published'; run.completed_at = new Date(clock).toISOString(); lastFetch = run.completed_at;
    if (options.oldCompletion) run.completed_at = new Date(clock - 1000).toISOString();
    if (!options.unchanged) {
      pointer = NEW_SNAPSHOT;
      data = {...data, snapshotId: pointer, runId: run.run_id, observedAt: original.capturedDate, capturedAt: original.sources.comps.capturedAt};
    }
    run.snapshot_id = pointer; return run;
  });
  tool('read_refresh_status', ({run_id}) => {
    assert.equal(run_id, run.run_id);
    const result = {release_gate:{release,minimum:182,active_snapshot:copy(run.verification)},status: run.status, run, data, fallback: null, last_successful_fetch_at: lastFetch, using_bundled_snapshot: options.bundled || false};
    return options.readback ? options.readback(copy(result)) : result;
  });
  return {tools, calls, stored, now: () => clock, setTime: value => { clock = value; }, pointer: () => pointer};
}

test('pure SHA-256 matches Node crypto for Unicode, padding boundaries, and large JSON without host crypto', () => {
  assert.deepEqual(Object.keys(moduleObject.exports).sort(), ['pageSampleValid', 'runNativeIngest', 'validHolder', 'validateEnvelope']);
  const base = fixture(); base.sources.comps.notes = '';
  const baseBytes = Buffer.byteLength(JSON.stringify(base.sources), 'utf8');
  const paddingCases = [55, 56, 63, 0, 1].map(remainder => 'a'.repeat((remainder - baseBytes % 64 + 64) % 64));
  for (const text of ['', ...paddingCases,
    '繁體中文 🎵 🀄 e\u0301 é \u0000 \ud800 \udfff', '稜鏡🎵é'.repeat(40000)]) {
    const envelope = fixture(); envelope.sources.comps.notes = text; rehash(envelope);
    const result = validateEnvelope(envelope, {now: NOW, supportedPatch: '19.1c'});
    assert.equal(result.sha256, HASH(JSON.stringify(envelope.sources)));
  }
  const corrupt = fixture(); corrupt.sources.comps.rows[0][1] += ' altered';
  assert.throws(() => validateEnvelope(corrupt, {now: NOW, supportedPatch: '19.1c'}), {code: 'COLLECTOR_HASH_MISMATCH'});
});

test('one GitHub capture feeds five native stages, the same-item artifact derivation, finalize, and exact run readback', async () => {
  const envelope = fixture(), untouched = JSON.stringify(envelope), mock = mockTools(envelope, {wrap: 'text'}), events = [];
  const result = await runNativeIngest({...mock, onProgress: event => events.push(copy(event))});
  assert.equal(result.status, 'published'); assert.equal(result.new_capture, true); assert.equal(result.currentBlobSHA, BLOB);
  assert.equal(mock.calls.filter(call => call.name === 'fetch_file').length, 1);
  assert.deepEqual(mock.calls.map(call => call.name), ['get_repo', 'fetch_file', 'read_source_requirements', 'start_refresh',
    'stage_source', 'stage_source', 'stage_source', 'stage_source', 'stage_source', 'continue_refresh', 'finalize_refresh', 'read_refresh_status']);
  assert.deepEqual(mock.calls[1].args, {repository_full_name: REPO, path: 'data/current.json', ref: 'main', encoding: 'utf-8'});
  assert.deepEqual(mock.calls.filter(call => call.name === 'stage_source').map(call => call.args.kind), ['comps', 'paths', 'units', 'items', 'augments']);
  assert.deepEqual(Object.keys(mock.stored).sort(), [...KINDS].sort());
  for (const kind of ['comps', 'paths', 'units', 'items', 'augments']) {
    const raw = mock.stored[kind], proof = raw.collectorEvidence;
    assert.equal(raw.capturedAt, envelope.sources[kind].capturedAt); assert.equal(raw.retrievedDate, envelope.sources[kind].retrievedDate);
    assert.equal(proof.sha256, envelope.sha256); assert.equal(proof.currentBlobSHA, BLOB); assert.equal(proof.url, CAPTURE_URL);
    assert.equal(proof.fetchedAt, new Date(NOW).toISOString()); assert.equal(proof.collectorStartedAt, envelope.startedAt);
    assert.equal(proof.collectorFinishedAt, envelope.finishedAt); assert.deepEqual(proof.evidence, envelope.evidence);
    assert.deepEqual(proof.independentCounts, envelope.independentCounts); assert.equal(proof.sources, undefined);
  }
  assert.equal(mock.stored.augments.idNamespace, 'metatft'); assert.equal(mock.stored.augments.rows[0][0], 'da_vipaccessii');
  assert.deepEqual(mock.stored.augments.identityChecks, envelope.sources.augments.identityChecks);
  assert.deepEqual(mock.stored.artifacts.collectorEvidence, mock.stored.items.collectorEvidence);
  assert.equal(mock.calls.at(-1).args.run_id, result.run_id); assert.equal(events.at(-1).phase, 'verified_complete');
  assert.equal(JSON.stringify(envelope), untouched);
});

test('fresh unchanged preserves the previous snapshot date and also accepts a bundled baseline', async () => {
  for (const bundled of [false, true]) {
    const mock = mockTools(fixture(), {unchanged: true, bundled});
    const result = await runNativeIngest(mock);
    assert.equal(result.status, 'unchanged'); assert.equal(result.new_capture, true);
    assert.equal(result.readback.data.observedAt, '2026-12-14');
    assert.equal(mock.pointer(), bundled ? 'bundled-1234567890abcdef' : OLD_SNAPSHOT);
    assert.equal(result.readback.run.sources.comps.captured_at, fixture().sources.comps.capturedAt);
  }
});

test('an existing published capture is already_current, never restaged or given a new capture date', async () => {
  const mock = mockTools(fixture(), {already: true});
  const result = await runNativeIngest(mock);
  assert.equal(result.status, 'already_current'); assert.equal(result.new_capture, false);
  assert.equal(result.readback.run.completed_at, '2026-12-15T01:20:01.000Z');
  assert.deepEqual(mock.calls.map(call => call.name), ['get_repo', 'fetch_file', 'read_source_requirements', 'start_refresh', 'read_refresh_status']);
  assert.equal(result.collectorStartedAt, fixture().startedAt);
});

test('schema, scope, real timestamps, census, denominators, and exact patch coverage fail closed', () => {
  const cases = [
    ['schema', e => { e.collectorVersion = 1; }, 'COLLECTOR_SCHEMA_INVALID'],
    ['publication', e => { e.publicationStatus = 'published'; }, 'COLLECTOR_SCHEMA_INVALID'],
    ['stale start', e => { e.startedAt = '2026-12-14T23:20:59.999Z'; }, 'COLLECTOR_STALE_CAPTURE'],
    ['future finish', e => { e.finishedAt = '2026-12-15T01:22:00.000Z'; }, 'COLLECTOR_STALE_CAPTURE'],
    ['date relabel', e => { e.capturedDate = '2026-12-14'; }, 'COLLECTOR_WRONG_DATE'],
    ['old raw time', e => { e.sources.units.capturedAt = '2026-12-14T09:08:00.000+08:00'; }, 'COLLECTOR_SOURCE_TIME_INVALID'],
    ['mixed window', e => { e.sources.items.window = 'Last 3 Days'; }, 'COLLECTOR_WRONG_SCOPE'],
    ['canonical aliases', e => { e.sources.augments.idNamespace = 'canonical'; }, 'COLLECTOR_WRONG_SCOPE'],
    ['missing source', e => { delete e.sources.items; }, 'COLLECTOR_INCOMPLETE'],
    ['duplicate units', e => { e.sources.units.rows[1][0] = e.sources.units.rows[0][0]; }, 'COLLECTOR_SOURCE_INVALID'],
    ['independent count', e => { e.independentCounts.units = 6; }, 'COLLECTOR_COUNT_MISMATCH'],
    ['denominator', e => { e.evidence.items.header.denominator++; }, 'COLLECTOR_DENOMINATOR_INVALID'],
    ['old expanded-count claim', e => { delete e.evidence.comps.censusAtStart; }, 'COLLECTOR_CENSUS_INVALID'],
    ['missing census ID', e => { e.evidence.comps.censusAtFinish.sourceIds.pop(); }, 'COLLECTOR_CENSUS_INVALID'],
    ['unstable census', e => { e.evidence.comps.censusAtStart.stablePasses = 1; }, 'COLLECTOR_CENSUS_INVALID'],
    ['not at bottom', e => { e.evidence.comps.censusAtFinish.pageEnd.scrollY = 0; }, 'COLLECTOR_CENSUS_INVALID'],
    ['different path', e => { e.sources.paths.rows[1].id = '430099'; }, 'COLLECTOR_PATH_MISMATCH'],
    ['incomplete early board', e => { e.sources.paths.rows[0].early[3][0].pop(); }, 'COLLECTOR_PATH_INCOMPLETE'],
    ['duplicate cell', e => { e.sources.paths.rows[0].positions[1][1] = 0; }, 'COLLECTOR_PATH_INCOMPLETE'],
    ['augment second view', e => { e.evidence.augments.independentCounts.table.count++; }, 'COLLECTOR_COUNT_MISMATCH'],
    ['stale patch evidence', e => { e.evidence.patchAtStart.fetchedAt = '2026-12-14T00:00:00.000Z'; }, 'COLLECTOR_PATCH_EVIDENCE_INVALID'],
    ['patch switched', e => { e.evidence.patchAtFinish.metadata.b_patch_version = 'd'; }, 'COLLECTOR_PATCH_EVIDENCE_INVALID'],
    ['coverage fabrication', e => { e.evidence.finishCoverage.marginMs++; }, 'COLLECTOR_COVERAGE_INVALID'],
    ['invalid calendar date', e => { e.evidence.patchAtStart.metadata.start = '2026-11-31T04:01:30.447Z'; }, 'COLLECTOR_PATCH_EVIDENCE_INVALID'],
  ];
  for (const [name, change, expected] of cases) {
    const envelope = fixture(); change(envelope); rehash(envelope);
    assert.throws(() => validateEnvelope(envelope, {now: NOW, supportedPatch: '19.1c'}), error => error.code === expected, name);
  }
  const boundary = fixture();
  boundary.finishedAt = '2026-12-15T04:01:30.448Z'; boundary.startedAt = '2026-12-15T03:00:00.000Z';
  boundary.evidence.patchAtStart.fetchedAt = '2026-12-15T03:00:00.001Z'; boundary.evidence.patchAtFinish.fetchedAt = boundary.finishedAt;
  assert.throws(() => validateEnvelope(boundary, {now: '2026-12-15T04:01:30.448Z', supportedPatch: '19.1c'}), {code: 'COLLECTOR_COVERAGE_INSUFFICIENT'});
});

test('a ready run that ages beyond two hours cannot finalize or replace the old pointer', async () => {
  const envelope = fixture(), mock = mockTools(envelope);
  await assert.rejects(runNativeIngest({...mock, onProgress: event => {
    if (event.phase === 'ready') mock.setTime(Date.parse(envelope.startedAt) + 2 * 60 * 60 * 1000 + 1);
  }}), {code: 'COLLECTOR_STALE_CAPTURE'});
  assert.equal(mock.calls.filter(call => call.name === 'fetch_file').length, 1);
  assert.equal(mock.calls.some(call => call.name === 'finalize_refresh'), false); assert.equal(mock.pointer(), OLD_SNAPSHOT);
});

test('private repositories, missing or malformed files, wrong runs, and native errors stop without retry', async () => {
  const cases = [
    [{private: true}, 'NATIVE_REPOSITORY_NOT_PUBLIC'],
    [{content: '{truncated'}, 'COLLECTOR_JSON_INVALID'],
    [{content: ' '.repeat(2 * 1024 * 1024 + 1)}, 'COLLECTOR_TOO_LARGE'],
    [{file: {git_lfs_pointer: true}}, 'NATIVE_CAPTURE_INVALID'],
    [{file: {sha: ''}}, 'NATIVE_CAPTURE_INVALID'],
    [{supportedPatch: '19.1d'}, 'COLLECTOR_WRONG_SCOPE'],
    [{mode: 'public-collector'}, 'NATIVE_SOURCE_MODE_CONFLICT'],
    [{startMode: 'public-collector'}, 'NATIVE_SOURCE_MODE_CONFLICT'],
    [{wrongRun: true}, 'NATIVE_RUN_MISMATCH'],
    [{wrongCount: 'units'}, 'NATIVE_SOURCE_MISMATCH'],
    [{fail: 'fetch_file'}, 'NATIVE_TOOL_ERROR'],
    [{fail: 'stage_source:units'}, 'NATIVE_TOOL_ERROR'],
    [{fail: 'continue_refresh'}, 'NATIVE_TOOL_ERROR'],
    [{fail: 'finalize_refresh'}, 'NATIVE_TOOL_ERROR'],
  ];
  for (const [options, expected] of cases) {
    const mock = mockTools(fixture(), options);
    await assert.rejects(runNativeIngest(mock), error => error.code === expected, JSON.stringify(options).slice(0, 100));
    assert(mock.calls.filter(call => call.name === 'fetch_file').length <= 1); assert.equal(mock.pointer(), OLD_SNAPSHOT);
    if (options.fail) {
      const [name, kind] = options.fail.split(':');
      assert.equal(mock.calls.at(-1).name, name);
      if (kind) assert.equal(mock.calls.at(-1).args.kind, kind);
      assert.equal(mock.calls.filter(call => call.name === name && (!kind || call.args.kind === kind)).length, 1);
    }
  }
});

test('ready, stale completion, mismatched readback, and superseded terminal runs cannot claim success', async () => {
  const cases = [
    [{finalReady: true}, 'NATIVE_FINALIZE_INCOMPLETE'],
    [{oldCompletion: true}, 'NATIVE_READBACK_UNVERIFIED'],
    [{readback: status => { status.run.sources.items.observed_count++; return status; }}, 'NATIVE_SOURCE_MISMATCH'],
    [{readback: status => { status.data.snapshotId = OLD_SNAPSHOT; return status; }}, 'NATIVE_READBACK_UNVERIFIED'],
    [{readback: status => { status.run.status = 'ready'; return status; }}, 'NATIVE_READBACK_UNVERIFIED'],
    [{readback: status => { status.fallback = 'model_changed'; return status; }}, 'NATIVE_READBACK_UNVERIFIED'],
    [{already: true, readback: status => { status.data.snapshotId = OLD_SNAPSHOT; return status; }}, 'NATIVE_READBACK_UNVERIFIED'],
    [{fail: 'read_refresh_status'}, 'NATIVE_TOOL_ERROR'],
  ];
  for (const [options, expected] of cases) {
    const mock = mockTools(fixture(), options);
    await assert.rejects(runNativeIngest(mock), error => error.code === expected);
    assert.equal(mock.calls.filter(call => call.name === 'finalize_refresh').length, options.already ? 0 : 1);
  }
});

test('19.2 exact separate Baron instances and labelled underfilled early boards pass, unlabelled or collapsed positions fail',()=>{
 const a=fixture();
 a.patch='19.2';
 for(const s of Object.values(a.sources))s.patch='19.2';
 for(const entry of [a.evidence.patchAtStart,a.evidence.patchAtFinish]){entry.patch='19.2';entry.metadata.patch='19.2';entry.metadata.b_patch_version='';}
 a.evidence.finishCoverage.patch='19.2';a.evidence.comps.header.filters[1]='19.2';
 for(const kind of ['units','items']){a.sources[kind].compsAnalyzed=10000;a.evidence[kind].header.denominator=10000;}
 const path=a.sources.paths.rows[0], team=a.sources.comps.rows[0][5];
 for(const hex of [25,26]){
   team.push(['da_baronnashor19',0,'']);
   path.positions.push(['baronnashor19',hex]);
 }
 path.positionInstances=[25,26].map(hex=>({sourceUnitKey:'baronnashor19',hex,sourceInstanceId:'baronnashor19@'+hex}));
 path.early[0][0].pop();
 path.earlySourceLevels=[4,5,6,7];
 const opts={now:NOW,supportedPatch:'19.2'};
 assert.doesNotThrow(()=>validateEnvelope(rehash(a),opts));
 delete path.earlySourceLevels;
 assert.throws(()=>validateEnvelope(rehash(a),opts),{code:'COLLECTOR_PATH_INCOMPLETE'});
 path.earlySourceLevels=[4,5,6,7];path.positionInstances.pop();
 assert.throws(()=>validateEnvelope(rehash(a),opts),{code:'COLLECTOR_PATH_INCOMPLETE'});
});

const step = (batch,repairs=0) => ({
  status:batch?'testing':'rebuilding',verification:proof(batch?'testing':'rebuilding',batch,repairs),
  error:batch?null:{code:'REGRESSION_FAILED'},next:'finalize_refresh',
});
const through23 = (first=1,repairs=0) => Array.from({length:24-first},(_,i)=>step(i+first,repairs));

test('V44 completes all 24 batches with one capture and one run',async()=>{
  const mock=mockTools(fixture(),{steps:through23()});
  const result=await runNativeIngest(mock);
  const calls=mock.calls.filter(c=>c.name==='finalize_refresh');
  assert.equal(calls.length,24);
  assert(calls.every(c=>c.args.run_id===result.run_id));
  assert.equal(mock.calls.filter(c=>c.name==='fetch_file').length,1);
  assert.equal(result.readback.run.verification.passed,188);
});

test('rebuild discards partial progress and completes a fresh full suite',async()=>{
  const mock=mockTools(fixture(),{steps:[step(1),step(2),step(0,1),...through23(1,1)]});
  const result=await runNativeIngest(mock);
  assert.equal(result.readback.run.verification.repairs,1);
  assert.equal(mock.calls.filter(c=>c.name==='finalize_refresh').length,27);
  assert.equal(mock.calls.filter(c=>c.name==='stage_source').length,5);
});

test('interrupted verification resumes with no restaging or repeated capture',async()=>{
  for(const [batch,repairs] of [[17,0],[0,1]]){
    const mock=mockTools(fixture(),{resume:step(batch,repairs),steps:through23(batch+1,repairs)});
    await runNativeIngest(mock);
    assert.equal(mock.calls.filter(c=>c.name==='finalize_refresh').length,24-batch);
    assert(!mock.calls.some(c=>c.name==='stage_source'||c.name==='continue_refresh'));
  }
});

test('blocked, stalled, regressed, swapped and skipped checks stop immediately',async()=>{
  for(const [options,code] of [
    [{noGate:true},'NATIVE_GATE_MISSING'],
    [{steps:[step(1),step(1)]},'NATIVE_GATE_STALLED'],
    [{steps:[step(1),step(3)]},'NATIVE_GATE_STALLED'],
    [{steps:[step(1),{...step(2),verification:{...step(2).verification,release:'c'.repeat(64)}}]},'NATIVE_GATE_STALLED'],
    [{steps:[step(1),{...step(2),verification:{...step(2).verification,skipped:1}}]},'NATIVE_GATE_INVALID'],
    [{steps:[step(0,1),step(0,1)]},'NATIVE_GATE_INVALID'],
    [{steps:[{status:'blocked',error:{code:'REGRESSION_FAILED'}}]},'NATIVE_GATE_BLOCKED'],
    [{steps:[{...step(1),run_id:'r_'+'f'.repeat(40)}]},'NATIVE_RUN_MISMATCH'],
    [{steps:[{...step(1),next:'repair_required'}]},'NATIVE_GATE_INVALID'],
  ]){
    const mock=mockTools(fixture(),options);
    await assert.rejects(runNativeIngest(mock),{code});
    assert.equal(mock.pointer(),OLD_SNAPSHOT);
  }
});

test('a stalled capture expires between batches before any additional finalize',async()=>{
  const mock=mockTools(fixture(),{steps:[step(1)]});
  const onProgress=e=>{if(e.phase==='verification')mock.setTime(NOW+3*3600000);};
  await assert.rejects(runNativeIngest({...mock,onProgress}), e=>/STALE|FRESH|EXPIRED/.test(e.code));
  assert.equal(mock.calls.filter(c=>c.name==='finalize_refresh').length,1);
  assert.equal(mock.pointer(),OLD_SNAPSHOT);
});

test('the old active receipt cannot certify an unverified new batch',async()=>{
  for(const change of [
    s=>{s.run.verification=null;},s=>{s.run.verification.skipped=1;},
    s=>{s.run.verification.checkedAt='2026-12-14T00:00:00Z';},
    s=>{s.release_gate.release='e'.repeat(64);},
    s=>{s.release_gate.active_snapshot.completed_batches=23;},
    s=>{s.run.verification.completed_batches=23;},
  ]){
    const mock=mockTools(fixture(),{readback:s=>{change(s);return s;}});
    await assert.rejects(runNativeIngest(mock),e=>/^NATIVE_GATE_/.test(e.code));
  }
});

import {measureWindow} from '../coverage.mjs';
import {prepareCycle, persistCycle, latestFull} from '../archive.mjs';
import {cycleAt,shouldCollect} from '../cadence.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

function sampleCycle(whole=false) {
  const e=fixture();
  const scope={...e.scope,patch:e.patch,retrievedDate:e.capturedDate,timezone:'Asia/Taipei',anchorDate:'2026-12-11',
    intervalDays:3,collectorLocalTime:'12:30',patchEvidence:e.evidence.patchAtStart};
  const menus={};
  if(!whole)for (const p of [e.evidence.patchAtStart,e.evidence.patchAtFinish])
    p.startedAt=p.metadata.start='2026-12-06T02:00:00.000Z';
  for (const k of ['comps','units','items']) {
    menus[k]=[scope.window];
    e.sources[k].compsAnalyzed=e.evidence[k].header.denominator=10000;
    e.evidence.coverage[k]=measureWindow(scope,scope.window,{at:'2026-12-15T01:00:30.000Z'});
  }
  e.evidence.dateSelection={menus,selected:scope.window};
  return {...e,scope,counts:e.independentCounts};
}

test('late capture belongs to the missed three-day cycle without changing observation time',()=>{
  const input=sampleCycle(),{record,candidate}=prepareCycle(input);
  assert.equal(candidate,null);
  assert.equal(record.summary.cycle.date,'2026-12-14');
  assert.equal(record.summary.windowIncludesCycle,true);
  assert.equal(record.summary.lateCapture,true);
  assert.equal(record.summary.capturedDate,'2026-12-15');
  assert.equal(record.summary.additive,false);
  assert.equal(record.summary.exactHistoricalReplay,false);
  assert.equal(record.capture.sources.comps.capturedAt,input.sources.comps.capturedAt);
  assert.equal(record.summary.counts.earlyBoards,8);
  assert.equal(record.summary.counts.artifacts,1);
  assert.throws(()=>validateEnvelope(record.capture,{now:NOW,supportedPatch:'19.1c'}),{code:'COLLECTOR_SCHEMA_INVALID'});
  assert.throws(()=>latestFull(null,record.capture),/never/);
});

test('integrity checks remain mandatory when a rolling archive cannot be published',()=>{
  for(const corrupt of [
    v=>{v.sources.units.window='Last 3 Days';},v=>{v.evidence.items.header.denominator=1;},
    v=>{v.sources.paths.rows[0].positions=[];},v=>{v.sources.paths.rows[0].early.pop();},
    v=>{v.evidence.coverage.items.window='Full Patch';},v=>{v.counts.augments++;},
    v=>{v.evidence.patchAtFinish.startedAt='2026-12-05T00:00:00.000Z';},
    v=>{v.sources.paths.rows.pop();},v=>{v.sources.comps.rows.push(v.sources.comps.rows[0]);},
    v=>{v.sources.items.rows[1].kind='normal';},v=>{delete v.evidence.dateSelection;},
  ]) {
    const input=sampleCycle();corrupt(input);assert.throws(()=>prepareCycle(input));
  }
});

test('archive writes are idempotent and cannot mutate the last complete file',async t=>{
  const path=await mkdtemp(join(tmpdir(),'tft-cycles-'));
  t.after(()=>rm(path,{recursive:true,force:true}));
  const pointer=join(path,'current.json'), previous=JSON.stringify(fixture());
  await writeFile(pointer,previous);
  const input=sampleCycle();
  const result=await persistCycle(input,path);
  const archive=join(path,result.summary.cycle.path),first=await readFile(archive,'utf8');
  assert.equal(result.archived,true);assert.equal(result.releaseCandidateUpdated,false);
  assert.equal((await persistCycle(input,path)).archived,false);
  assert.equal(await readFile(archive,'utf8'),first);
  assert.equal(await readFile(pointer,'utf8'),previous);
  const damaged=JSON.parse(first);damaged.capture.sources.units.rows.pop();
  await writeFile(archive,JSON.stringify(damaged));
  await assert.rejects(persistCycle(input,path),/readback/);
  assert.equal(await readFile(pointer,'utf8'),previous);
});

test('overlapping full snapshots select a single candidate and never sum denominators',async t=>{
  const path=await mkdtemp(join(tmpdir(),'tft-full-'));
  t.after(()=>rm(path,{recursive:true,force:true}));
  const input=sampleCycle(true);
  const {candidate,record}=prepareCycle(input);
  assert.equal(record.summary.fullPatchEligible,true);
  assert.equal(record.capture.publicationStatus,'archive-only');
  const older={...candidate,finishedAt:'2026-12-14T00:00:00Z',sha256:'a'.repeat(64)};
  assert.equal(latestFull(candidate,null),candidate);
  assert.equal(latestFull(candidate,older),candidate);
  assert.equal(latestFull(older,candidate),candidate);
  assert.equal(latestFull(older,candidate).sources.comps.compsAnalyzed,10000);
  assert.equal((await persistCycle(input,path)).releaseCandidateUpdated,true);
  assert.equal((await persistCycle(input,path)).releaseCandidateUpdated,false);
  assert.deepEqual(JSON.parse(await readFile(join(path,'current.json'),'utf8')),candidate);
});

test('12/26 backfill and 12/29 due date use Taipei time with one recovery check per existing daily run',()=>{
  const scope={...sampleCycle().scope,patch:'19.2b',anchorDate:'2026-12-14'};
  const when=new Date('2026-12-26T20:51:00Z');
  const cycle=cycleAt(scope,when);
  assert.equal(cycle.path,'archive/19.2b/2026-12-26.json');
  assert.equal(cycle.from,'2026-12-23T04:30:00.000Z');
  assert.equal(cycle.to,'2026-12-26T04:30:00.000Z');
  assert.equal(shouldCollect(scope,'schedule',when,()=>false),true);
  assert.equal(shouldCollect(scope,'schedule',when,()=>true),false);
  assert.equal(cycleAt(scope,'2026-12-29T04:29:59Z').date,'2026-12-26');
  assert.equal(cycleAt(scope,'2026-12-29T04:30:00Z').date,'2026-12-29');
  assert.equal(cycleAt(scope,'2027-01-01T04:30:00Z').date,'2027-01-01');
});

test('a missing holder list disqualifies even a whole patch from promotion',()=>{
  const input=sampleCycle(true);
  Object.assign(input.sources.items.rows[0],{id:'da_zekesherald',kind:'special',pickRate:0,games:1,holders:[],holderStatus:'not-rendered'});
  const {candidate,record}=prepareCycle(input);
  assert.equal(candidate,null);assert.deepEqual(record.summary.unavailableItemHolders,['da_zekesherald']);
  assert.equal(record.summary.fullPatchEligible,false);
});

import {prepareRank,archivePath} from '../rank-save.mjs';
import {plan} from '../rank-plan.mjs';
import {members,targets,rankFile} from '../ranks.mjs';
function rankedInput(rank){
  const input=sampleCycle(),rankMembers=members(rank);
  Object.assign(input.scope,{rank,rankMembers});
  input.evidence.ranks={};
  for(const key of ['comps','paths','units','items']){
    Object.assign(input.sources[key],{rank,rankMembers});
    if(key==='paths')continue;
    input.evidence[key].header.filters=['Ranked',input.patch,input.scope.window,rank];
    input.evidence.ranks[key]={caption:rank,checked:[...rankMembers]};
  }
  return input;
}
test('rolling snapshots are verified per rank and never passed off as a full patch',()=>{
  assert.equal(new Set(targets.map(rankFile)).size,12);
  for(const rank of targets){
    const {record,candidate}=prepareRank(rankedInput(rank),'extra-2026-12-15');
    assert.equal(candidate.scope.rank,rank);assert.equal(candidate.fullPatchEligible,false);
    assert.equal(record.capture.publicationStatus,'archive-only');assert(candidate.evidence.finishCoverage.marginMs<0);
    assert.throws(()=>validateEnvelope(candidate,{now:NOW,supportedPatch:'19.1c',rank:rank==='Gold'?'Iron':'Gold'}));
    candidate.fullPatchEligible=true;
    assert.throws(()=>validateEnvelope(candidate,{now:NOW,supportedPatch:'19.1c',rank}));
  }
});
test('a group must be read directly with all and only the checked members',()=>{
  const input=rankedInput('All Ranks');
  input.evidence.ranks.units.checked[0]='Unknown';
  assert.throws(()=>prepareRank(input,'extra-2026-12-15'));
  const next=rankedInput('Gold');next.sources.paths.rankMembers=['Diamond'];
  assert.throws(()=>prepareRank(next,'extra-2026-12-15'));
  const gap=rankedInput('Gold');Object.assign(gap.sources.items.rows[0],{id:'da_zekesherald',kind:'special',pickRate:0,games:1,holders:[],holderStatus:'not-rendered'});
  assert.equal(prepareRank(gap,'extra-2026-12-15').candidate,null);
});
test('one-off rank batch neither moves the regular date nor overwrites a completed rank',()=>{
  const s={...sampleCycle().scope,anchorDate:'2026-12-14',extraCollectionDate:'2026-12-27',ranksStartDate:'2026-12-29'};
  const saved=new Set(),check=(iso,event='schedule')=>plan(s,new Date(iso+'+08:00'),event,x=>saved.has(x));
  const extra=check('2026-12-27T06:30','push');
  assert.equal(extra.batch,'extra-2026-12-27');assert.equal(extra.ranks.length,12);
  saved.add('data/'+archivePath(s,extra.batch,'Gold'));
  assert(!check('2026-12-27T06:31','push').ranks.includes('Gold'));
  assert.equal(check('2026-12-28T12:30').ranks.length,0);
  assert.equal(check('2026-12-29T12:30').batch,'2026-12-29');
  assert.equal(check('2026-12-29T12:30').ranks.length,12);
  assert.equal(check('2027-01-01T12:30').batch,'2027-01-01');
});
import {fromArchive} from '../rank-save.mjs';
test('archived rank replay keeps original capture and rejects wrong rank, hash and stale data',()=>{
  const input=rankedInput('Gold'),batch='extra-2026-12-15', {record}=prepareRank(input,batch);
  const replay=(rank='Gold',now=NOW)=>fromArchive(record,input.scope,batch,rank,now);
  assert.equal(replay().sha256,record.capture.sha256);
  assert.throws(()=>replay('Silver'));
  assert.throws(()=>replay('Gold',Date.parse(record.capture.finishedAt)+86400000));
  record.capture.sources.items.rows.pop();assert.throws(()=>replay());
});
test('only three observed zero-rounded special items with matching blank cell evidence may disclose missing holders',()=>{
  const {validHolder}=moduleObject.exports;
  for(const id of ['da_zekesherald','da_chaliceofpower','da_randuinsomen']){
    const row={id,kind:'special',base:null,holderStatus:'not-rendered',holders:[],pickRate:0,games:10};
    const evidence={sources:{items:{compsAnalyzed:5000000}},evidence:{items:{identities:[{index:0,sourceId:id,sourceLinks:[]}]}}};
    assert.equal(validHolder(row,0,evidence),true);
    for(const patch of [{kind:'artifact'},{base:'other'},{games:0},{holders:undefined},{id:'other'},{holderStatus:undefined},{pickRate:1},{games:5000},{holders:['invented']}]){
      assert.equal(validHolder({...row,...patch},0,evidence),false);
    }
    evidence.evidence.items.identities[0].sourceLinks.push('observed');
    assert.equal(validHolder(row,0,evidence),false);
  }
});
test('suspended complete staging with or without a receipt continues the exact checkpoint without new stages',async()=>{
  for(const batch of [0,4]){
    const resume={status:'collecting',next:'finalize_refresh',verification:batch?proof('testing',batch):null,updated_at:new Date(NOW-310000).toISOString()};
    const mock=mockTools(fixture(),{resume,steps:through23(batch+1)});
    const r=await runNativeIngest(mock);
    assert.equal(r.result,'published');
    assert.equal(mock.calls.filter(c=>c.name==='finalize_refresh').length,24-batch);
    assert.equal(mock.calls.filter(c=>c.name==='fetch_file').length,1);
    assert(!mock.calls.some(c=>['stage_source','continue_refresh'].includes(c.name)));
  }
});
test('lost acknowledgement reads the same proven batch and never executes it twice',async()=>{
  const mock=mockTools(fixture(),{steps:through23()});
  const fn=mock.tools[NAMES.finalize_refresh];let times=0;
  mock.tools[NAMES.finalize_refresh]=async a=>{
    const r=await fn(a);return ++times===2?{isError:true,content:[]}:r;
  };
  const r=await runNativeIngest(mock);
  assert.equal(r.result,'published');assert.equal(times,24);
  assert.equal(mock.calls.filter(c=>c.name==='read_refresh_status').length,2);
  assert(mock.calls.filter(c=>c.name==='finalize_refresh').every(c=>c.args.run_id===r.run_id));
});
test('no retry for an unconfirmed source or changed suspended checkpoint',async()=>{
  const mock=mockTools(fixture(),{resume:step(3),steps:through23(4),readback:s=>({...s,run:{...s.run,status:'collecting',next:'finalize_refresh',updated_at:new Date(NOW-310000).toISOString(),verification:proof('testing',5)}})});
  mock.tools[NAMES.finalize_refresh]=async()=>({isError:true,content:[]});
  await assert.rejects(runNativeIngest(mock),e=>e.code==='NATIVE_GATE_STALLED');
  assert.equal(mock.pointer(),OLD_SNAPSHOT);
});
test('a live lease is honored, then the same staged run resumes once with no new page fetch',async()=>{
  const resume={...step(2),status:'collecting',updated_at:new Date(NOW).toISOString()};
  const mock=mockTools(fixture(),{resume,steps:through23(3)});
  const box={exports:{}},delays=[];
  runInNewContext(code,{module:box,exports:box.exports,setTimeout:(callback,delay)=>{
    delays.push(delay);mock.setTime(NOW+delay);callback();
  }});
  const r=await box.exports.runNativeIngest(mock);
  assert.deepEqual(delays,[305000]);assert.equal(r.result,'published');
  assert.equal(mock.calls.filter(c=>c.name==='read_refresh_status').length,2);
  assert.equal(mock.calls.filter(c=>c.name==='fetch_file').length,1);
  assert.equal(mock.calls.filter(c=>c.name==='finalize_refresh').length,22);
  assert(!mock.calls.some(c=>['stage_source','continue_refresh'].includes(c.name)));
});

test('cross-check the exact 432041 ranked positions, preserve all six repeated instances and refuse borrowed or missing cells',()=>{
 const a=JSON.parse(JSON.stringify(fixture()).replaceAll('430010','432041').replaceAll('19.1c','19.2b'));
 for(const e of [a.evidence.patchAtStart,a.evidence.patchAtFinish]){e.metadata.patch='19.2';e.metadata.b_patch_version='b'}
 for(const kind of ['units','items']){a.sources[kind].compsAnalyzed=10000;a.evidence[kind].header.denominator=10000}
 const p=a.sources.paths.rows[0];
 p.positions=[['gragas19',2],['braum19',3],['braum19',4],['kaisa19',21],['draven19',22],['draven19',26],['kaisa19',27]];
 a.sources.comps.rows[0][5]=['kaisa','kaisa','draven','draven','braum','braum','gragas'].map((k,i)=>['da_'+k+'19',i%2||i===6?0:3,'']);
 p.positionInstances=p.positions.slice(1).map(([sourceUnitKey,hex])=>({sourceUnitKey,hex,sourceInstanceId:sourceUnitKey+'@'+hex}));
 const verify=value=>validateEnvelope(rehash(value),{now:NOW,supportedPatch:'19.2b'});
 assert.doesNotThrow(()=>verify(a));
 for(const change of [v=>v.positionInstances.pop(),v=>v.positionInstances[0].sourceInstanceId='braum19@4',v=>v.positions[0][1]=3,v=>v.positions.pop()]){
   const b=copy(a);change(b.sources.paths.rows[0]);assert.throws(()=>verify(b),{code:'COLLECTOR_PATH_INCOMPLETE'});
 }
 assert.throws(()=>verify(JSON.parse(JSON.stringify(a).replaceAll('432041','432040'))),{code:'COLLECTOR_PATH_INCOMPLETE'});
});

function splitSample(){
  const data=rankedInput('Gold');
  for(const [kind,n] of Object.entries({comps:10000,units:12000,items:11000})){
    const raw=data.sources[kind],header=data.evidence[kind].header;
    raw.compsAnalyzed=header.denominator=n;
    const proof=offset=>({at:new Date(Date.parse(raw.capturedAt)+offset).toISOString(),denominator:n,checked:['Gold'],filters:[...header.filters]});
    raw.pageSample={kind,additive:false,before:proof(-1000),after:proof(1000)};
  }
  return data;
}
test('independent rank pages keep all three verified populations and reject a changed page',()=>{
  const batch='extra-2026-12-15';
  const {record,candidate}=prepareRank(splitSample(),batch);
  assert.deepEqual(['comps','units','items'].map(k=>candidate.sources[k].compsAnalyzed),[10000,12000,11000]);
  assert.equal(record.summary.additive,false);
  for(const change of [
    x=>delete x.pageSample, x=>x.pageSample.after.checked=['Silver'],
    x=>x.pageSample.before.filters[1]='19.1',x=>x.pageSample.after.filters[2]='Last Day',
    x=>x.pageSample.after.denominator++,x=>x.pageSample.before.at=x.pageSample.after.at,
    x=>x.pageSample.kind='items',x=>x.pageSample.additive=true
  ]) {
    const input=splitSample();change(input.sources.units);
    assert.throws(()=>prepareRank(input,batch),{code:'BUNDLE_POPULATION_MISMATCH'});
    const copy=structuredClone(candidate);change(copy.sources.units);
    assert.throws(()=>validateEnvelope(rehash(copy),{now:NOW,supportedPatch:copy.patch,rank:'Gold'}),{code:'COLLECTOR_POPULATION_MISMATCH'});
  }
});

import {existingRank} from '../rank-save.mjs';
test('a queued matrix rechecks the live checkout and never recollects a preserved rank',async()=>{
 const input=splitSample(),batch='extra-2026-12-15',rank='Gold';
 const {record,candidate}=prepareRank(input,batch);
 const lookup=async name=>name===rankFile(rank)?candidate:record;
 const check=()=>existingRank(input.scope,batch,rank,lookup,NOW);
 assert.equal(await existingRank(input.scope,batch,rank,async()=>null,NOW),false);
 assert.equal(await check(),true);
 const copy0=candidate.sha256;
 candidate.sha256='0'.repeat(64);await assert.rejects(check,/Current rank differs/);
 candidate.sha256=copy0;
 record.summary.additive=true;await assert.rejects(check,/Rank archive mismatch/);
});
