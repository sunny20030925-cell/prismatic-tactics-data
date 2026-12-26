// Independent, non-additive copies of public, date-labelled chart tooltips.
import {chromium} from 'playwright';
import {existsSync,readFileSync} from 'node:fs';
import {applyEmerald,waitForCompPopulation} from './filters.mjs';
import {cycleAt} from './cadence.mjs';
import {fetchPatchEvidence,assertSamePatchEvidence} from './coverage.mjs';
import {chartIdentity,groups,daysForCycle,dailyPath,titleDate,saveDay,digest,parsePoint,checkGroup,verifyDay} from './daily.mjs';

const scope=JSON.parse(readFileSync('scope.json','utf8'));
const {patch,rank,queue}=scope;
const source='https://www.metatft.com/trends';
const started=new Date();
const cycle=cycleAt(scope,started);
const stored='data/'+cycle.path;
const origin=existsSync(stored)?new Date(JSON.parse(readFileSync(stored,'utf8')).summary.finishedAt):started;
const dates=daysForCycle(cycle,origin).filter(date=>{
  const file='data/'+dailyPath(patch,date);
  if(!existsSync(file))return true;
  const old=JSON.parse(readFileSync(file,'utf8'));
  if(!verifyDay(old)||old.date!==date||old.patch!==patch)throw Error('Corrupt day '+date);
  return false;
});
if(!dates.length){console.log('Daily files already verified');process.exit(0);}
if(queue!=='Ranked'||rank!=='Emerald+')throw Error('Unreviewed scope');
const patchAtStart=await fetchPatchEvidence(scope);
const targets=dates.filter(date=>date>=patchAtStart.startedAt.slice(0,10));
if(!targets.length){console.log('No prior date in reviewed patch');process.exit(0);}
const labels=targets.map(titleDate);
const days=Object.fromEntries(labels.map(label=>[label,{}]));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1740,height:1100},locale:'en-US',timezoneId:scope.timezone});
page.setDefaultTimeout(20000);
const controls=page.locator('.FilterElement:visible');
const filters=async()=> (await controls.allTextContents()).map(text=>text.replace(/\s/g,''));
const readCount=()=>page.evaluate(()=>document.body.innerText.match(/Comps Analyzed:\s*([\d,]+)/)?.[1]??null);
async function load(){
  const r=await page.goto(source,{waitUntil:'domcontentloaded'});
  if(!r?.ok()||/verify (that )?you are human|access denied|automated (requests|traffic).*blocked/i.test(await page.locator('body').innerText()))throw Error('Trends unavailable');
  await page.locator('svg.bump-chart-svg g.bump-node').first().waitFor({state:'visible'});
  const initial=await filters();
  console.log('Trends initial',initial,await readCount(),labels);
  if(initial.join('/')==='Ranked/Platinum+'){
    const before=await waitForCompPopulation(readCount);
    await controls.nth(1).click();
    const menu=page.getByRole('menu');
    await menu.waitFor({state:'visible'});
    await applyEmerald(menu,page);
    await menu.waitFor({state:'hidden'});
    await waitForCompPopulation(readCount,{before});
  }
  if((await filters()).join('/')!=='Ranked/Emerald+')throw Error('Unexpected trends rank');
}
async function select(group){
  const tab=group==='Units'||group==='Traits'?group:'Items';
  const choose=async (container,value)=>{
    const button=container.getByRole('button',{name:value,exact:true});
    if(!(await button.evaluate(b=>b.classList.contains('active'))))await button.click();
    await container.locator('button.active').filter({hasText:new RegExp('^'+value+'$')}).waitFor({state:'visible'});
  };
  await choose(page.locator('.TrendsTargetSelector'),tab);
  const filter=name=>page.locator('.TrendsFilterGroup').filter({hasText:name+':'});
  if(tab==='Items')await choose(filter('Type'),group);
  await choose(filter('Show'),'All');
  await page.waitForFunction(()=>document.querySelector('.TrendsChartTitle')&&
    (document.querySelector('svg.bump-chart-svg g.bump-node')||document.body.innerText.includes('No data available')));
  await page.waitForTimeout(950);
  const state=await page.evaluate(()=>({
    title:document.querySelector('.TrendsChartTitle')?.innerText,
    selected:Object.fromEntries([...document.querySelectorAll('.TrendsFilterGroup')].map(e=>[e.innerText.split(':')[0].trim(),e.querySelector('button.active')?.innerText])),
    empty:document.body.innerText.includes('No data available')
  }));
  const {title,selected:s}=state;
  console.log('Trends group',group,title,JSON.stringify(s));
  if(!title?.toLowerCase().includes(group.toLowerCase())||s.View!=='Bump Chart'||s.Show!=='All'||
    (tab==='Items'&&s.Type!==group)||(tab==='Traits'&&s.Type!=='All')||
    (tab==='Units'&&[s.Stars,s.Items,s.Cost].some(v=>v!=='All')))throw Error('Unverified trends filters');
  return state;
}
async function layout(){
  return page.evaluate(()=>{
    const chart=document.querySelector('svg.bump-chart-svg');
    if(!chart)return null;
    const columns=Array.from(chart.querySelectorAll('.bump-day-label'),el=>({x:Number(el.getAttribute('x')),label:el.textContent.trim(),mark:el.parentElement.querySelector('.bump-patch-label')?.textContent.trim()??''}));
    const nodes=Array.from(chart.querySelectorAll('g.bump-node'),(g,index)=>{
      const circle=g.querySelector('circle'),img=g.querySelector('image');
      const x=Number(circle.getAttribute('cx')),y=Number(circle.getAttribute('cy'));
      const label=columns.find(d=>Math.abs(d.x-x)<0.1)?.label;
      return {index,label,x,y,icon:img?.getAttribute('href')?.split('/').at(-1),clip:img?.getAttribute('clip-path')};
    });
    return {columns,nodes};
  });
}
async function readPoint(node) {
  for(let attempt=0;attempt<2;attempt++){
    // Clear the preceding tooltip even when adjacent days share a portrait.
    await page.mouse.move(4,4);
    const pos=await page.evaluate(({index,clip,attempt})=>{
      const image=document.querySelectorAll('svg.bump-chart-svg g.bump-node')[index]?.querySelector('image');
      if(!image||image.getAttribute('clip-path')!==clip)throw Error('Chart changed during read');
      let r=image.getBoundingClientRect();
      if(attempt||r.top<175||r.bottom>innerHeight-210){
        image.scrollIntoView({block:'center',behavior:'instant'});
        r=image.getBoundingClientRect();
      }
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    },{...node,attempt});
    await page.mouse.move(pos.x,pos.y);
    for(let pass=0;pass<4;pass++){
      const point=await page.evaluate(({index,icon})=>{
        const node=document.querySelectorAll('svg.bump-chart-svg g.bump-node')[index];
        if(!node?.matches(':hover'))return null;
        const tooltip=document.querySelector('.TrendsPointTooltipInner');
        const img=tooltip?.querySelector('img.TrendsPointTooltipImg')?.src.split('/').at(-1);
        if(!img||img!==icon)return null;
        const name=tooltip.querySelector('.TrendsPointTooltipName').innerText.trim();
        const values=Object.fromEntries(Array.from(tooltip.querySelectorAll('.TrendsPointTooltipRow'),row=>[
          row.querySelector('.TrendsPointTooltipLabel').innerText.replace(/:\s*$/,'').trim(),
          row.querySelector('.TrendsPointTooltipValue').innerText.trim()]));
        return {name,icon,values};
      },node);
      if(point)return {...parsePoint(point),entity:chartIdentity(node.clip,patch)};
      if(pass<3)await page.waitForTimeout(45);
    }
  }
  throw Error('No matching visible tooltip '+JSON.stringify(node)+' '+await page.locator('.TrendsPointTooltipInner').first().evaluate(e=>e.outerHTML.slice(0,340),null,{timeout:200}).catch(()=>'-'));
}
async function collect(group){
  const {title,selected,empty}=await select(group);
  const before=await layout();
  if(!before?.nodes.length&&empty&&group==='Trait Item'){
    for(const label of labels)days[label][group]={patch,label,title,selected,total:0,points:[],missing:[],availability:'No data available'};
    return;
  }
  if(!before?.nodes.length||before.nodes.some(n=>!n.label))throw Error('Chart layout unavailable '+JSON.stringify(before?.columns));
  const {metadata:{patch:base,b_patch_version:suffix}}=patchAtStart;
  const nodes=before.nodes.filter(node=>labels.includes(node.label)).sort((a,b)=>a.y-b.y||a.x-b.x);
  for(const label of labels){
    const cols=before.columns.filter(c=>c.label===label);
    const set=nodes.filter(n=>n.label===label);
    if(cols.length!==1||![suffix,patch].includes(cols[0].mark)||!set.length||
      new Set(set.map(n=>n.y)).size!==set.length||set.some(n=>!n.icon||!n.clip?.endsWith('|'+base+'|'+suffix+')')))
      throw Error('Ambiguous chart date or patch '+label+JSON.stringify([before.columns,set.slice(0,1)]));
    days[label][group]={patch,label,title,selected,columns:before.columns,total:set.length,points:[],missing:[]};
  }
  console.log('Trends reading',group,nodes.length,JSON.stringify(nodes[0]));
  for(const node of nodes)days[node.label][group].points.push(await readPoint(node));
  await page.mouse.move(4,4);
  if((await filters()).join('/')!=='Ranked/Emerald+'||digest(before)!==digest(await layout()))throw Error('Chart scope changed');
  for(const label of labels)if(!checkGroup(days[label][group]))throw Error('Chart incomplete');
  console.log('Trends verified',group,nodes.length);
}

try{
  await load();
  for(const group of groups)await collect(group);
  const patchAtFinish=await fetchPatchEvidence(scope);
  assertSamePatchEvidence(patchAtStart,patchAtFinish);
  for(const date of targets){
    const dayLabel=titleDate(date),charts=days[dayLabel];
    const record={version:1,source,patch,queue,rank,date,dayLabel,cycleDate:cycle.date,
      startedAt:started.toISOString(),finishedAt:new Date().toISOString(),patchAtStart,patchAtFinish,
      boundary:'Source chart label only. The source does not certify the time zone or a final daily cutoff.',
      publicationStatus:'archive-only',additive:false,fullPatchEligible:false,charts,chartsSHA256:digest(charts)};
    console.log('Daily archived',JSON.stringify(await saveDay(record)));
  }
}finally{await browser.close();}
