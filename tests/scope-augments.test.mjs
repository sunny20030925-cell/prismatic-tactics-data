import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyPatchCoverage, assertCurrentPatch, parsePatchEvidence, fetchPatchEvidence, assertSamePatchEvidence, PATCH_SOURCE_URL} from '../coverage.mjs';
import {isDue} from '../cadence.mjs';
import {isReviewedInitialScopeReady} from '../filters.mjs';
import {readRarity, validateRows, assertSameRows, identityCheckFromTooltip, collectAugments} from '../augments.mjs';

const req = JSON.parse(readFileSync(new URL('../requirements.json', import.meta.url), 'utf8')).augments;
const silver = {fill: 'linear-gradient(#AABACE, #9FB4CE, #6886A5)', glow: '#477DCB'};
const gold = {fill: 'linear-gradient(#DEBA31, #E7BA1E, #D69C31)', glow: '#A18E21'};
const prismatic = {fill: 'url("https://cdn.metatft.com/file/metatft/augments/tiers/tier3.png")', glow: '#6838FF'};
const patchMetadata = () => ({patch:'19.1',b_patch_version:'c',start:'2026-12-09T04:01:30.447Z'});
const observedAt = '2026-12-15T00:00:00.000Z';
const patchEvidence = () => parsePatchEvidence(patchMetadata(),{patch:'19.1c'},observedAt);

test('a visible full-patch label passes only under its exact actual window', () => {
  assert.equal(verifyPatchCoverage({patch: '19.1c', window: 'Full Patch',patchEvidence:patchEvidence()}, 'Full Patch',{at:observedAt}).method, 'visible-full-patch-filter');
  assert.throws(() => verifyPatchCoverage({patch: '19.1c', window: 'Full Patch'}, 'Last 7 Days'), {code: 'WINDOW_SCOPE_CHANGED'});
});

test('exact public small-patch start proves a current seven-day capture conservatively', () => {
  const scope = {patch:'19.1c',window:'Last 7 Days',patchEvidence:patchEvidence()};
  const proof = verifyPatchCoverage(scope,'Last 7 Days',{at:observedAt});
  assert.equal(proof.method,'exact-patch-start-with-conservative-day-bound');
  assert.equal(proof.rollingLowerBound,'2026-12-08T00:00:00.000Z');
  assert.equal(proof.latestCalendarLowerBound,'2026-12-09T00:00:00.000Z');
  assert.equal(proof.conservativeLowerBound,proof.latestCalendarLowerBound);
  assert.equal(proof.marginMs,14_490_447);
  // On the next scheduled date this same patch is too old for any observed filter.
  assert.throws(()=>verifyPatchCoverage(scope,'Last 7 Days',{at:'2026-12-17T04:30:00Z'}),{code:'WINDOW_COVERAGE_INSUFFICIENT'});
});

test('rolling-day inclusion alone cannot bypass the narrower calendar-day boundary', () => {
  const scope = {patch:'19.1c',window:'Last 7 Days',patchEvidence:patchEvidence()};
  assert.doesNotThrow(()=>verifyPatchCoverage(scope,scope.window,{at:'2026-12-15T04:01:30.447Z'}));
  assert.throws(()=>verifyPatchCoverage(scope,scope.window,{at:'2026-12-15T04:01:30.448Z'}),{code:'WINDOW_COVERAGE_INSUFFICIENT'});
  assert.throws(()=>verifyPatchCoverage(scope,scope.window,{observedPatch:'19.2',at:observedAt}),{code:'CURRENT_PATCH_REVIEW_REQUIRED'});
});

