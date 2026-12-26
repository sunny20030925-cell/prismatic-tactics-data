import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';

const day=86400000;
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const titleDate=date=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(Date.parse(date+'T00:00:00Z'));
export function dailyPath(patch,date) {
  if(!/^19\.\d+[a-z]?$/.test(patch)||!/^\d{4}-\d\d-\d\d$/.test(date)||
    new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)throw Error('Invalid day or patch');
  return 'archive/'+patch+'/daily/'+date+'.json';
}

// For a late collection, include the missed date once a later day exists.
// At the next scheduled collection it is the first of the three prior dates.
export function daysForCycle(cycle,at) {
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(at);
  const last=Date.parse(cycle.date)+(today>cycle.date?0:-day);
  return [0,1,2].map(i=>new Date(last-i*day).toISOString().slice(0,10));
}
export const groups=['Units','Normal Item','Artifact Item','Radiant Item','Emblem','Trait Item','Traits'];

// Distinct trait curves can share both the name and the icon. Ignore
// the relative day suffix when comparing the rendered chart identities.
export function chartIdentity(clip,patch) {
  const match=/^url\(#clip-([^|]+)-([1-9]\d*)\|(19\.\d+)\|([a-z]?)\)$/.exec(clip);
  if(!match||match[3]+match[4]!==patch||!match[1].trim())throw Error('Invalid chart point '+clip);
  return match[1];
}
export function parsePoint(point) {
  const {name,icon,values}=point;
  if(!name?.trim()||!icon?.trim()||!values)throw Error('Missing tooltip identity');
  const {Games:games,'Avg Place':avg}=values;
  if(!/^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(games)||!(Number(games.replaceAll(',',''))>0)||
    !/^\d+(?:\.\d+)?$/.test(avg)||Number(avg)<1||Number(avg)>8)throw Error('Invalid count or placement '+JSON.stringify(values));
  for(const label of ['Win Rate','Top 4 Rate','Pick Rate','Win Share','Top 4 Share']){
    const value=values[label];
    if(!/^\d+(?:\.\d+)?%$/.test(value)||Number(value.slice(0,-1))>100)throw Error('Invalid '+label+' '+JSON.stringify(values));
  }
  return {name,icon,values};
}
export function checkGroup({total,points,missing}) {
  if(!Number.isSafeInteger(total)||total<=0||points.length+missing.length!==total)
    throw Error('Chart count mismatch');
  const ids=new Set();
  for(const p of points){
    parsePoint(p);
    if(!p.entity?.trim())throw Error('Missing chart entity');
    const key=p.entity.toLowerCase();
    if(ids.has(key))throw Error('Duplicate tooltip '+p.name);
    ids.add(key);
  }
  return !missing.length;
}

export function verifyDay(record) {
  const {patch,date,dayLabel,charts,chartsSHA256,patchAtStart,patchAtFinish}=record;
  dailyPath(patch,date);
  if(record.publicationStatus!=='archive-only'||record.additive!==false||record.fullPatchEligible!==false||
    record.queue!=='Ranked'||record.rank!=='Emerald+'||record.source!=='https://www.metatft.com/trends'||
    dayLabel!==titleDate(date)||patchAtStart.patch!==patch||patchAtFinish.patch!==patch||
    patchAtStart.startedAt!==patchAtFinish.startedAt||digest(charts)!==chartsSHA256)throw Error('Invalid daily evidence');
  for(const key of Object.keys(charts)){
    if(!groups.includes(key)||charts[key].label!==dayLabel||charts[key].patch!==patch)throw Error('Wrong chart scope');
    if(key==='Trait Item'&&charts[key].availability==='No data available'&&charts[key].total===0&&charts[key].points.length===0&&charts[key].missing.length===0)continue;
    if(!checkGroup(charts[key]))return false;
  }
  return groups.every(key=>!!charts[key]);
}

export async function saveDay(record,root='data') {
  const file=join(root,dailyPath(record.patch,record.date));
  // Require a full read of the displayed columns. No mixed reruns, fabricated
  // points, implied match denominators or interpolation of missing dates.
  if(!verifyDay(record))throw Error('Incomplete daily chart '+record.date);
  await mkdir(dirname(file),{recursive:true});
  try {await writeFile(file,JSON.stringify(record),{flag:'wx'});}
  catch(err){if(err.code!=='EEXIST')throw err;}
  const stored=JSON.parse(await readFile(file,'utf8'));
  if(stored.date!==record.date||stored.patch!==record.patch||!verifyDay(stored))throw Error('Invalid day readback');
  return {file,chartsSHA256:stored.chartsSHA256,points:Object.fromEntries(Object.entries(stored.charts).map(([k,v])=>[k,v.points.length]))};
}
