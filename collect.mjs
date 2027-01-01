import {members} from './ranks.mjs';
import {persistRank,existingRank} from './rank-save.mjs';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {collectComps} from './comps.mjs';
import {collectUnits, collectItems} from './units-items.mjs';
import {collectAugments} from './augments.mjs';
import {readDateMenu, selectScope, readPageSample} from './filters.mjs';
import {persistCycle} from './archive.mjs';
import {fetchPatchEvidence, assertSamePatchEvidence, sharedWindow} from './coverage.mjs';

const scope = JSON.parse(await readFile(new URL('./scope.json', import.meta.url), 'utf8'));
const requirements = JSON.parse(await readFile(new URL('./requirements.json', import.meta.url), 'utf8'));
scope.retrievedDate = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei'}).format(new Date());
const requested=process.env.TFT_RANK;
if(requested){scope.rank=requested; scope.rankMembers=members(requested);}
if (scope.queue !== 'Ranked' || scope.timezone !== 'Asia/Taipei') throw Error('Unexpected reviewed scope');
for (const kind of ['comps', 'paths', 'units', 'items', 'augments']) {
  if (requirements[kind]?.supported_patch !== scope.patch) throw Error('The reviewed identity dictionary does not support the requested patch: ' + kind);
}
if(requested&&await existingRank(scope,process.env.TFT_BATCH,requested)){
  console.log('Already verified on current checkout. No new capture or write.',requested,process.env.TFT_BATCH);
  process.exit(0);
}
const start = Date.now();
scope.patchEvidence = await fetchPatchEvidence(scope);
let priorStart=null;
try {
  const previous=JSON.parse(await readFile(new URL('./data/current.json',import.meta.url),'utf8'));
  if(previous.patch===scope.patch){
    const {patchAtFinish,dateSelection}=previous.evidence;
    const earlier=dateSelection?.priorStart;
    priorStart=earlier && Date.parse(earlier)<Date.parse(patchAtFinish.startedAt) ? earlier : patchAtFinish.startedAt;
  }
} catch(error) { if(error.code!=='ENOENT')throw error; }
const browser = await chromium.launch({headless: true});
const evidence = {coverage: {}, patchAtStart: scope.patchEvidence};
let input;
try {
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}, locale: 'en-US', timezoneId: 'Asia/Taipei'});
  context.setDefaultTimeout(20000);
  const page = await context.newPage();
  async function navigate(kind) {
    const response = await page.goto('https://www.metatft.com/' + kind, {waitUntil: 'domcontentloaded'});
    if (!response?.ok()) throw Error('Source returned HTTP ' + response?.status() + ' for ' + kind);
    const text = await page.locator('body').innerText();
    if (/verify (that )?you are human|access denied|automated (requests|traffic).*blocked/i.test(text)) throw Error('Source requires manual access verification; no retry or bypass');
  }
  const menus={};
  for(const kind of ['units','items','comps']){
    await navigate(kind);
    menus[kind]=await readDateMenu(page,scope);
  }
  console.log(JSON.stringify({patch:scope.patch,startedAt:scope.patchEvidence.startedAt,priorStart,visibleDateOptions:menus}));
  scope.window=requested?'Last 7 Days':sharedWindow(menus);
  if(!Object.values(menus).every(opts=>opts.includes(scope.window)))throw Error('No common requested window');
  evidence.ranks={};
  evidence.dateSelection={menus,priorStart,selected:scope.window};
  const before={};
  async function open(kind) {
    if(kind!=='comps')await navigate(kind);
    if(kind!=='augments')evidence.coverage[kind]=await selectScope(page,scope,{compPopulation:true,expectedPopulation:requested?null:(evidence.comps?.header?.denominator??null)});
    if(kind!=='augments')evidence.ranks[kind]={caption:scope.rankLabel,checked:scope.checkedMembers};
    if(requested&&kind!=='augments')before[kind]=await readPageSample(page,scope);
  }
  async function confirm(kind,raw) {
    if(!requested)return;
    const after=await readPageSample(page,scope);
    raw.pageSample={kind,additive:false,before:before[kind],after};
    console.log('Independent sample',kind,scope.rank,before[kind].denominator,raw.compsAnalyzed,after.denominator);
    if(before[kind].denominator!==raw.compsAnalyzed||after.denominator!==raw.compsAnalyzed)throw Error('Population changed on '+kind);
  }
  await open('comps');
  const comps = await collectComps(page, {...scope, pathDictionary:requirements.paths.dictionary});
  evidence.comps = comps.evidence;
  await confirm('comps',comps.comps);
  await open('units');
  const units = await collectUnits(page, {...scope, dictionary: requirements.units.dictionary});
  evidence.units = units.evidence;
  await confirm('units',units.raw);
  await open('items');
  const items = await collectItems(page, {...scope, dictionary: requirements.items.dictionary});
  evidence.items = items.evidence;
  await confirm('items',items.raw);
  await open('augments');
  const augments = await collectAugments(page, scope, requirements.augments);
  evidence.augments = augments.evidence;
  evidence.patchAtFinish = await fetchPatchEvidence(scope);
  assertSamePatchEvidence(evidence.patchAtStart, evidence.patchAtFinish);
  input = {sources: {comps: comps.comps, paths: comps.paths, units: units.raw, items: items.raw, augments: augments.raw},
    counts: {comps: comps.observed_count, units: units.observed_count, items: items.observed_count, augments: augments.observed_count},
    evidence, scope, startedAt: new Date(start).toISOString(), finishedAt: new Date().toISOString()};
} finally {
  await browser.close();
}
console.log(JSON.stringify(requested?await persistRank(input,process.env.TFT_BATCH):await persistCycle(input)));
