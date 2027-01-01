'use strict';

// Reviewed native-connector bridge. This module has no imports, filesystem,
// browser, HTTP, or credential access. The caller supplies the native tools.
// Load only a reviewed, fixed Git revision of this code, never capture content.
const REPOSITORY = 'sunny20030925-cell/prismatic-tactics-data';
const OWNER = 'sunny20030925-cell';
const REF = 'main';
const CAPTURE_PATH = 'data/current.json';
const CAPTURE_URL = 'https://raw.githubusercontent.com/' + REPOSITORY + '/refs/heads/main/' + CAPTURE_PATH;
const PATCH_URL = 'https://api-hc.metatft.com/tft-stat-api/patch';
const KINDS = ['comps', 'paths', 'units', 'items', 'augments'];
const COUNT_KINDS = ['comps', 'units', 'items', 'augments'];
const ALL_KINDS = ['comps', 'paths', 'units', 'items', 'artifacts', 'augments'];
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_AGE = 2 * 60 * 60 * 1000;
const DAY = 86400000;
const TOOL_NAMES = {
  repository: 'mcp__codex_apps__github_get_repo',
  capture: 'mcp__codex_apps__github_fetch_file',
  requirements: 'mcp__codex_apps__s19_read_source_requirements',
  start: 'mcp__codex_apps__s19_start_refresh',
  stage: 'mcp__codex_apps__s19_stage_source',
  artifacts: 'mcp__codex_apps__s19_continue_refresh',
  finalize: 'mcp__codex_apps__s19_finalize_refresh',
  status: 'mcp__codex_apps__s19_read_refresh_status',
};

function ensure(condition, code, message) {
  if (!condition) throw Object.assign(new Error(message), {code});
}
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = value => JSON.parse(JSON.stringify(value));
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const taipeiDate = milliseconds => new Date(milliseconds + 28800000).toISOString().slice(0, 10);

function instant(value) {
  if (typeof value !== 'string') return NaN;
  const match = value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/);
  if (!match) return NaN;
  const milliseconds = Date.parse(value);
  const offset = match[3] === 'Z' ? 0 : (match[4] === '+' ? 1 : -1) * (Number(match[5]) * 60 + Number(match[6]));
  if (!Number.isFinite(milliseconds) || Number(match[5] || 0) > 23 || Number(match[6] || 0) > 59) return NaN;
  return new Date(milliseconds + offset * 60000).toISOString().slice(0, 19) === match[1] ? milliseconds : NaN;
}

function utf8Bytes(value) {
  const bytes = [];
  for (let i = 0; i < value.length; i++) {
    let point = value.charCodeAt(i);
    if (point >= 0xd800 && point <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { point = 0x10000 + ((point - 0xd800) << 10) + next - 0xdc00; i++; }
      else point = 0xfffd;
    } else if (point >= 0xdc00 && point <= 0xdfff) point = 0xfffd;
    if (point < 0x80) bytes.push(point);
    else if (point < 0x800) bytes.push(0xc0 | (point >>> 6), 0x80 | (point & 63));
    else if (point < 0x10000) bytes.push(0xe0 | (point >>> 12), 0x80 | ((point >>> 6) & 63), 0x80 | (point & 63));
    else bytes.push(0xf0 | (point >>> 18), 0x80 | ((point >>> 12) & 63), 0x80 | ((point >>> 6) & 63), 0x80 | (point & 63));
  }
  return bytes;
}

function byteLength(value) {
  let length = 0;
  for (const character of value) {
    const point = character.codePointAt(0);
    length += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return length;
}

// SHA-256 over UTF-8 code points, including replacement of lone surrogates.
// No assumption that crypto, Buffer, or TextEncoder exists in the caller.
function sha256(value) {
  const bytes = utf8Bytes(value), length = bytes.length;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const high = Math.floor(length / 0x20000000), low = (length * 8) >>> 0;
  for (const word of [high, low]) for (let shift = 24; shift >= 0; shift -= 8) bytes.push((word >>> shift) & 255);
  const state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const constants = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
  ];
  const rotate = (word, count) => (word >>> count) | (word << (32 - count));
  for (let offset = 0; offset < bytes.length; offset += 64) {
    const words = new Array(64);
    for (let i = 0; i < 16; i++) {
      const at = offset + i * 4;
      words[i] = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      words[i] = (words[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + words[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10))) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const first = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + constants[i] + words[i]) >>> 0;
      const second = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + first) >>> 0; d = c; c = b; b = a; a = (first + second) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((word, index) => { state[index] = (state[index] + word) >>> 0; });
  }
  return state.map(word => word.toString(16).padStart(8, '0')).join('');
}

function validateTimes(envelope, current) {
  const now = typeof current === 'number' ? current : current instanceof Date ? current.getTime() : instant(current);
  const start = instant(envelope.startedAt), finish = instant(envelope.finishedAt);
  ensure(Number.isFinite(now) && Number.isFinite(start) && Number.isFinite(finish) && finish >= start && finish <= now && now - start <= MAX_AGE,
    'COLLECTOR_STALE_CAPTURE', 'Capture must finish in the past and its real start must be within two hours.');
  const today = taipeiDate(now);
  ensure(envelope.capturedDate === today && taipeiDate(start) === today && taipeiDate(finish) === today,
    'COLLECTOR_WRONG_DATE', 'Capture and ingestion must share the actual Taipei date.');
  ensure(envelope.startedAt === new Date(start).toISOString() && envelope.finishedAt === new Date(finish).toISOString(),
    'COLLECTOR_TIME_INVALID', 'Collector start and finish must retain their canonical UTC timestamps.');
  return {start, finish, now, today};
}

