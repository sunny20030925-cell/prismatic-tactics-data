import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {collectComps} from './comps.mjs';
import {collectUnits, collectItems} from './units-items.mjs';
import {collectAugments} from './augments.mjs';
import {readDateMenu, selectScope} from './filters.mjs';
import {saveCapture} from './bundle.mjs';
import {fetchPatchEvidence, assertSamePatchEvidence, chooseSharedWindow} from './coverage.mjs';

const scope = JSON.parse(await readFile(new URL('./scope.json', import.meta.url), 'utf8'));
const requirements = JSON.parse(await readFile(new URL('./requirements.json', import.meta.url), 'utf8'));
scope.retrievedDate = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei'}).format(new Date());
if (scope.queue !== 'Ranked' || scope.rank !== 'Emerald+' || scope.timezone !== 'Asia/Taipei') throw Error('Unexpected reviewed scope');
for (const kind of ['comps', 'paths', 'units', 'items', 'augments']) {
  if (requirements[kind]?.supported_patch !== scope.patch) throw Error('The reviewed identity dictionary does not support the requested patch: ' + kind);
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
  scope.window=chooseSharedWindow(scope,menus,new Date(),priorStart);
  evidence.dateSelection={menus,priorStart,selected:scope.window};
  async function open(kind) {
    if(kind!=='comps')await navigate(kind);
    if(kind!=='augments')evidence.coverage[kind]=await selectScope(page,scope,{compPopulation:true,expectedPopulation:evidence.comps?.header?.denominator??null});
  }
  await open('comps');
  const comps = await collectComps(page, {...scope, pathDictionary:requirements.paths.dictionary});
  evidence.comps = comps.evidence;
  await open('units');
  const units = await collectUnits(page, {...scope, dictionary: requirements.units.dictionary});
  evidence.units = units.evidence;
  await open('items');
  const items = await collectItems(page, {...scope, dictionary: requirements.items.dictionary});
  evidence.items = items.evidence;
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
const complete = await saveCapture(input, resolve('data/current.json'));
console.log(JSON.stringify({capturedDate: complete.capturedDate, patch: complete.patch, counts: complete.independentCounts,
  sha256: complete.sha256, status: complete.publicationStatus}));
