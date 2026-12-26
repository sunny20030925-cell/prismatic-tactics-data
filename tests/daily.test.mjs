import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {chartIdentity,daysForCycle,checkGroup,groups,saveDay,verifyDay,dailyPath,digest,titleDate} from '../daily.mjs';
function sample(){
  const date='2026-12-26',patch='19.2b',dayLabel=titleDate(date);
  const evidence={patch,startedAt:'2026-12-19T00:00:00.032Z'};
  const point={entity:'DA_Example19',icon:'example.png',name:'Example',values:{'Avg Place':'3.50','Top 4 Rate':'60.0%','Win Rate':'15.5%','Pick Rate':'1.4%','Top 4 Share':'0.20%','Win Share':'0.3%',Games:'2,200'}};
  const charts=Object.fromEntries(groups.map(key=>[key,{label:dayLabel,patch,total:1,points:[structuredClone(point)],missing:[]}]));
  return {date,dayLabel,patch,source:'https://www.metatft.com/trends',queue:'Ranked',rank:'Emerald+',patchAtStart:evidence,
    patchAtFinish:evidence,charts,chartsSHA256:digest(charts),publicationStatus:'archive-only',additive:false,fullPatchEligible:false};
}
test('the missed day and the next scheduled window share one immutable key',()=>{
  const d=daysForCycle({date:'2026-12-26'},new Date('2026-12-26T21:00Z'));
  assert.deepEqual(d,['2026-12-26','2026-12-25','2026-12-24']);
  assert.equal(daysForCycle({date:'2026-12-29'},new Date('2026-12-29T04:30Z'))[2],d[0]);
  assert.equal(titleDate(d[0]),'Dec 26');
  assert.deepEqual(daysForCycle({date:'2027-01-01'},new Date('2027-01-01T04:30Z')),['2026-12-31','2026-12-30','2026-12-29']);
  assert.throws(()=>dailyPath('19.2b','2026-12-32'));
});
test('mixed dates, altered observations, other populations and release promotion are rejected',()=>{
  assert(verifyDay(sample()));
  for(const edit of [s=>s.rank='Platinum+',s=>s.patch='19.2',s=>s.date='2026-12-25',s=>s.additive=true,
    s=>s.charts.Units.points[0].values.Games='2,201',s=>s.fullPatchEligible=true,s=>s.publicationStatus='collected-awaiting-site-cross-validation']){
    const data=sample();edit(data);assert.throws(()=>verifyDay(data));
  }
});
test('duplicate hover targets, missing observations and broken values cannot pass',()=>{
  for(const edit of [c=>c.points[0].values['Win Rate']='101%',c=>c.points[0].values.Games='0',c=>c.total++,
    c=>{c.points.push(c.points[0]);c.total++;},c=>delete c.points[0].values['Pick Rate']]){
    const g=sample().charts.Units;edit(g);assert.throws(()=>checkGroup(g));
  }
});
test('only an explicit empty secondary category may record unavailability',()=>{
  for(const key of ['Trait Item','Units']){
    const r=sample();Object.assign(r.charts[key],{points:[],total:0,availability:'No data available'});r.chartsSHA256=digest(r.charts);
    if(key==='Units')assert.throws(()=>verifyDay(r));else assert(verifyDay(r));
  }
});
test('daily replays never overwrite a day or write the release candidate',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'dates-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const r=sample(),receipt=await saveDay(r,temp);
  r.charts.Traits.points[0].values.Games='3,412';r.chartsSHA256=digest(r.charts);
  assert.deepEqual(await saveDay(r,temp),receipt);
  assert.equal(JSON.parse(await readFile(receipt.file,'utf8')).charts.Traits.points[0].values.Games,'2,200');
  await assert.rejects(readFile(join(temp,'current.json')),{code:'ENOENT'});
});
test('identical trait names preserve distinct source points but the same entity cannot recur',()=>{
  const group=sample().charts.Traits,p=group.points[0];
  p.name='5 True Damage';p.icon='da_truedamage19.png';
  p.entity=chartIdentity('url(#clip-DA_TrueDamage19_6-2|19.2|b)','19.2b');
  group.points.push({...p,entity:chartIdentity('url(#clip-DA_TrueDamage19_5-2|19.2|b)','19.2b')});
  group.total++;
  assert(checkGroup(group));
  group.points[1].entity=chartIdentity('url(#clip-DA_TrueDamage19_6-3|19.2|b)','19.2b');
  assert.throws(()=>checkGroup(group),/Duplicate/);
  assert.throws(()=>chartIdentity('url(#clip-DA_TrueDamage19_6-2|19.2|a)','19.2b'));
});
