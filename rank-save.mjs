import {mkdir,writeFile,readFile,rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {buildArchiveEnvelope} from './bundle.mjs';
import {describe,latestFull} from './archive.mjs';
import bridge from './native-ingest.cjs';
import {rankFile,rankKey} from './ranks.mjs';
import {cycleAt} from './cadence.mjs';
import {digest} from './daily.mjs';

export function archivePath(scope,batch,rank) {
  if(!/^19\.\d+[a-z]?$/.test(scope.patch)||!/^(\d{4}-\d\d-\d\d|extra-\d{4}-\d\d-\d\d)$/.test(batch))throw Error('Unexpected batch');
  if(rank==='Emerald+'&&!batch.startsWith('extra-'))return 'archive/'+scope.patch+'/'+batch+'.json';
  return 'archive/'+scope.patch+'/ranks/'+batch+'/'+rankKey(rank)+'.json';
}
export function prepareRank(input,batch){
  const capture=buildArchiveEnvelope(input);
  const {scope}=input,rank=scope.rank,period=cycleAt(scope,capture.startedAt);
  const extra=batch==='extra-'+capture.capturedDate;
  if(!extra&&batch!==period.date)throw Error('Stale batch');
  const cycle={...period,path:archivePath(scope,batch,rank)};
  const proof=capture.evidence.finishCoverage;
  if(proof.window!=='Last 7 Days'||!scope.rankMembers)throw Error('Rank snapshots require the exact ranked seven day window');
  const prior=capture.evidence.dateSelection.priorStart;
  const full=proof.marginMs>=0&&(!prior||Date.parse(prior)>=Date.parse(proof.conservativeLowerBound));
  const summary={...describe(capture,cycle,full),rank,batch,extra};
  let candidate=null;
  if(capture.sources.items.rows.every((row,i)=>bridge.validHolder(row,i,capture))){
    candidate={...capture,publicationStatus:'collected-awaiting-site-cross-validation',publicationMode:'rolling-seven-day',fullPatchEligible:full};
    bridge.validateEnvelope(candidate,{now:Date.parse(candidate.finishedAt),supportedPatch:scope.patch,rank});
  }
  return {record:{archiveVersion:1,summary,capture},candidate};
}
// Revalidate an already preserved batch after a parser correction without
// restamping observations or overwriting its immutable archive.
export function fromArchive(record,scope,batch,rank,now=Date.now()){
  const {capture:c,summary:s}=record;
  if(record.archiveVersion!==1||c.publicationStatus!=='archive-only'||s.batch!==batch||
    c.scope.rank!==rank||c.patch!==scope.patch||s.cycle.path!==archivePath(scope,batch,rank)||
    s.sourceSHA256!==c.sha256||digest(c.sources)!==c.sha256||s.additive!==false)throw Error('Rank archive mismatch');
  const candidate={...c,publicationStatus:'collected-awaiting-site-cross-validation',publicationMode:'rolling-seven-day',fullPatchEligible:s.fullPatchEligible};
  bridge.validateEnvelope(candidate,{rank,now,supportedPatch:scope.patch});
  return candidate;
}
async function read(file){try{return JSON.parse(await readFile(file,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}}
// A queued matrix can be based on an older commit. Check the actual checkout
// again before opening the browser. Never restamp or overwrite this batch.
export async function existingRank(scope,batch,rank,lookup=read,now=Date.now()){
  const path=archivePath(scope,batch,rank);
  const record=await lookup('data/'+path);
  if(!record)return false;
  const current=await lookup(rankFile(rank));
  const candidate=fromArchive(record,scope,batch,rank,now);
  if(!current||current.sha256!==candidate.sha256||current.finishedAt!==candidate.finishedAt||
     digest(current.sources)!==candidate.sha256||current.scope.rank!==rank)throw Error('Current rank differs from saved batch');
  return true;
}
async function write(file,value,replace=false){
  await mkdir(dirname(file),{recursive:true});
  if(!replace)await writeFile(file,JSON.stringify(value),{flag:'wx'});
  else{
    await writeFile(file+'.tmp',JSON.stringify(value));
    await rename(file+'.tmp',file);
  }
  if(digest(await read(file))!==digest(value))throw Error('Rank file readback mismatch');
}
export async function persistRank(input,batch){
  const {record,candidate}=prepareRank(input,batch);
  const archive='data/'+record.summary.cycle.path;
  const current=rankFile(input.scope.rank);
  if(!await read(archive))await write(archive,record);
  const saved=await read(archive);
  if(saved.capture.sha256!==digest(saved.capture.sources)||saved.capture.scope.rank!==input.scope.rank)throw Error('Archive mismatch');
  if(saved.capture.sha256!==record.capture.sha256)throw Error('Cannot promote a different capture for this saved batch');
  const previous=await read(current);
  if(previous&&previous.scope.rank!==input.scope.rank)throw Error('Prior rank mismatch');
  const promote=candidate&&latestFull(previous,candidate)===candidate;
  if(promote)await write(current,candidate,true);
  return {archive,summary:record.summary,candidate:promote?current:null};
}