const rankedTiers=['Iron','Bronze','Silver','Gold','Platinum','Emerald','Diamond','Master','Grandmaster','Challenger'];
function rankDetails(rank){
  ensure([...rankedTiers,'All Ranks','Emerald+'].includes(rank),'COLLECTOR_WRONG_SCOPE','Unsupported rank');
  return {key:rank==='All Ranks'?'all':rank==='Emerald+'?'emerald-plus':rank.toLowerCase(),
    members:rank==='All Ranks'?rankedTiers:rank==='Emerald+'?rankedTiers.slice(5):[rank]};
}
function validHolder(row,index,envelope){
  if(!Array.isArray(row.holders))return false;
  if(row.holders.length)return !row.holderStatus;
  const proof=envelope.evidence?.items?.identities?.[index];
  return row.holderStatus==='not-rendered'&&row.kind==='special'&&row.base===null&&row.pickRate===0&&
    ['da_zekesherald','da_chaliceofpower','da_randuinsomen'].includes(row.id)&&
    Number.isSafeInteger(row.games)&&row.games>0&&Math.round(row.games*1000/envelope.sources.items.compsAnalyzed)===0&&
    proof?.index===index&&proof.sourceId===row.id&&Array.isArray(proof.sourceLinks)&&!proof.sourceLinks.length;
}
// The source may use different populations for different pages. Bind each
// displayed denominator to two independent visible filter and rank readings.
function pageSampleValid(raw,kind,members,header,start,finish) {
  const sample=raw?.pageSample;
  const normalize=s=>typeof s==='string'?s.replace(/\s/g,''):'';
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const count=raw?.compsAnalyzed, at=Date.parse(raw?.capturedAt);
  if(!sample||sample.kind!==kind||sample.additive!==false||!Array.isArray(members)||!members.length||
      raw.window!=='Last 7 Days'||raw.queue!=='Ranked'||raw.source!=='https://www.metatft.com/'+kind||
      !Number.isSafeInteger(count)||count<=0||header?.denominator!==count||!Array.isArray(header.filters)||
      !equal(header.filters.slice(0,3),['Ranked',raw.patch,raw.window])||!normalize(header.filters[3])||
      header.filters.length!==4||!equal(raw.rankMembers,members))return false;
  const a=Date.parse(sample.before?.at), b=Date.parse(sample.after?.at);
  return Date.parse(start)<=a&&a<=at&&at<=b&&b>a&&b<=Date.parse(finish)&&
    [sample.before,sample.after].every(r=>r.denominator===count&&
      Array.isArray(r.checked)&&equal([...r.checked].sort(),[...members].sort())&&
      Array.isArray(r.filters)&&equal(r.filters.map(normalize),header.filters.map(normalize)));
}

function checkedRolling(envelope,rank) {
  const members=rankDetails(rank).members;
  ensure(envelope.scope.window==='Last 7 Days'&&same(envelope.scope.rankMembers,members)&&envelope.scope.rank===rank,
    'COLLECTOR_WRONG_SCOPE','Exact seven-day rank selection required.');
  for(const kind of ['comps','units','items']){
    const observed=envelope.evidence.ranks?.[kind],filters=envelope.evidence[kind]?.header?.filters;
    ensure(observed?.caption&&Array.isArray(observed.checked)&&same([...observed.checked].sort(),[...members].sort())&&
      Array.isArray(filters)&&filters.length===4&&same(filters.slice(0,3),['Ranked',envelope.patch,envelope.scope.window])&&
      filters[3].replace(/\s/g,'')===observed.caption.replace(/\s/g,'')&&
      envelope.evidence.dateSelection?.menus?.[kind]?.filter(v=>v===envelope.scope.window).length===1,
      'COLLECTOR_WRONG_SCOPE','Unverified rank menu '+kind);
  }
  for(const kind of ['comps','paths','units','items'])ensure(same(envelope.sources[kind].rankMembers,members),'COLLECTOR_WRONG_SCOPE','Wrong raw rank members');
  ensure(envelope.sources.items.rows.every((i,n)=>validHolder(i,n,envelope)),'COLLECTOR_MISSING_HOLDERS','Missing holder without reviewed same-row evidence');
}
function verifyCoverage(envelope, times) {
  const evidence = envelope.evidence, patch = envelope.patch, window = envelope.scope.window;
  ensure(object(evidence) && object(evidence.patchAtStart) && object(evidence.patchAtFinish) && object(evidence.finishCoverage),
    'COLLECTOR_COVERAGE_MISSING', 'Fresh before/after patch metadata and finish coverage are required.');
  const entries = [evidence.patchAtStart, evidence.patchAtFinish];
  for (const entry of entries) {
    const metadata = entry.metadata, fetched = instant(entry.fetchedAt), start = instant(entry.startedAt);
    ensure(entry.source === PATCH_URL && entry.patch === patch && object(metadata) && /^\d+\.\d+$/.test(metadata.patch)
      && typeof metadata.b_patch_version === 'string' && /^[a-z]?$/.test(metadata.b_patch_version)
      && metadata.patch + metadata.b_patch_version === patch && typeof metadata.start === 'string' && /Z$/.test(metadata.start)
      && Number.isFinite(start) && instant(metadata.start) === start && entry.startedAt === new Date(start).toISOString()
      && Number.isFinite(fetched) && fetched >= times.start && fetched <= times.finish && start <= fetched,
    'COLLECTOR_PATCH_EVIDENCE_INVALID', 'Patch metadata must be exact, consistent, and read within this collector run.');
  }
  ensure(entries[0].startedAt === entries[1].startedAt && instant(entries[0].fetchedAt) <= instant(entries[1].fetchedAt),
    'COLLECTOR_PATCH_CHANGED', 'Patch metadata changed or its observations are reversed.');
  const after = entries[1];
  const expected = {patch, window, patchSource: PATCH_URL, patchStartedAt: after.startedAt, patchFetchedAt: after.fetchedAt, verifiedAt: envelope.finishedAt};
  if (['Current Patch', 'Full Patch', 'Patch'].includes(window)) expected.method = 'visible-full-patch-filter';
  else {
    const match = window.match(/^Last ([1-9]\d*) Days?$/), days = Number(match && match[1]);
    ensure(match && Number.isSafeInteger(days) && days <= 366, 'COLLECTOR_WINDOW_INVALID', 'Unreviewed source window.');
    const rolling = times.finish - days * DAY, calendar = times.finish - (days - 1) * DAY;
    const lower = Math.max(rolling, calendar), patchStart = instant(after.startedAt);
    if(envelope.publicationMode==='rolling-seven-day'){
      const prior=evidence.dateSelection.priorStart;
      ensure(days===7&&envelope.fullPatchEligible===(patchStart>=lower&&(!prior||instant(prior)>=lower)),
        'COLLECTOR_COVERAGE_INVALID','Whole patch flag differs from window evidence');
    }else ensure(patchStart >= lower, 'COLLECTOR_COVERAGE_INSUFFICIENT', 'The actual window does not cover the entire exact small patch.');
    Object.assign(expected, {method: 'exact-patch-start-with-conservative-day-bound', days,
      rollingLowerBound: new Date(rolling).toISOString(), latestCalendarLowerBound: new Date(calendar).toISOString(),
      conservativeLowerBound: new Date(lower).toISOString(), marginMs: patchStart - lower});
  }
  for (const key of Object.keys(expected)) ensure(evidence.finishCoverage[key] === expected[key],
    'COLLECTOR_COVERAGE_INVALID', 'Recomputed finish coverage differs: ' + key);
}