test('metadata cannot substitute an announcement, impossible date, future start or different patch', () => {
  const scope={patch:'19.1c'};
  assert.throws(()=>parsePatchEvidence({...patchMetadata(),start:'2026-12-09'},scope,observedAt),{code:'PATCH_START_UNVERIFIED'});
  assert.throws(()=>parsePatchEvidence({...patchMetadata(),start:'2026-02-30T00:00:00Z'},scope,observedAt),{code:'PATCH_START_UNVERIFIED'});
  assert.throws(()=>parsePatchEvidence({...patchMetadata(),start:'2026-12-16T00:00:00Z'},scope,observedAt),{code:'PATCH_START_UNVERIFIED'});
  assert.throws(()=>parsePatchEvidence({...patchMetadata(),b_patch_version:'d'},scope,observedAt),{code:'CURRENT_PATCH_REVIEW_REQUIRED'});
  assert.throws(()=>parsePatchEvidence({patch:'19.1',start:patchMetadata().start},scope,observedAt),{code:'PATCH_METADATA_INVALID'});
  assert.throws(()=>assertSamePatchEvidence(patchEvidence(),{...patchEvidence(),startedAt:'2026-12-09T04:01:31.447Z'}),{code:'PATCH_CHANGED_DURING_CAPTURE'});
});

test('public patch acquisition uses one fixed anonymous request and stops on refusal',async()=>{
  const calls=[];
  const fetchImpl=async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(patchMetadata()),{headers:{'content-type':'application/json'}});};
  const result=await fetchPatchEvidence({patch:'19.1c'},{fetchImpl,clock:()=>new Date(observedAt)});
  assert.equal(result.patch,'19.1c');assert.equal(calls.length,1);assert.equal(calls[0].url,PATCH_SOURCE_URL);
  assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.headers,undefined);
  let denied=0;
  await assert.rejects(fetchPatchEvidence({patch:'19.1c'},{fetchImpl:async()=>{denied++;return new Response('Forbidden',{status:403});}}),{code:'PATCH_METADATA_UNAVAILABLE'});
  assert.equal(denied,1);
  await assert.rejects(fetchPatchEvidence({patch:'19.1c'},{fetchImpl:async()=>new Response(' '.repeat(16_385),{headers:{'content-type':'application/json'}})}),{code:'PATCH_METADATA_INVALID'});
});

test('an announcement date cannot prove the semantics of Last 7 Days', () => {
  assert.throws(() => verifyPatchCoverage({patch: '19.1c', window: 'Last 7 Days', patchStartedAt: '2026-12-15T00:00:00Z'}, 'Last 7 Days'),
    {code: 'WINDOW_COVERAGE_UNVERIFIED'});
});

test('a new default patch requires review instead of silently selecting the old patch', () => {
  assert.doesNotThrow(() => assertCurrentPatch({patch: '19.1c'}, '19.1c'));
  assert.throws(() => assertCurrentPatch({patch: '19.1c'}, '19.2'), {code: 'CURRENT_PATCH_REVIEW_REQUIRED'});
});

test('the live Current Patch loading label needs resolved visible version evidence',()=>{
  const scope={patch:'19.1c'};
  assert.equal(isReviewedInitialScopeReady(scope,['Ranked','Current Patch','Last 7 Days','Emerald+']),false);
  assert.equal(isReviewedInitialScopeReady(scope,['Ranked','19.1c','Last 7 Days','Emerald+']),true);
  assert.throws(()=>isReviewedInitialScopeReady(scope,['Ranked','19.2','Last 7 Days','Emerald+']),{code:'CURRENT_PATCH_REVIEW_REQUIRED'});
  assert.throws(()=>isReviewedInitialScopeReady(scope,['Ranked','Current Patch','Last 7 Days']),/structure changed/);
});

test('the three-day cadence survives month boundaries and uses Taipei dates', () => {
  const scope = {timezone: 'Asia/Taipei', anchorDate: '2026-12-14', intervalDays: 3};
  assert.equal(isDue(scope, 'schedule', new Date('2026-12-16T16:00:00Z')), true); // Taipei Dec 17.
  assert.equal(isDue(scope, 'schedule', new Date('2026-12-16T15:59:59Z')), false);
  assert.equal(isDue(scope, 'schedule', new Date('2026-12-31T16:00:00Z')), true); // Jan 1 is +18 days.
  assert.equal(isDue(scope, 'schedule', new Date('2027-01-01T16:00:00Z')), false);
  assert.equal(isDue(scope, 'workflow_dispatch', new Date('2027-01-02T00:00:00Z')), true);
  assert.equal(isDue(scope, 'push', new Date('2026-12-15T00:00:00Z')), true);
  assert.throws(() => isDue(scope, 'pull_request', new Date('2026-12-15T00:00:00Z')));
  assert.throws(() => isDue({...scope, anchorDate: '2026-02-30'}, 'schedule'));
  assert.throws(() => isDue({...scope, intervalDays: 0}, 'schedule'));
});

