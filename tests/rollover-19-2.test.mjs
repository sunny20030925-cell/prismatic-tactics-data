import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePatchEvidence, verifyPatchCoverage, assertSamePatchEvidence } from '../coverage.mjs';
const start='2026-12-15T20:41:35.161Z';
const scope={patch:'19.2',window:'Last 7 Days'};
const evidenceAt=(at)=>parsePatchEvidence({patch:'19.2',b_patch_version:'',start},scope,at);
const boundary='2026-12-21T20:41:35.161Z';
test('19.2: next two scheduled captures fit the observed seven-day filter, but the third does not',()=>{
 for (const at of ['2026-12-17T04:30:00.000Z','2026-12-20T04:30:00.000Z',boundary]) {
  assert.equal(verifyPatchCoverage(scope,scope.window,{patchEvidence:evidenceAt(at),at}).patchStartedAt,start);
 }
 for (const at of ['2026-12-21T20:41:35.162Z','2026-12-23T04:30:00.000Z']) {
  assert.throws(()=>verifyPatchCoverage(scope,scope.window,{patchEvidence:evidenceAt(at),at}),{code:'WINDOW_COVERAGE_INSUFFICIENT'});
 }
});
test('19.2: rejects a source switch halfway through a capture',()=>{
 const first=evidenceAt('2026-12-17T04:30:00Z');
 const next=parsePatchEvidence({patch:'19.2',b_patch_version:'a',start:'2026-12-17T04:31:00Z'},{patch:'19.2a'},'2026-12-17T04:32:00Z');
 assert.throws(()=>assertSamePatchEvidence(first,next),{code:'PATCH_CHANGED_DURING_CAPTURE'});
});

import {visitCensusedComp,awaitStableCompRoster} from '../comps.mjs';
test('a disappeared comp fails closed without replacing the snapshot', async()=>{
 const timeout = Error('test scroll timed out');
 const page = count=>({locator:()=>({scrollIntoViewIfNeeded:async()=>{throw timeout}, count:async()=>count})});
 await assert.rejects(visitCensusedComp(page(0),'431052'),{code:'COMP_CENSUS_MISMATCH'});
 await assert.rejects(visitCensusedComp(page(1),'431052'),e=>e===timeout);
});

test('census waits for the replacement ranked roster after filters change',async()=>{
 let t=0;
 const result=await awaitStableCompRoster(async()=>t<800?['row_431052']:t<1_400?[]:['row_431081','row_431082'],{
  now:()=>t,pause:async ms=>{t+=ms;},stableMs:2000,timeoutMs:5000,pollMs:200
 });
 assert.deepEqual(result.sourceIds,['431081','431082']);
 assert.ok(t>=3400);
});

import {narrowerCompPopulation,waitForCompPopulation} from '../filters.mjs';
test('keeps waiting while Emerald+ still displays the old Platinum+ population',async()=>{
 let t=0;
 const before='1,610,232';
 const newCount=await waitForCompPopulation(async()=>t<3100?before:t<4300?'560,000':'568,568',{
  before,now:()=>t,pause:async ms=>{t+=ms;}
 });
 assert.equal(newCount,568568);
 assert.ok(t>=6300);
});
test('old, blank, wider or equal populations are not evidence of the narrower ranking',async()=>{
 assert.equal(narrowerCompPopulation('1,610,232','1,610,232'),false);
 assert.equal(narrowerCompPopulation('1,610,232','1,610,233'),false);
 assert.equal(narrowerCompPopulation('1,610,232','Calculating...'),false);
 let t=0;
 await assert.rejects(waitForCompPopulation(async()=> '1,610,232',{
  before:1610232,now:()=>t,pause:async ms=>{t+=ms;}
 }),{code:'SCOPE_COMP_POPULATION_UNVERIFIED'});
});