function idsMatch(expected, observed) {
  return Array.isArray(observed) && observed.length === expected.length && observed.every(id => typeof id === 'string' && /^\d+$/.test(id))
    && new Set(observed).size === observed.length && same([...expected].sort(), [...observed].sort());
}

function verifyCensus(envelope, times) {
  const evidence = envelope.evidence.comps, ids = envelope.sources.comps.rows.map(row => row[0]);
  const count = envelope.independentCounts.comps, method = 'rendered-row-id-census';
  ensure(evidence.countMethod === method && evidence.header.countMethod === method && idsMatch(ids, evidence.sourceIds)
    && evidence.header.independentCount === count && evidence.expanded === count && evidence.earlyBoards === 4 * count,
  'COLLECTOR_CENSUS_INVALID', 'Independent rendered row-ID census and expanded-detail cross-check are required.');
  const filters = evidence.header.filters;
  ensure(Array.isArray(filters) && filters.length === 4 && [envelope.scope.queue, envelope.patch, envelope.scope.window].every(value => filters.includes(value))
    && filters.some(value => typeof value === 'string' && value.replace(/\s/g, '') === (envelope.evidence.ranks?.comps?.caption||'Emerald+').replace(/\s/g,'')),
  'COLLECTOR_WRONG_SCOPE', 'Visible comp filters differ from the captured scope.');
  let previous = times.start;
  for (const census of [evidence.censusAtStart, evidence.censusAtFinish]) {
    const page = census && census.pageEnd, captured = instant(census && census.capturedAt);
    ensure(object(census) && census.countMethod === method && census.independentCount === count && idsMatch(ids, census.sourceIds)
      && Number.isInteger(census.passes) && census.passes >= 2 && census.passes <= 8
      && Number.isInteger(census.stablePasses) && census.stablePasses >= 2 && census.stablePasses <= census.passes && census.loadedTitles === count
      && object(page) && [page.scrollY, page.viewport, page.height].every(Number.isFinite)
      && page.scrollY >= 0 && page.viewport > 0 && page.height > 0 && page.scrollY + page.viewport >= page.height - 2
      && typeof census.capturedAt === 'string' && census.capturedAt.endsWith('+08:00') && Number.isFinite(captured)
      && captured >= previous && captured <= times.finish,
    'COLLECTOR_CENSUS_INVALID', 'Both independent censuses must stabilize at the page end with the same loaded source IDs.');
    previous = captured;
  }
  ensure(idsMatch(ids, envelope.sources.paths.rows.map(row => row.id)), 'COLLECTOR_PATH_MISMATCH', 'Every censused comp needs its matching path.');
  for (const path of envelope.sources.paths.rows) {
    const comp = envelope.sources.comps.rows.find(row => row[0] === path.id);
    const earlyLevels=[4,5,6,7];
    const observedSizes=Array.isArray(path.early)?path.early.map(row=>Array.isArray(row&&row[0])?row[0].length:null):[];
    const exactEarly=same(observedSizes,earlyLevels);
    const observedUnfilled=['19.2','19.2b'].includes(envelope.patch)&&same(path.earlySourceLevels,earlyLevels)&&observedSizes.length===4
      &&observedSizes.every((n,i)=>Number.isInteger(n)&&n>0&&n<=earlyLevels[i]);
    ensure((exactEarly||observedUnfilled)
      && path.early.every(row=>row.length===2&&row[0].every(id=>typeof id==='string'&&id)&&new Set(row[0]).size===row[0].length&&typeof row[1]==='string')
      && Array.isArray(path.levelling)&&path.levelling.length>=5&&Array.isArray(comp[5])&&Array.isArray(path.positions),
      'COLLECTOR_PATH_INCOMPLETE','Every comp needs all four labelled early boards, levelling, and source positions.');
    const roster=comp[5].map(row=>String(row[0]).toLowerCase().replace(/^da_/, ''));
    const copies=comp[5].filter(row=>String(row[0]).toLowerCase()==='da_baronnashor19');
    const distinct=new Set(roster).size;
    const instances=path.positions.filter(row=>row?.[0]==='baronnashor19').map(([sourceUnitKey,hex])=>({sourceUnitKey,hex,sourceInstanceId:sourceUnitKey+'@'+hex}));
    const exactInstances=['19.2','19.2b'].includes(envelope.patch)&&copies.length===2&&distinct===roster.length-1&&copies[0][1]===copies[1][1]&&copies[0][2]===copies[1][2]
      &&instances.length===2&&same(path.positionInstances,instances);
    const pairs=path.positions.filter(row=>row&&['kaisa19','draven19','braum19'].includes(row[0]))
      .map(([sourceUnitKey,hex])=>({sourceUnitKey,hex,sourceInstanceId:sourceUnitKey+'@'+hex}));
    const exactTrickshot=isReviewedTrickshot(comp[5],envelope.patch,comp[0])&&pairs.length===6&&same(path.positionInstances,pairs);
    const distinctIdentities=distinct===roster.length&&path.positionInstances==null;
    if(path.positionSource!=null)ensure(['19.2','19.2b'].includes(envelope.patch)&&path.positionSource.url==='https://www.metatft.com/team-builder'
      &&path.positionSource.selectedLevel===roster.length+copies.length&&same(path.positionSource.sourceRoster,comp[5].map(x=>x[0].toLowerCase()).sort()),
      'COLLECTOR_PATH_INCOMPLETE','The exact source planner is not bound to the same full roster.');
    ensure(path.positions.every(row=>Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&Number.isInteger(row[1])&&row[1]>=0&&row[1]<=27)
      &&same([...roster].sort(),path.positions.map(row=>row[0].toLowerCase()).sort())
      &&(distinctIdentities||exactInstances||exactTrickshot)&&new Set(path.positions.map(row=>row[1])).size===roster.length,
    'COLLECTOR_PATH_INCOMPLETE', 'Position roster or board cells differ from the source comp.');
  }
}

