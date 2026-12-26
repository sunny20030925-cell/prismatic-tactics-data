import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {archivePath,fromArchive} from './rank-save.mjs';
import {targets,rankFile} from './ranks.mjs';
import {latestFull} from './archive.mjs';
import {digest} from './daily.mjs';
async function read(path){try{return JSON.parse(await readFile(path,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}}
const scope=await read('scope.json'),date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
const batch=process.env.TFT_BATCH;
if(batch!=='extra-'+date||date!==scope.extraCollectionDate)throw Error('Not today’s extra batch');
for(const rank of targets){
  const file=rankFile(rank),archive='data/'+archivePath(scope,batch,rank),record=await read(archive);
  if(!record)continue;
  const old=await read(file);
  if(old&&old.scope?.rank!==rank)throw Error('Unexpected rank');
  if(old?.sha256===record.capture.sha256)continue;
  if(Date.now()-Date.parse(record.capture.startedAt)>7200000){console.log('Stale archive excluded',rank);continue}
  const c=fromArchive(record,scope,batch,rank);
  if(latestFull(old,c)!==c)continue;
  console.log('Fresh checked archive',rank,c.sha256,c.finishedAt);
  if(process.argv.includes('--check'))continue;
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file+'.tmp',JSON.stringify(c));
  if(digest(await read(file+'.tmp'))!==digest(c))throw Error('Readback mismatch');
  await rename(file+'.tmp',file);
}