test('rarity uses the displayed tier frame and rejects unreviewed frame styles', () => {
  assert.equal(readRarity(silver, 'silver'), '銀');
  assert.equal(readRarity(gold, 'gold'), '金');
  assert.equal(readRarity(prismatic, 'prismatic'), '彩');
  assert.throws(() => readRarity({...gold, glow: '#FFFFFF'}, 'changed'), {code: 'AUGMENT_RARITY_REVIEW_REQUIRED'});
});

test('independent augment counts and source identities must agree across views', () => {
  const observed = [{originalSourceId: 'DA_ThreeFourTime', label: '3/4 Time', alt: '3/4 Time', tier: 'A', frame: silver, elementId: 'x'}];
  const parsed = validateRows(observed, 1, 'fixture');
  assert.throws(() => validateRows(observed, 2, 'fixture'), {code: 'AUGMENT_INCOMPLETE'});
  assert.throws(() => validateRows([...observed, {...observed[0], originalSourceId: 'da_threefourtime'}], 2, 'fixture'), {code: 'AUGMENT_DUPLICATE_SOURCE_ID'});
  assert.throws(() => assertSameRows(parsed, [{...parsed[0], tier: 'S'}], 'between views'), {code: 'AUGMENT_SOURCE_CHANGED'});
});

test('alias identity requires the full freshly supplied effect, not only its repeated name', () => {
  const alias = req.dictionary.sourceAliases.find(a => a.sourceId === 'da_vipaccessii');
  const row = {sourceId: alias.sourceId, name: alias.name, rarity: alias.rarity};
  const result = identityCheckFromTooltip(row, alias, alias.name + '\n' + alias.effect);
  assert.equal(result.sourceId, 'da_vipaccessii');
  assert.equal(result.effect, alias.effect);
  assert.throws(() => identityCheckFromTooltip(row, alias, alias.name + '\nGain a random Prismatic Augment, but lose 12 gold.'), {code: 'AUGMENT_IDENTITY_REVIEW_REQUIRED'});
  assert.throws(() => identityCheckFromTooltip(row, alias, alias.name), {code: 'AUGMENT_IDENTITY_REVIEW_REQUIRED'});
});

test('reviewed dictionaries are reusable; each live capture still needs today’s date', async () => {
  const dictionary = structuredClone(req);
  dictionary.capture_date = '2000-01-01';
  dictionary.requirements[0].raw_template.retrievedDate = '2000-01-01';
  dictionary.dictionary.aliasReview.observedAt = '2000-01-01';
  const currentDate = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei'}).format(new Date());
  const sentinel = new Error('Live browser boundary reached');
  const page = {url: () => 'https://www.metatft.com/augments', locator() {throw sentinel;}};
  await assert.rejects(collectAugments(page, {patch: dictionary.supported_patch, timezone: 'Asia/Taipei', retrievedDate: currentDate}, dictionary), e => e === sentinel);
  await assert.rejects(collectAugments(page, {patch: dictionary.supported_patch, timezone: 'Asia/Taipei', retrievedDate: '2000-01-01'}, dictionary), {code: 'AUGMENT_STALE_CAPTURE_DATE'});
});

test('the candidate workflow excludes chargeable private runners and storage features', () => {
  const workflow = readFileSync(new URL('../.github/workflows/refresh.yml', import.meta.url), 'utf8');
  assert.match(workflow, /if: github\.event\.repository\.private == false/);
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  assert.doesNotMatch(workflow, /actions\/(?:upload-artifact|cache)|larger-runner|self-hosted|\bTinyFish\b|OPENAI_API_KEY/);
  assert.match(workflow, /timeout-minutes: 20/);
  assert.match(workflow, /npm test[\s\S]*npm run collect/);
  assert.match(workflow, /cron: '30 4 \* \* \*'/);
  assert.doesNotMatch(workflow, /pull_request_target|\bsecrets\./);
});
