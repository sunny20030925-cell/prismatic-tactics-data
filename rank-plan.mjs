import {existsSync,readFileSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {cycleAt} from './cadence.mjs';
import {targets} from './ranks.mjs';
import {archivePath} from './rank-save.mjs';
export function plan(scope,now,event,exists){
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(now);
  const regular=cycleAt(scope,now).date;
  const extra=event==='workflow_dispatch'||(event==='push'&&date===scope.extraCollectionDate);
  const batch=extra?'extra-'+date:regular;
  const ranks=targets.filter(rank=>!exists('data/'+archivePath(scope,batch,rank)));
  return {batch,ranks:!extra&&regular<scope.ranksStartDate?[]:ranks};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const scope=JSON.parse(readFileSync('scope.json'));
  const {batch,ranks}=plan(scope,new Date(),process.env.EVENT_NAME,existsSync);
  console.log('Rank batch',batch,ranks);
  appendFileSync(process.env.GITHUB_OUTPUT,'batch='+batch+'\nranks='+JSON.stringify(ranks)+'\n');
}
