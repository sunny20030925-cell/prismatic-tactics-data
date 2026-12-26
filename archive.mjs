import {readFile, mkdir, writeFile, link, unlink} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {createHash} from 'node:crypto';
import {buildArchiveEnvelope, buildEnvelope, saveCapture} from './bundle.mjs';
import {cycleAt} from './cadence.mjs';
import {measureWindow} from './coverage.mjs';
import bridge from './native-ingest.cjs';

const hash = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
async function optional(file) {
  try { return JSON.parse(await readFile(file,'utf8')); }
  catch (error) { if(error.code !== 'ENOENT') throw error; return null; }
}

export function describe(archive, cycle, eligible) {
  const {sources, evidence, independentCounts:counts}=archive;
  const proof=evidence.finishCoverage;
  const kinds=['comps','units','items'];
  const artifacts=sources.items.rows.filter(row=>row.kind==='artifact').length;
  if(!artifacts || sources.paths.rows.some(p=>p.early?.length!==4 || !p.positions?.length))
    throw Error('Archive needs artifacts, four early boards and final positions per comp');
  const populations={};
  for(const k of kinds){
    const page=evidence.coverage?.[k];
    const observedAt=Date.parse(page?.verifiedAt);
    const expected=measureWindow({...archive.scope,patch:archive.patch},archive.scope.window,
      {patchEvidence:evidence.patchAtStart,at:page?.verifiedAt});
    if(!Number.isFinite(observedAt) || observedAt>Date.parse(sources[k].capturedAt)
      || Object.keys(expected).some(key=>page[key]!==expected[key])
      || evidence[k].header?.denominator!==sources[k].compsAnalyzed) throw Error('Invalid page evidence: '+k);
    populations[k]=sources[k].compsAnalyzed;
  }
  const lower=Math.max(Date.parse(proof.patchStartedAt), Date.parse(proof.conservativeLowerBound||proof.patchStartedAt));
  return {cycle, capturedDate:archive.capturedDate, finishedAt:archive.finishedAt, patch:archive.patch,
    window:archive.scope.window, coverageFromBound:new Date(lower).toISOString(),
    windowIncludesCycle:lower<=Date.parse(cycle.from) && Date.parse(archive.startedAt)>=Date.parse(cycle.to),
    lateCapture:archive.capturedDate!==cycle.date, exactHistoricalReplay:false,
    counts:{...counts,paths:sources.paths.rows.length,earlyBoards:counts.comps*4,artifacts},
    unavailableItemHolders:sources.items.rows.filter(i=>i.holderStatus).map(i=>i.id),
    populations, fullPatchEligible:eligible, additive:false, sourceSHA256:archive.sha256};
}

// All pages must have the same real window. A short date window alone is
// allowed in the archive. The publishable copy still uses the strict builder.
export function prepareCycle(input) {
  const capture=buildArchiveEnvelope(input);
  const cycle=cycleAt(input.scope,capture.startedAt);
  let candidate=null;
  try {
    candidate=buildEnvelope(input);
    bridge.validateEnvelope(candidate,{now:Date.parse(candidate.finishedAt),supportedPatch:input.scope.patch});
  } catch(error) {
    if(!['WINDOW_COVERAGE_INSUFFICIENT','BUNDLE_UNAVAILABLE_HOLDERS'].includes(error.code)) throw error;
    candidate=null;
  }
  const summary=describe(capture,cycle,!!candidate);
  return {record:{archiveVersion:1,summary,capture},candidate};
}

// A full-patch statistic has exactly one input. Multiple snapshots are
// overlapping aggregates and cannot be merged into match-level history.
export function latestFull(previous, candidate) {
  if(!candidate)return previous;
  if(candidate.publicationStatus!=='collected-awaiting-site-cross-validation')
    throw Error('Archive is never an import candidate');
  if(previous && (previous.sha256===candidate.sha256 || Date.parse(previous.finishedAt)>=Date.parse(candidate.finishedAt))) return previous;
  return candidate;
}

export async function persistCycle(input, directory='data') {
  const {record,candidate}=prepareCycle(input);
  const file=join(directory,record.summary.cycle.path), current=join(directory,'current.json');
  await mkdir(dirname(file),{recursive:true});
  const temp=file+'.'+process.pid+'.tmp';
  let created=false;
  try {
    await writeFile(temp,JSON.stringify(record),{flag:'wx'});
    try { await link(temp,file); created=true; }
    catch(error){ if(error.code!=='EEXIST') throw error; }
  } finally { await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;}); }
  const stored=await optional(file);
  if(stored?.archiveVersion!==1 || stored.summary.cycle.path!==record.summary.cycle.path ||
    stored.capture.publicationStatus!=='archive-only'||stored.summary.sourceSHA256!==hash(stored.capture.sources) ||
    stored.capture.sha256!==stored.summary.sourceSHA256 || (created && hash(stored)!==hash(record)))
    throw Error('Invalid archive readback');
  const previous=await optional(current);
  const replace=!!candidate && latestFull(previous,candidate)===candidate;
  if(replace) {
    await saveCapture(input,current);
    if(hash(await optional(current))!==hash(candidate))throw Error('Invalid candidate readback');
  }
  return {archived:created,summary:stored.summary,releaseCandidateUpdated:replace};
}
