import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseSharedWindow,parsePatchEvidence} from '../coverage.mjs';
import {readDateMenu} from '../filters.mjs';
const when='2026-12-26T11:10:29.528Z';
const prior='2026-12-18T20:05:47.525Z';
const start='2026-12-19T00:00:00.032Z';
const scope={patch:'19.2b',window:'Last 7 Days'};
scope.patchEvidence=parsePatchEvidence({patch:'19.2',b_patch_version:'b',start},scope,when);
const short=['Last Day',...Array.from({length:6},(_,i)=>'Last '+(i+2)+' Days')];
const all=list=>({comps:list,units:list,items:list});
const insufficient={code:'WINDOW_COVERAGE_INSUFFICIENT'};

test('12/26 run 28 cannot use any of the seven-day menu options',()=>{
  assert.throws(()=>chooseSharedWindow(scope,all(short),when,prior),insufficient);
  assert.throws(()=>chooseSharedWindow(scope,all(short),when),insufficient);
});
test('select only a common full patch or a sufficiently long displayed range',()=>{
  const menus=all([...short,'Last 14 Days','Full Patch']);
  assert.equal(chooseSharedWindow(scope,menus,when,prior),'Full Patch');
  menus.units=[...short,'Last 14 Days','Last 30 Days'];
  assert.equal(chooseSharedWindow(scope,menus,when,prior),'Last 14 Days');
  menus.items=short;
  assert.throws(()=>chooseSharedWindow(scope,menus,when,prior),insufficient);
});
test('unknown, missing, disabled, duplicate or excessive options cannot unlock a run',()=>{
  for(const list of [['Custom'],['Last 367 Days'],['Full Patch','Full Patch'],['Last 30 Days (Pro)'],[]])
    assert.throws(()=>chooseSharedWindow(scope,all(list),when),{code:'WINDOW_COVERAGE_UNVERIFIED'});
  assert.throws(()=>chooseSharedWindow(scope,{comps:['Full Patch'],items:['Full Patch']},when),{code:'WINDOW_COVERAGE_UNVERIFIED'});
});
test('an earlier same-patch observation can only tighten coverage',()=>{
  const at='2026-12-27T00:00:00.032Z', menus=all(['Last 9 Days']);
  assert.equal(chooseSharedWindow(scope,menus,at),'Last 9 Days');
  assert.throws(()=>chooseSharedWindow(scope,menus,at,prior),insufficient);
  assert.throws(()=>chooseSharedWindow(scope,menus,'2026-12-27T00:00:00.033Z'),insufficient);
});
test('a new patch still needs its exact reviewed model, even with full coverage',()=>{
  assert.throws(()=>chooseSharedWindow({...scope,patch:'19.3'},all(['Full Patch']),when),{code:'WINDOW_COVERAGE_UNVERIFIED'});
});
test('only visible, enabled labels from the date control on a resolved patch count',async()=>{
  const clicks=[];
  const row=(label,visible=true,enabled=true)=>({
    isVisible:async()=>visible,isEnabled:async()=>enabled,
    locator:()=>({count:async()=>1,innerText:async()=>label})
  });
  const labels=[row('Full Patch',true,false),row('Last 30 Days',false),row('Last 7 Days'),row('Other')];
  const first=()=>({waitFor:async()=>{}});
  const controls={first,nth:i=>({click:async()=>clicks.push(i)}),allTextContents:async()=>['Ranked','19.2b','Last 7 Days','Platinum+']};
  const page={locator:()=>controls,keyboard:{press:async key=>clicks.push(key)},
    getByRole:()=>({waitFor:async()=>{},getByRole:()=>({first,all:async()=>labels})})};
  assert.deepEqual(await readDateMenu(page,scope),['Last 7 Days']);
  assert.deepEqual(clicks,[2,'Escape']);
  controls.allTextContents=async()=>['Ranked','19.3','Last 7 Days','Platinum+'];
  await assert.rejects(readDateMenu(page,scope),{code:'CURRENT_PATCH_REVIEW_REQUIRED'});
});

import {requireFullSuite} from '../verify-tests.mjs';
test('the release command rejects missing, skipped, cancelled, failed and todo tests',()=>{
  const report='# tests 79\n# pass 79\n# fail 0\n# skipped 0\n# cancelled 0\n# todo 0\n';
  assert.doesNotThrow(()=>requireFullSuite(report,79));
  assert.throws(()=>requireFullSuite(report,80));
  for(const bad of ['fail','skipped','cancelled','todo']){
    assert.throws(()=>requireFullSuite(report.replace(bad+' 0',bad+' 1'),79));
    assert.throws(()=>requireFullSuite(report.replace(bad+' 0',''),79));
  }
});