/** Pure validation. `now` is a real instant supplied by the caller/test clock. */
// Verified on the provider's rendered 19.2b ranked card and its seven
// distinct positioning hexes. Never infer a hex or merge items between copies.
function isReviewedTrickshot(team,patch,id) {
  return patch==='19.2b' && id==='432041' && team.length===7 &&
    team.map(u=>String(u[0]).toLowerCase()).sort().join('|')===
    'da_braum19|da_braum19|da_draven19|da_draven19|da_gragas19|da_kaisa19|da_kaisa19';
}
function validateEnvelope(envelope, options = {}) {
  ensure(object(envelope) && envelope.schemaVersion === 1 && envelope.collectorVersion === 2
    && envelope.publicationStatus === 'collected-awaiting-site-cross-validation', 'COLLECTOR_SCHEMA_INVALID', 'Unreviewed capture schema or publication status.');
  const times = validateTimes(envelope, options.now === undefined ? Date.now() : options.now);
  ensure(typeof options.supportedPatch === 'string' && /^19\.\d+[a-z]?$/.test(options.supportedPatch) && envelope.patch === options.supportedPatch
    && object(envelope.scope) && envelope.scope.queue === 'Ranked' && envelope.scope.rank === (options.rank||'Emerald+') && typeof envelope.scope.window === 'string',
  'COLLECTOR_WRONG_SCOPE', 'Capture must match the Site’s reviewed patch, queue, and rank.');
  ensure(object(envelope.sources) && Object.keys(envelope.sources).length === KINDS.length && KINDS.every(kind => object(envelope.sources[kind]))
    && object(envelope.independentCounts) && Object.keys(envelope.independentCounts).length === COUNT_KINDS.length,
  'COLLECTOR_INCOMPLETE', 'Exactly five complete source tables and four independent counts are required.');
  const sourceText = JSON.stringify(envelope.sources);
  ensure(byteLength(sourceText) <= MAX_BYTES && byteLength(JSON.stringify(envelope)) <= MAX_BYTES, 'COLLECTOR_TOO_LARGE', 'Capture exceeds 2 MiB.');
  ensure(typeof envelope.sha256 === 'string' && /^[a-f0-9]{64}$/.test(envelope.sha256), 'COLLECTOR_HASH_INVALID', 'Missing capture SHA-256.');
  ensure(sha256(sourceText) === envelope.sha256, 'COLLECTOR_HASH_MISMATCH', 'Capture SHA-256 differs from its exact original sources.');
  if(envelope.publicationMode==='rolling-seven-day')checkedRolling(envelope,options.rank||'Emerald+');
  else ensure(envelope.publicationMode===undefined&&envelope.scope.rank==='Emerald+','COLLECTOR_WRONG_SCOPE','Unknown mode');
  verifyCoverage(envelope, times);
  for (const kind of KINDS) {
    const raw = envelope.sources[kind], evidence = envelope.evidence[kind];
    ensure(raw.source === 'https://www.metatft.com/' + (kind === 'paths' ? 'comps' : kind) && raw.patch === envelope.patch
      && raw.retrievedDate === times.today && Array.isArray(raw.rows) && raw.rows.length > 0 && raw.rows.length <= 5000,
    'COLLECTOR_SOURCE_INVALID', 'Wrong source, patch, date, or missing rows: ' + kind);
    const ids = raw.rows.map(row => row && (row.id === undefined ? row[0] : row.id));
    ensure(ids.every(id => typeof id === 'string' && id.trim()) && new Set(ids.map(id => id.toLowerCase())).size === ids.length,
      'COLLECTOR_SOURCE_INVALID', 'Missing or duplicate source ID: ' + kind);
    if (kind === 'augments') ensure(raw.scope === 'Set 19 · MetaTFT Esports Team' && raw.idNamespace === 'metatft' && Array.isArray(raw.extra) && Array.isArray(raw.identityChecks),
      'COLLECTOR_WRONG_SCOPE', 'Augments must retain editorial scope, original MetaTFT IDs, extra entries, and fresh identity checks.');
    else ensure(raw.queue === envelope.scope.queue && raw.rank === envelope.scope.rank && raw.window === envelope.scope.window && raw.timezone === 'Asia/Taipei',
      'COLLECTOR_WRONG_SCOPE', 'Mixed statistical filters: ' + kind);
    if (kind === 'paths') continue;
    ensure(object(evidence), 'COLLECTOR_EVIDENCE_MISSING', 'Missing independent evidence: ' + kind);
    const count = envelope.independentCounts[kind], actual = raw.rows.length + (kind === 'augments' ? raw.extra.length : 0);
    ensure(Number.isSafeInteger(count) && count > 0 && count <= 5000 && actual === count, 'COLLECTOR_COUNT_MISMATCH', 'Independent count differs: ' + kind);
    const captured = kind === 'augments' ? evidence.capturedAt : raw.capturedAt, capturedTime = instant(captured);
    ensure(typeof captured === 'string' && captured.endsWith('+08:00') && Number.isFinite(capturedTime) && capturedTime >= times.start && capturedTime <= times.finish,
      'COLLECTOR_SOURCE_TIME_INVALID', 'Source timestamp is outside the real capture run: ' + kind);
    if (kind !== 'augments') ensure(Number.isSafeInteger(raw.compsAnalyzed) && raw.compsAnalyzed > 0 && object(evidence.header) && evidence.header.denominator === raw.compsAnalyzed,
      'COLLECTOR_DENOMINATOR_INVALID', 'Missing or mismatched page denominator: ' + kind);
    if (kind === 'units' || kind === 'items') ensure(evidence.independentObservedCount === count && evidence.header.count === count,
      'COLLECTOR_COUNT_MISMATCH', 'Independent table count differs: ' + kind);
    if (kind === 'augments') ensure(evidence.independentCounts && evidence.independentCounts.tierList && evidence.independentCounts.table
      && evidence.independentCounts.tierList.count === count && evidence.independentCounts.table.count === count && evidence.independentCounts.finalTable === count,
    'COLLECTOR_COUNT_MISMATCH', 'Augment Tier List, Table, and final table counts must agree.');
  }
  const independent=['comps','units','items'].some(k=>envelope.sources[k].pageSample!==undefined);
  if(independent){
    ensure(envelope.publicationMode==='rolling-seven-day'&&['comps','units','items'].every(kind=>
      pageSampleValid(envelope.sources[kind],kind,rankDetails(envelope.scope.rank).members,envelope.evidence[kind]?.header,envelope.startedAt,envelope.finishedAt)),
      'COLLECTOR_POPULATION_MISMATCH','Independent page denominator or filter readback changed.');
  }else if(['19.2','19.2b'].includes(envelope.patch)){
    const ranked=['comps','units','items'].map(k=>envelope.sources[k].compsAnalyzed);
    ensure(ranked.every(v=>Number.isSafeInteger(v)&&v>0)&&Math.max(...ranked)/Math.min(...ranked)<=1.05,
      'COLLECTOR_POPULATION_MISMATCH','Ranked table population is not consistent across the same capture.');
  }
  verifyCensus(envelope, times);
  const artifacts = envelope.sources.items.rows.filter(row => row.kind === 'artifact').length;
  ensure(artifacts > 0, 'COLLECTOR_ARTIFACTS_MISSING', 'The complete item table must contain its artifact rows.');
  return {sha256: envelope.sha256, capturedDate: envelope.capturedDate, patch: envelope.patch,
    counts: COUNT_KINDS.map(kind => envelope.independentCounts[kind]), artifacts, startedAt: envelope.startedAt, finishedAt: envelope.finishedAt};
}

