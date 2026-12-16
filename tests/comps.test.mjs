import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCompCapture,parseCompHeader,parseCompCensus,assertCompCensusMatches} from '../comps.mjs';
import {readFileSync} from 'node:fs';
const dictionary=JSON.parse(readFileSync(new URL('../requirements.json',import.meta.url),'utf8')).paths.dictionary;
// This is a 19.1c identity regression fixture, not the mutable live alias list.
const scope={patch:'19.1c',pathDictionary:{units:dictionary.units,path_aliases:[
  {id:'seraphine19_indie',entityId:'DA_Seraphine19_Indie'},{id:'tft19_seraphine',entityId:'DA_Seraphine19_Indie'},
  {id:'seraphinesuperstar19',entityId:'DA_Seraphine19_Indie'},{id:'seraphine',entityId:'DA_Seraphine19_Indie'}
]}};

function headerFixture() {
  return {denominatorRows:[{label:'Comps Analyzed:',values:['2,912,304']}],
    filters:['Ranked','19.1c','Last 7 Days','Emerald+'],countLabels:['(43)']};
}

test('the observed count button measures expanded cards and is absent on a fresh page',()=>{
  const header=headerFixture();
  const parsed=parseCompHeader(header);
  assert.equal(parsed.expandedCount,43);
  assert.equal(parsed.independentCount,undefined);
  assert.equal(parsed.denominator,2912304);
  assert.deepEqual(parsed.filters,header.filters);
  header.countLabels=['( 42 )'];
  assert.equal(parseCompHeader(header).expandedCount,42);
  header.countLabels=[];
  assert.equal(parseCompHeader(header).expandedCount,null);
  header.countLabels=['(0)'];
  assert.equal(parseCompHeader(header).expandedCount,0);
});

test('loading, malformed and duplicate visible count labels cannot become a complete header',()=>{
  for(const change of [
    {countLabels:['']},{countLabels:['Loading…']},
    {countLabels:['(43)','(43)']},{denominatorRows:[]},
    {denominatorRows:[{label:'Comps Analyzed:',values:['']}]},
    {denominatorRows:[{label:'Comps Analyzed:',values:['2,91,304']}]},
    {denominatorRows:[{label:'Comps Analyzed:',values:['2,912,304','2,912,304']}]}
  ]) assert.throws(()=>parseCompHeader({...headerFixture(),...change}),{code:'COMP_HEADER_INCOMPLETE'});
});

test('the independent DOM census preserves source IDs and has no fixed expected count',()=>{
  const census=parseCompCensus(['row_430010','row_430015','row_430008']);
  assert.deepEqual(census,{countMethod:'rendered-row-id-census',sourceIds:['430010','430015','430008'],independentCount:3});
  assertCompCensusMatches(census.sourceIds,['430008','430015','430010']);
  assert.equal(parseCompCensus(['row_430010']).independentCount,1);
  for(const ids of [[],['430010'],['row_430010','row_430010'],['row_undefined']]) {
    assert.throws(()=>parseCompCensus(ids),{code:'COMP_CENSUS_INVALID'});
  }
});

test('a changed final census or equally sized wrong captured roster cannot pass completeness',()=>{
  const ids=['430010','430015','430008'];
  for(const changed of [['430010','430015'],['430010','430015','430000'],['430010','430015','430015'],[...ids,'430000']]) {
    assert.throws(()=>assertCompCensusMatches(ids,changed),{code:'COMP_CENSUS_MISMATCH'});
    assert.throws(()=>assertCompCensusMatches(ids,ids,changed),{code:'COMP_CENSUS_MISMATCH'});
  }
});

function fixture() {
  const members = ['jax19', 'seraphine19_indie', 'nasus19', 'ksante19', 'vi19', 'leona19', 'kennen19', 'lillia19'];
  const row = ['430010', 'Bodyguard Jax', 'S', 'lvl 6|Medium', 'da_bodyguard19:6',
    members.map((id, index) => ['da_' + id, index < 3 ? 3 : 0, '']), '4.20', '0.50', '20.5%', '54.3%'];
  const path = {id: '430010', early: [4,5,6,7].map(n => [members.slice(0, n), '52.0% Round Win Rate']),
    levelling: [['Lvl 4', '-', '3.4'], ['Lvl 5', '3-1', '1.8'], ['Lvl 6', '3-2', '48.9'], ['Lvl 7', '5-1', '8.4'], ['Lvl 8', '5-5', '']],
    positions: members.map((id, i) => [id, i])};
  return {row, path};
}

test('blank unstated rerolls and star zero remain valid source observations', () => {
  const {row, path} = fixture();
  assert.doesNotThrow(() => validateCompCapture(row, path));
  assert.equal(path.levelling.at(-1)[2], '');
  assert.equal(row[5].at(-1)[1], 0);
});

test('a bare percentage cannot silently become a Round Win Rate metric', () => {
  const {row, path} = fixture(); path.early[0][1] = '52.0%';
  assert.throws(() => validateCompCapture(row, path), /metric label/);
});

test('the detailed positions must represent this same comp and unique board cells', () => {
  const wrong = fixture(); wrong.path.positions[0][0] = 'rakan19';
  assert.throws(() => validateCompCapture(wrong.row, wrong.path), /Position\/roster mismatch/);
  const duplicate = fixture(); duplicate.path.positions[0][1] = duplicate.path.positions[1][1];
  assert.throws(() => validateCompCapture(duplicate.row, duplicate.path), /Position\/roster mismatch/);
  const outside = fixture(); outside.path.positions[0][1] = 28;
  assert.throws(() => validateCompCapture(outside.row, outside.path), /Invalid position board/);
});

test('an incomplete early board or impossible source metric stops collection', () => {
  const early = fixture(); early.path.early.pop();
  assert.throws(() => validateCompCapture(early.row, early.path), /Incomplete expanded comp/);
  const rate = fixture(); rate.row[8] = '95.0%';
  assert.throws(() => validateCompCapture(rate.row, rate.path), /Invalid comp outcome rates/);
});

test('reviewed Seraphine form keys are preserved and cannot create a second physical hero',()=>{
  const valid=fixture();valid.path.early[0][0][1]='tft19_seraphine';
  const before=JSON.stringify(valid);
  assert.doesNotThrow(()=>validateCompCapture(valid.row,valid.path,scope));
  assert.equal(JSON.stringify(valid),before);
  const changed=fixture();changed.path.early[0][0][1]='tft19_seraphine_unreviewed';
  assert.throws(()=>validateCompCapture(changed.row,changed.path,scope),/Unreviewed source path identity/);
  const duplicate=fixture();duplicate.path.early[0][0][0]='tft19_seraphine';
  assert.throws(()=>validateCompCapture(duplicate.row,duplicate.path,scope),/Duplicate canonical path unit/);
  assert.throws(()=>validateCompCapture(valid.row,valid.path,{...scope,patch:'19.2'}),/reviewed patch dictionary/);
});
