import bridge from './native-ingest.cjs';
import {sameMembers} from './ranks.mjs';
import {createHash} from 'node:crypto';
import {mkdir, writeFile, rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {relatedRankedPopulation} from './filters.mjs';
import {verifyPatchCoverage, assertSamePatchEvidence, PATCH_SOURCE_URL, chooseSharedWindow, sharedWindow, measureWindow} from './coverage.mjs';

const KINDS = ['comps', 'paths', 'units', 'items', 'augments'];
const TAIPEI = 'Asia/Taipei';
const dateInTaipei = value => new Intl.DateTimeFormat('sv-SE', {timeZone: TAIPEI}).format(new Date(value));
function ensure(value, code, message) {
  if (!value) throw Object.assign(new Error(message), {code});
}

/** Check the independently collected sources before replacing any local output. */
export function buildEnvelope(input) { return checkedEnvelope(input, false); }
export function buildArchiveEnvelope(input) { return checkedEnvelope(input, true); }

function checkedEnvelope({sources, counts, evidence, scope, startedAt, finishedAt}, archive) {
  const start = Date.parse(startedAt), finish = Date.parse(finishedAt);
  ensure(Number.isFinite(start) && Number.isFinite(finish) && finish >= start, 'BUNDLE_TIME_INVALID', 'Missing or reversed actual run timestamps.');
  const date = dateInTaipei(start);
  ensure(date === dateInTaipei(finish) && date === scope.retrievedDate, 'BUNDLE_CROSSED_DATE', 'Capture crossed the Taipei date boundary.');
  ensure(scope.queue === 'Ranked' && (scope.rankMembers?sameMembers(scope.rank,scope.rankMembers):scope.rank === 'Emerald+') && scope.timezone === TAIPEI, 'BUNDLE_SCOPE_INVALID', 'Unexpected reviewed scope.');
  ensure(evidence?.patchAtStart && evidence?.patchAtFinish, 'BUNDLE_PATCH_EVIDENCE_MISSING', 'This run must read the exact current patch at its start and finish.');
  assertSamePatchEvidence(evidence.patchAtStart, evidence.patchAtFinish);
  for (const patch of [evidence.patchAtStart, evidence.patchAtFinish]) {
    const captured = Date.parse(patch.fetchedAt);
    ensure(patch.source === PATCH_SOURCE_URL && patch.patch === scope.patch && Number.isFinite(captured) && captured >= start && captured <= finish,
      'BUNDLE_STALE_PATCH_EVIDENCE', 'Patch evidence was not freshly fetched within this run.');
  }
  const check = archive ? measureWindow : verifyPatchCoverage;
  const finishCoverage = check(scope, scope.window, {patchEvidence:evidence.patchAtFinish, at:new Date(finish)});
  if(archive) ensure(evidence.dateSelection?.menus,'BUNDLE_EVIDENCE_MISSING','Archive needs the rendered menus.');
  if(evidence.dateSelection){
    const {menus,priorStart,selected}=evidence.dateSelection;
    const choice=archive ? (scope.rankMembers && ['comps','units','items'].every(k=>menus[k]?.filter(v=>v==='Last 7 Days').length===1)?'Last 7 Days':sharedWindow(menus)) : chooseSharedWindow({...scope,patchEvidence:evidence.patchAtFinish},menus,new Date(finish),priorStart);
    ensure(selected===scope.window && choice===scope.window,
      'BUNDLE_MIXED_FILTERS','Final date evidence differs from the actual selected window.');
  }
  ensure(KINDS.every(kind => sources[kind]), 'BUNDLE_MISSING_SOURCE', 'All five source captures are required; artifacts are derived later from this item capture.');
  for (const kind of KINDS) {
    const raw = sources[kind];
    const source = 'https://www.metatft.com/' + (kind === 'paths' ? 'comps' : kind);
    ensure(raw.source === source && raw.patch === scope.patch && raw.retrievedDate === date,
      'BUNDLE_MIXED_SOURCE', 'Wrong source, patch or date: ' + kind);
    ensure(Array.isArray(raw.rows) && raw.rows.length, 'BUNDLE_EMPTY_SOURCE', 'Empty source: ' + kind);
    const rowIds = raw.rows.map(row => String(row.id ?? row[0]).toLowerCase());
    ensure(rowIds.every(id => id && id !== 'undefined') && new Set(rowIds).size === rowIds.length, 'BUNDLE_DUPLICATE_ROWS', 'Duplicate or missing row identity: ' + kind);
    if (kind === 'augments') {
      ensure(raw.scope === 'Set 19 · MetaTFT Esports Team' && raw.idNamespace === 'metatft' && Array.isArray(raw.extra), 'BUNDLE_AUGMENT_SCOPE_INVALID', 'Unreviewed editorial augment scope.');
    } else {
      ensure(raw.queue === scope.queue && raw.rank === scope.rank && raw.window === scope.window && raw.timezone === TAIPEI,
        'BUNDLE_MIXED_FILTERS', 'Mixed queue, rank, window or timezone: ' + kind);
      if(scope.rankMembers){
        const table=kind==='paths'?'comps':kind;
        const observed=evidence.ranks?.[table];
        ensure(sameMembers(scope.rank,observed?.checked)&&observed.caption&&evidence[table].header.filters[3].replace(/\s/g,'')===observed.caption.replace(/\s/g,'')&&
          JSON.stringify(raw.rankMembers)===JSON.stringify(scope.rankMembers),'BUNDLE_MIXED_FILTERS','Checked rank members mismatch on '+kind);
      }
      check(scope, raw.window, {patchEvidence:evidence.patchAtFinish, at:new Date(finish)});
      if (kind !== 'paths') {
        const captured = Date.parse(raw.capturedAt);
        ensure(typeof raw.capturedAt === 'string' && raw.capturedAt.endsWith('+08:00') && Number.isFinite(captured) && captured >= start && captured <= finish,
          'BUNDLE_STALE_SOURCE', 'Capture timestamp is outside this run: ' + kind);
        ensure(Number.isSafeInteger(raw.compsAnalyzed) && raw.compsAnalyzed > 0, 'BUNDLE_DENOMINATOR_MISSING', 'Missing page denominator: ' + kind);
      }
    }
    if (kind !== 'paths') {
      const actual = raw.rows.length + (kind === 'augments' ? raw.extra.length : 0);
      ensure(Number.isSafeInteger(counts[kind]) && counts[kind] > 0 && actual === counts[kind], 'BUNDLE_COUNT_MISMATCH', 'Independent row count differs: ' + kind);
    }
  }
  for (const row of sources.items.rows) {
    if (row.holderStatus || (Array.isArray(row.holders) && !row.holders.length)) {
      ensure(archive && row.holderStatus==='not-rendered' && row.kind==='special' && row.pickRate===0 &&
        ['da_zekesherald','da_chaliceofpower','da_randuinsomen'].includes(row.id) && row.holders?.length===0,
        'BUNDLE_UNAVAILABLE_HOLDERS','Missing holder recommendations are archive-only.');
    }
  }
  const populations=['comps','units','items'].map(kind=>sources[kind].compsAnalyzed);
  if(['comps','units','items'].some(k=>sources[k].pageSample!==undefined)){
    ensure(archive&&['comps','units','items'].every(k=>bridge.pageSampleValid(sources[k],k,scope.rankMembers,evidence[k]?.header,startedAt,finishedAt)),
      'BUNDLE_POPULATION_MISMATCH','Independent page sample verification failed.');
  }else ensure(relatedRankedPopulation(Math.min(...populations),Math.max(...populations)),
    'BUNDLE_POPULATION_MISMATCH','The three ranked pages show incompatible sample denominators for this capture.');
  const comps = sources.comps.rows.map(row => String(row[0])).sort();
  const paths = sources.paths.rows.map(row => String(row.id)).sort();
  ensure(JSON.stringify(comps) === JSON.stringify(paths), 'BUNDLE_PATH_MISMATCH', 'The path IDs must match this capture’s comp IDs exactly.');
  ensure(evidence && ['comps', 'units', 'items', 'augments'].every(kind => evidence[kind]), 'BUNDLE_EVIDENCE_MISSING', 'Missing fresh source evidence.');
  const body = JSON.stringify(sources);
  return {schemaVersion: 1, collectorVersion: 2, capturedDate: date, patch: scope.patch,
    scope: {queue: scope.queue, rank: scope.rank, ...(scope.rankMembers?{rankMembers:scope.rankMembers}:{}), window: scope.window},
    startedAt: new Date(start).toISOString(), finishedAt: new Date(finish).toISOString(),
    sha256: createHash('sha256').update(body).digest('hex'), independentCounts: {...counts}, sources, evidence:{...evidence,finishCoverage},
    publicationStatus: archive ? 'archive-only' : 'collected-awaiting-site-cross-validation',
    note: 'Artifacts are derived from this exact item capture by the existing site writer. Collection alone does not mean the site was updated.'};
}

/** Validation happens before opening the output; a failure retains its bytes. */
export async function saveCapture(input, destination) {
  const envelope = buildEnvelope(input);
  await mkdir(dirname(destination), {recursive: true});
  const temporary = destination + '.tmp';
  await writeFile(temporary, JSON.stringify(envelope));
  await rename(temporary, destination);
  return envelope;
}