function unwrap(result, tool) {
  let value = result;
  for (let depth = 0; depth < 12; depth++) {
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch { ensure(false, 'NATIVE_TOOL_RESULT_INVALID', tool + ' returned non-JSON text.'); }
      continue;
    }
    ensure(object(value), 'NATIVE_TOOL_RESULT_INVALID', tool + ' returned no structured object.');
    // A validation failure is also a persisted run state. Only the Site's
    // explicit rebuild transition can proceed, after checking the run below.
    const regression = (tool === TOOL_NAMES.finalize || tool === TOOL_NAMES.start) &&
      ['rebuilding','blocked'].includes(value.status) && value.error?.code === 'REGRESSION_FAILED';
    if (value.isError === true || (value.error && !regression) || value.error_code) {
      const detail = object(value.error) ? value.error : value;
      throw Object.assign(new Error(tool + ' failed: ' + String(detail.message || detail.error || detail.code || 'native tool error').slice(0, 500)),
        {code: 'NATIVE_TOOL_ERROR', tool, sourceCode: detail.code || value.error_code || null});
    }
    if (value.structuredContent !== undefined && value.structuredContent !== null) { value = value.structuredContent; continue; }
    if (object(value.result)) { value = value.result; continue; }
    if (Array.isArray(value.content)) {
      const texts = value.content.filter(part => part && part.type === 'text' && typeof part.text === 'string');
      ensure(texts.length === 1, 'NATIVE_TOOL_RESULT_INVALID', tool + ' returned ambiguous text blocks.');
      value = texts[0].text; continue;
    }
    return value;
  }
  ensure(false, 'NATIVE_TOOL_RESULT_INVALID', tool + ' response nesting exceeded the supported envelope.');
}

function expectedSources(envelope) {
  const result = {};
  for (const kind of ALL_KINDS) {
    const raw = envelope.sources[kind === 'artifacts' ? 'items' : kind];
    result[kind] = {count: kind === 'paths' ? raw.rows.length : kind === 'artifacts' ? raw.rows.filter(row => row.kind === 'artifact').length : envelope.independentCounts[kind],
      capturedAt: raw.capturedAt || raw.retrievedDate};
  }
  return result;
}