import {validatePathIdentities} from '../comps.mjs';
test('source keeps the reviewed Rising Star key, but not in an unreviewed patch',()=>{
 const row=[null,null,null,null,null,[['da_seraphine19_indie']]];
 const path={early:[[['seraphinerisingstar19']]]};
 const pathDictionary={aliasReview:{patch:'19.2',source:'https://www.metatft.com/units/Seraphine19_Indie',observedAt:'2026-12-17'},units:[{id:'DA_Seraphine19_Indie'}],path_aliases:[{id:'seraphinerisingstar19',entityId:'DA_Seraphine19_Indie'}]};
 assert.doesNotThrow(()=>validatePathIdentities(row,path,{patch:'19.2',pathDictionary}));
 assert.deepEqual(path.early,[[['seraphinerisingstar19']]]);
 assert.throws(()=>validatePathIdentities(row,path,{patch:'19.2a',pathDictionary}),/reviewed patch dictionary/);
 assert.throws(()=>validatePathIdentities(row,path,{patch:'19.2',pathDictionary:{...pathDictionary,path_aliases:[]}}),/Unreviewed source path identity/);
});

import {relatedRankedPopulation} from '../filters.mjs';
test('a lower count that still looks like Platinum+ does not pass the independent comp sample cross-check',async()=>{
 let t=0;
 assert.equal(relatedRankedPopulation(575400,1629832),false);
 assert.equal(relatedRankedPopulation(575400,569088),true);
 assert.equal(relatedRankedPopulation(0,569088),false);
 const count=await waitForCompPopulation(async()=>t<4000?1629832:575400,{before:1640000,expectedPopulation:569088,
  now:()=>t,pause:async ms=>{t+=ms;}
 });
 assert.equal(count,575400);
 assert.ok(t>=6000);
});

import {waitForCompPanel} from '../comps.mjs';
test('an early guide must show the fourth board even if the first one loads',async()=>{
 let clicks=0;
 const row={click:async()=>{clicks++}};
 const panel={isVisible:async()=> false,locator:()=>({
  first:()=>({waitFor:async()=>{}}),nth:i=>({waitFor:async()=>{assert.equal(i,3);throw Error('still missing');}})
 })};
 await assert.rejects(waitForCompPanel({locator:s=>s.startsWith('#Collapse_')?panel:row},'431000'),{code:'COMP_EARLY_GUIDE_INCOMPLETE'});
 assert.equal(clicks,1);
});

import {exactPositionRoster} from '../comps.mjs';
test('planner fallback only accepts every exact source member on distinct physical hexes',()=>{
 const team=[['da_lillia19'],['da_jax19'],['da_nasus19']];
 assert.equal(exactPositionRoster(team,[['jax19',7],['nasus19',1],['lillia19',0]]),true);
 assert.equal(exactPositionRoster(team,[['jax19',7],['nasus19',1]]),false);
 assert.equal(exactPositionRoster(team,[['jax19',7],['nasus19',1],['kennen19',0]]),false);
 assert.equal(exactPositionRoster(team,[['jax19',7],['nasus19',1],['lillia19',1]]),false);
 assert.equal(exactPositionRoster(team,[['jax19',7],['nasus19',1],['lillia19',28]]),false);
});

import {reviewedCompBoardLevel} from '../comps.mjs';
test('a physical Baron requires the source option at the larger finishing level',()=>{
 const team=[['da_baronnashor19'],['da_19_ahri'],['da_garen19']];
 assert.equal(reviewedCompBoardLevel(team),4);
 assert.equal(exactPositionRoster(team,[['baronnashor19',0],['19_ahri',19],['garen19',4]]),true);
});

test('a rendered 19.2 double Baron keeps two unique source hexes, never dedupes or guesses gear',()=>{
 const team=[['da_baronnashor19',0,''],['da_baronnashor19',0,''],['da_garen19',0,'']];
 const positions=[['baronnashor19',25],['baronnashor19',26],['garen19',4]];
 assert.equal(exactPositionRoster(team,positions,'19.2'),true);
 assert.equal(exactPositionRoster(team,positions,'19.1c'),false);
 assert.equal(exactPositionRoster(team,positions.slice(1),'19.2'),false);
 assert.equal(exactPositionRoster(team,[...positions.slice(0,1),['baronnashor19',25],positions[2]],'19.2'),false);
 assert.equal(exactPositionRoster([team[0],['da_baronnashor19',2,''],team[2]],positions,'19.2'),false);
});