function assertRun(run, runId, expected, complete) {
  ensure(object(run) && run.run_id === runId && object(run.sources), 'NATIVE_RUN_MISMATCH', 'Native result is not the expected capture run.');
  ensure(run.status !== 'blocked', 'NATIVE_GATE_BLOCKED', 'Release blocked. Repair the failed check before continuing. ' + String(run.issue || '').slice(0,320));
  ensure(!run.error || (run.status === 'rebuilding' && run.error.code === 'REGRESSION_FAILED'),
    'NATIVE_RUN_MISMATCH', 'Unexpected error on this capture run.');
  for (const kind of complete) {
    const source = run.sources[kind];
    ensure(source && source.status === 'complete' && source.observed_count === expected[kind].count && source.captured_at === expected[kind].capturedAt,
      'NATIVE_SOURCE_MISMATCH', 'Native run did not preserve this capture’s count and timestamp: ' + kind);
  }
}

function checkVerification(run, previous) {
  const v = run.verification;
  const rebuilding = run.status === 'rebuilding', testing = run.status === 'testing';
  ensure(object(v) && /^[a-f0-9]{64}$/.test(v.release) && Number.isFinite(instant(v.checkedAt))
    && [v.total,v.passed,v.completed_batches,v.batches,v.repairs].every(n => Number.isSafeInteger(n) && n >= 0)
    && v.skipped === 0 && v.repairs <= 1 && v.failed === (rebuilding ? 1 : 0),
  'NATIVE_GATE_INVALID', 'Missing or invalid full-suite receipt.');
  if (rebuilding || testing) ensure(run.next === 'finalize_refresh' && v.state === run.status,
    'NATIVE_GATE_INVALID', 'No valid instruction to continue the same release.');
  if (rebuilding) {
    ensure(v.repairs === 1 && !previous?.repairs && v.completed_batches === 0 && v.passed === 0,
      'NATIVE_GATE_INVALID', 'A rebuild must discard the failed pass and restart at zero.');
  } else {
    ensure(v.total >= 182 && v.batches > 0 && v.completed_batches > 0 && v.passed > 0 &&
      (testing ? v.passed < v.total && v.completed_batches < v.batches :
        v.state === 'passed' && v.passed === v.total && v.completed_batches === v.batches),
    'NATIVE_GATE_INVALID', 'Incomplete batch or full-suite receipt.');
  }
  if (previous) {
    ensure(previous.release === v.release &&
      (!previous.total || (previous.total === v.total && previous.batches === v.batches)) &&
      (rebuilding || (v.repairs === previous.repairs && v.completed_batches === previous.completed_batches + 1 && v.passed > previous.passed)),
    'NATIVE_GATE_STALLED', 'Unexpected change in release, totals, or batch progress.');
  }
  return v;
}

function assertReadback(status, finished, expected, envelope, checked, invocationStarted, already, currentTime) {
  const run = status.run;
  assertRun(run, finished.run_id, expected, ALL_KINDS);
  const completed = instant(run.completed_at);
  ensure(['published', 'unchanged'].includes(run.status) && status.status === run.status && finished.status === run.status
    && Array.isArray(run.missing) && run.missing.length === 0 && !status.fallback
    && typeof run.snapshot_id === 'string' && /^(?:s_[a-f0-9]{40}|bundled-[a-f0-9]{16})$/.test(run.snapshot_id) && run.snapshot_id === finished.snapshot_id
    && Number.isFinite(completed) && completed >= instant(envelope.finishedAt) && completed <= currentTime
    && (already || completed >= invocationStarted),
  'NATIVE_READBACK_UNVERIFIED', 'Run readiness, an old completion, or a superseded result is not this capture’s completed update.');
  const proof = checkVerification(run);
  const gate = status.release_gate;
  ensure(object(gate) && proof.release === gate.release && proof.total >= gate.minimum &&
    instant(proof.checkedAt) >= instant(envelope.finishedAt) && instant(proof.checkedAt) <= completed &&
    Object.keys(proof).every(key => proof[key] === finished.verification?.[key]) &&
    (run.status !== 'published' || (gate.active_snapshot?.release === proof.release &&
      gate.active_snapshot.state === 'passed' && gate.active_snapshot.total === proof.total &&
      gate.active_snapshot.passed === proof.total && gate.active_snapshot.failed === 0 && gate.active_snapshot.skipped === 0 &&
      gate.active_snapshot.batches === proof.batches && gate.active_snapshot.completed_batches === proof.batches)),
  'NATIVE_GATE_UNVERIFIED', 'Readback did not confirm this capture’s complete release verification.');
  const data = status.data;
  ensure(object(data) && data.snapshotId === run.snapshot_id && data.patch === envelope.patch && same(data.counts, checked.counts)
    && data.scope === [envelope.scope.queue, envelope.scope.rank, envelope.scope.window].join(' / ') && data.artifacts === checked.artifacts
    && object(data.denominators) && ['comps', 'units', 'items'].every(kind => data.denominators[kind] === envelope.sources[kind].compsAnalyzed),
  'NATIVE_READBACK_UNVERIFIED', 'The currently served snapshot does not match this completed capture.');
  if (run.status === 'published') ensure(data.runId === run.run_id && data.observedAt === envelope.capturedDate && data.capturedAt === envelope.sources.comps.capturedAt,
    'NATIVE_READBACK_UNVERIFIED', 'Published snapshot provenance differs from this run.');
  ensure(Number.isFinite(instant(status.last_successful_fetch_at)) && instant(status.last_successful_fetch_at) >= completed,
    'NATIVE_READBACK_UNVERIFIED', 'The successful-capture record is older than this completed run.');
  // An unchanged result intentionally retains the old snapshot’s displayed
  // observation timestamp. The run’s six exact source timestamps prove the
  // fresh capture; never relabel the old snapshot as newly published.
}

/**
 * Run only with the user's authorized native tools. No alternate URL.
 * Recover interrupted finalization only after confirming the same staged run.
 * `now`, if supplied for testing, is a function returning an ISO instant, Date,
 * or millisecond number. `onProgress` receives summaries, never capture bodies.
 */
async function runNativeIngest({tools, onProgress, now, rank='Emerald+'} = {}) {
  const {key,members}=rankDetails(rank);
  const path=rank==='Emerald+'?CAPTURE_PATH:'data/ranks/'+key+'/current.json';
  const rankArgs=rank==='Emerald+'?{}:{rank};
  ensure(tools && Object.values(TOOL_NAMES).every(name => typeof tools[name] === 'function'), 'NATIVE_TOOLS_MISSING', 'Required authorized GitHub and Site native tools are unavailable.');
  ensure(now === undefined || typeof now === 'function', 'NATIVE_CLOCK_INVALID', 'now must be a clock function.');
  ensure(onProgress === undefined || typeof onProgress === 'function', 'NATIVE_PROGRESS_INVALID', 'onProgress must be a function.');
  const clock = () => {
    const value = now ? now() : Date.now();
    const milliseconds = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : instant(value);
    ensure(Number.isFinite(milliseconds), 'NATIVE_CLOCK_INVALID', 'The actual ingestion clock is invalid.');
    return milliseconds;
  };
  const progress = async event => { if (onProgress) await onProgress(event); };
  const call = async (key, args) => unwrap(await tools[TOOL_NAMES[key]](args), TOOL_NAMES[key]);
  const invocationStarted = clock();
  let phase = 'repository', runId = null, captureHash = null;
  try {
    const repository = await call('repository', {repository_full_name: REPOSITORY});
    ensure(repository.visibility === 'public' && repository.private !== true && repository.repository_full_name === REPOSITORY
      && repository.owner && repository.owner.login === OWNER && repository.name === 'prismatic-tactics-data' && repository.default_branch === REF,
    'NATIVE_REPOSITORY_NOT_PUBLIC', 'Only the fixed public owner/repository and main branch are accepted.');
    phase = 'capture';
    const file = await call('capture', {repository_full_name: REPOSITORY, path, ref: REF, encoding: 'utf-8'});
    const fetchedAt = new Date(clock()).toISOString();
    ensure(typeof file.content === 'string' && file.encoding === 'utf-8' && !file.git_lfs_pointer && !file.truncated
      && typeof file.sha === 'string' && /^[a-f0-9]{40}$/.test(file.sha), 'NATIVE_CAPTURE_INVALID', 'A complete UTF-8 JSON file and its actual GitHub blob SHA are required.');
    ensure(byteLength(file.content) <= MAX_BYTES, 'COLLECTOR_TOO_LARGE', 'GitHub capture exceeds 2 MiB.');
    let envelope;
    try { envelope = JSON.parse(file.content); } catch { ensure(false, 'COLLECTOR_JSON_INVALID', 'GitHub capture is not complete JSON.'); }
    phase = 'requirements';
    const requirements = await call('requirements', rankArgs);
    ensure(typeof requirements.release_gate === 'string' && requirements.release_gate.includes('finalize_refresh'),
      'NATIVE_GATE_MISSING', 'Site does not advertise the required release gate.');
    ensure(requirements.source_mode === undefined || requirements.source_mode === 'connected-cloud-browser',
      'NATIVE_SOURCE_MODE_CONFLICT', 'This single-read native bridge needs the owner-provided capture mode; it cannot restamp a fetch made before an automatic-mode run.');
    const checked = validateEnvelope(envelope, {now: clock(), supportedPatch: requirements.supported_patch, rank});
    ensure(requirements.capture_date === envelope.capturedDate && requirements.timezone === 'Asia/Taipei'
      && requirements.queue === 'Ranked' && requirements.rank === rank && (envelope.publicationMode!=='rolling-seven-day'||same(requirements.rank_members,members)) && instant(envelope.finishedAt) <= instant(fetchedAt),
    'COLLECTOR_WRONG_SCOPE', 'Site requirements or the actual fetch timestamp differ from this capture.');
    captureHash = checked.sha256;
    const requestId = 'native_' + envelope.capturedDate.replace(/-/g, '') + '_' + captureHash;
    const expectedRunId = 'r_' + sha256(rank==='Emerald+'?requestId:key+'|'+requestId).slice(0, 40), expected = expectedSources(envelope);
    const metadata = clone(envelope); delete metadata.sources;
    const collectorEvidence = {...metadata, url: CAPTURE_URL.replace(CAPTURE_PATH,path), currentBlobSHA: file.sha, fetchedAt,
      collectorStartedAt: envelope.startedAt, collectorFinishedAt: envelope.finishedAt};
    const prepared = {};
    for (const kind of KINDS) {
      prepared[kind] = {...clone(envelope.sources[kind]), collectorEvidence: clone(collectorEvidence)};
      const serialized = JSON.stringify(prepared[kind]);
      ensure(byteLength(serialized) <= MAX_BYTES, 'COLLECTOR_TOO_LARGE', 'Source plus complete provenance exceeds the Site limit: ' + kind);
      ensure(!/<\s*(?:script|iframe|object|svg|img|style|link|meta)\b|javascript:|onerror\s*=/i.test(serialized), 'NATIVE_UNSAFE_SOURCE', 'Source contains content the Site cannot accept: ' + kind);
    }
    await progress({phase: 'verified', sha256: captureHash, currentBlobSHA: file.sha, capturedDate: checked.capturedDate, counts: checked.counts});
    validateTimes(envelope, clock());
    phase = 'start';
    let run = await call('start', {request_id: requestId,...rankArgs});
    runId = expectedRunId;
    assertRun(run, runId, expected, []);
    ensure(run.source_mode === undefined || run.source_mode === 'connected-cloud-browser',
      'NATIVE_SOURCE_MODE_CONFLICT', 'The Site switched to automatic-source mode; stop without altering capture times or retrying the fetch.');
    const already = ['published', 'unchanged'].includes(run.status);
    const held=r=>r.status==='collecting'&&r.next==='finalize_refresh'&&Array.isArray(r.missing)&&r.missing.length===0;
    const resumeHeld=async r=>{
      assertRun(r,runId,expected,ALL_KINDS);
      const updated=instant(r.updated_at);
      ensure(held(r)&&Number.isFinite(updated)&&updated<=clock(),'NATIVE_RUN_NOT_READY','Invalid operation timestamp.');
      const wait=updated+305000-clock(); // Five-minute Site lease plus clock margin
      if(wait<=0)return r;
      ensure(typeof setTimeout==='function','NATIVE_LEASE_ACTIVE','Keep the same run and resume after lease expiry.');
      await progress({phase:'waiting_for_lease',run_id:runId,until:new Date(updated+305000).toISOString()});
      await new Promise(resolve=>setTimeout(resolve,wait));
      validateTimes(envelope,clock());
      const next=(await call('status',{run_id:runId,...rankArgs})).run;
      assertRun(next,runId,expected,ALL_KINDS);
      ensure(!held(next)||next.updated_at===r.updated_at,'NATIVE_LEASE_ACTIVE','Another operation took over.');
      return next;
    };
    if(held(run))run=await resumeHeld(run);
    if (!already && run.status === 'collecting' && !held(run)) {
      const staged = [];
      for (const kind of KINDS) {
        validateTimes(envelope, clock());
        phase = 'stage_' + kind;
        run = await call('stage', {run_id: runId, kind, raw: prepared[kind], observed_count: expected[kind].count});
        staged.push(kind);
        assertRun(run, runId, expected, staged);
        ensure(['collecting', 'ready'].includes(run.status), 'NATIVE_RUN_MISMATCH', 'Staging unexpectedly returned an older terminal run.');
        await progress({phase: 'staged', kind, run_id: runId, status: run.status});
      }
      validateTimes(envelope, clock());
      phase = 'artifacts';
      run = await call('artifacts', {run_id: runId, kind: 'artifacts'});
      assertRun(run, runId, expected, ALL_KINDS);
      ensure(run.status === 'ready' && Array.isArray(run.missing) && run.missing.length === 0, 'NATIVE_RUN_NOT_READY', 'All six sources must be complete before finalization.');
      await progress({phase: 'ready', run_id: runId});
    }
    if (!already && !['published','unchanged'].includes(run.status)) {
      // Resume the same staged sources. Restaging would erase the checkpoint.
      assertRun(run, runId, expected, ALL_KINDS);
      ensure((held(run)||['ready','testing','rebuilding'].includes(run.status)) && Array.isArray(run.missing) && !run.missing.length,
        'NATIVE_RUN_NOT_READY', 'No complete capture to finalize.');
      const priorProof=r=>{
        if(!held(r))return r.status==='ready'?null:checkVerification(r);
        if(!r.verification)return null;
        ensure(r.verification.state==='testing','NATIVE_GATE_INVALID','Invalid suspended verification state.');
        return checkVerification({verification:r.verification,status:r.verification.state,next:r.next});
      };
      let previous=priorProof(run),recoveries=0;
      phase = 'finalize';
      do {
        validateTimes(envelope, clock());
        try{run = await call('finalize',{run_id:runId});}
        catch(e){
          // A transport interruption can leave either a persisted next batch
          // or an unfinished lease. Never retry a rejected source or failed test.
          if(e.code!=='NATIVE_TOOL_ERROR'||e.sourceCode||recoveries>=2)throw e;
          recoveries++;
          let live=(await call('status',{run_id:runId,...rankArgs})).run;
          assertRun(live,runId,expected,ALL_KINDS);
          if(held(live))live=await resumeHeld(live);
          if(held(live)){
            ensure(same(priorProof(live),previous),'NATIVE_GATE_STALLED','The suspended checkpoint changed.');
            validateTimes(envelope,clock());
            run=await call('finalize',{run_id:runId});
          }else run=live;
        }
        assertRun(run, runId, expected, ALL_KINDS);
        ensure(['testing','rebuilding','published','unchanged'].includes(run.status) && Array.isArray(run.missing) && !run.missing.length,
          'NATIVE_FINALIZE_INCOMPLETE', 'Unexpected state during finalization.');
        previous = checkVerification(run, previous);
        await progress({phase:'verification', run_id:runId, status:run.status, verification:clone(previous)});
      } while (run.status === 'testing' || run.status === 'rebuilding');
    }
    phase = 'readback';
    const status = await call('status', {run_id: runId,...rankArgs});
    assertReadback(status, run, expected, envelope, checked, invocationStarted, already, clock());
    const result = {status: already ? 'already_current' : run.status, result: run.status, new_capture: !already,
      run_id: runId, snapshot_id: run.snapshot_id, request_id: requestId, sha256: captureHash,
      currentBlobSHA: file.sha, fetchedAt, capturedDate: envelope.capturedDate, collectorStartedAt: envelope.startedAt,
      collectorFinishedAt: envelope.finishedAt, counts: checked.counts, artifacts: checked.artifacts, readback: status};
    await progress({phase: 'verified_complete', status: result.status, new_capture: result.new_capture, run_id: runId, snapshot_id: run.snapshot_id});
    return result;
  } catch (error) {
    if (error && typeof error === 'object') { error.phase = phase; if (runId) error.run_id = runId; if (captureHash) error.capture_sha256 = captureHash; }
    throw error;
  }
}

module.exports = {validateEnvelope, runNativeIngest, validHolder, pageSampleValid};