import {expectedEarlyLayout} from '../comps.mjs';
test('an explicitly labelled level 4 board may contain the three pieces the source actually showed',()=>{
 const observed=[3,5,6,7].map(n=>[Array(n).fill('verified source unit'),'12.9% Round Win Rate']);
 assert.equal(expectedEarlyLayout(observed,[4,5,6,7],'19.2'),true);
 assert.equal(expectedEarlyLayout(observed,[4,5,6,7],'19.1c'),false);
 assert.equal(expectedEarlyLayout(observed,null,'19.2'),false);
 assert.equal(expectedEarlyLayout(observed.slice(1),[4,5,6,7],'19.2'),false);
 assert.equal(expectedEarlyLayout([...observed.slice(0,3),[Array(8)]],[4,5,6,7],'19.2'),false);
});

test('19.2b starts at its own source timestamp and rejects the previous patch',()=>{
 const current={patch:'19.2b',window:'Last 7 Days'};
 const observed='2026-12-20T11:54:00Z';
 const patchEvidence=parsePatchEvidence({patch:'19.2',b_patch_version:'b',start:'2026-12-18T20:05:47.525Z'},current,observed);
 assert.doesNotThrow(()=>verifyPatchCoverage(current,current.window,{patchEvidence,at:observed}));
 assert.throws(()=>verifyPatchCoverage(current,current.window,{patchEvidence,at:'2026-12-24T20:05:47.526Z'}),{code:'WINDOW_COVERAGE_INSUFFICIENT'});
 assert.throws(()=>parsePatchEvidence({patch:'19.2',b_patch_version:'',start:'2026-12-15T20:41:35.161Z'},current,observed),{code:'CURRENT_PATCH_REVIEW_REQUIRED'});
 const roster=[['da_baronnashor19',0,''],['da_baronnashor19',0,''],['da_annie19' ,2,'']];
 const positions=[['baronnashor19',25],['baronnashor19',26],['annie19',2]];
 assert.equal(exactPositionRoster(roster,positions,'19.2b'),true);
 assert.equal(exactPositionRoster(roster,positions.slice(1),'19.2b'),false);
 assert.equal(exactPositionRoster(roster,positions,'19.2a'),false);
});

import {earlyReady,instanceEvidence} from '../comps.mjs';
test('19.2b ranked Trickshot keeps all seven pieces and six separate copy identities',()=>{
 const team=['kaisa','kaisa','draven','draven','braum','braum','gragas'].map((key,i)=>['da_'+key+'19',i===0||i===2||i===4?3:0,'']);
 const cells=[['gragas19',2],['braum19',3],['braum19',4],['kaisa19',21],['draven19',22],['draven19',26],['kaisa19',27]];
 assert.equal(exactPositionRoster(team,cells,'19.2b','432041'),true);
 assert.deepEqual(instanceEvidence(cells).map(r=>r.sourceInstanceId),['braum19@3','braum19@4','kaisa19@21','draven19@22','draven19@26','kaisa19@27']);
 for(const [version,id] of [['19.2','432041'],['19.2b','432052'],['19.2b',undefined]])
   assert.equal(exactPositionRoster(team,cells,version,id),false);
 for(const altered of [cells.slice(1),[...cells.slice(0,-1),['kaisa19',26]],[...cells.slice(0,-1),['draven19',27]],[...cells.slice(0,-1),['kaisa19',28]]])
   assert.equal(exactPositionRoster(team,altered,'19.2b','432041'),false);
});
test('wait for all four real early rows, never invent a missing or malformed percentage',()=>{
 const rows=[4,5,6,7].map(n=>[Array.from({length:n},(_,i)=>'slot'+i),'74.1% Round Win Rate']);
 assert.ok(earlyReady(rows));assert.ok(!earlyReady(rows.slice(1)));
 for(const bad of [[['a','a'],'74.1% Round Win Rate'],[['x'],'Round Win Rate'],[['a'],'101.3% Round Win Rate'],[[],'0% Round Win Rate']])
   assert.ok(!earlyReady([bad,...rows.slice(1)]));
});
