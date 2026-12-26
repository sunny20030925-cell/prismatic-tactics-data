import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseStatRow, validateHeader, mergeObservedRows, sourceImageId, validateItemCategories} from '../units-items.mjs';

const requirements = JSON.parse(readFileSync(new URL('../requirements.json', import.meta.url), 'utf8'));
const dictionary = requirements.units.dictionary;
const icon = (id, kind = 'items') => ({src: 'https://cdn.metatft.com/file/metatft/' + kind + '/' + id.toLowerCase() + '.png', alt: '', classes: 'AugmentStatTopUnit'});
// The numerical example is a retained attended observation, used only as a
// parser regression fixture. Tests never submit it as a fresh capture.
const rakan = () => ({index: 0, primary: {...icon('DA_Rakan19', 'champions'), classes: 'TableItemImg'}, tier: 'S', avg: '2.14',
  win: '41.6%', games: '117,191 ', pick: '4.0%',
  links: ['DA_ThiefsGloves', 'DA_Morellonomicon', 'DA_AdaptiveHelm', 'DA_ProtectorsVow', 'DA_VoidStaff'].map(id => icon(id))});

test('the five observed item categories keep Emblem and Trait Item separate and inactive',()=>{
  const chips=['Normal Item','Artifact Item','Radiant Item','Emblem','Trait Item'].map(label=>({label,classes:'StatOptionChip ItemTypeChip'}));
  assert.doesNotThrow(()=>validateItemCategories(chips));
  assert.throws(()=>validateItemCategories(chips.slice(0,4)),{code:'TABLE_CATEGORIES_CHANGED'});
  assert.throws(()=>validateItemCategories([...chips.slice(0,3),{label:'Emblem/Trait Item',classes:'StatOptionChip ItemTypeChip'}]),{code:'TABLE_CATEGORIES_CHANGED'});
  assert.throws(()=>validateItemCategories([...chips,{label:'Unknown Item',classes:'StatOptionChip ItemTypeChip'}]),{code:'TABLE_CATEGORIES_CHANGED'});
  assert.throws(()=>validateItemCategories(chips.map((chip,i)=>i===4?{...chip,classes:chip.classes+' active'}:chip)),{code:'TABLE_CATEGORY_FILTERED'});
});

test('unit parsing preserves the five source-ordered items and real page denominator', () => {
  const parsed = parseStatRow(rakan(), 'units', dictionary, 2910488);
  assert.deepEqual(parsed.row, ['DA_Rakan19', 'S', 2.14, 41.6, 117191, 4,
    ['DA_ThiefsGloves', 'DA_Morellonomicon', 'DA_AdaptiveHelm', 'DA_ProtectorsVow', 'DA_VoidStaff']]);
  assert.equal(parsed.sourceId, 'da_rakan19');
});

test('the known artifact border is excluded without removing a real item', () => {
  const row = rakan();
  row.links.splice(2, 0, {src: 'https://cdn.metatft.com/file/metatft/itemframes/t_item_frame_artifact.png', alt: '', classes: 'AugmentStatTopUnit ItemFrameOverlay'});
  assert.equal(parseStatRow(row, 'units', dictionary, 2910488).row[6].length, 5);
  row.links[2].alt = 'New actual item';
  assert.throws(() => parseStatRow(row, 'units', dictionary, 2910488), {code: 'TABLE_DECORATION_CHANGED'});
});

test('unknown source IDs and duplicate associations never guess a known name', () => {
  const row = rakan();
  row.primary.src = icon('DA_UnreviewedRakan19', 'champions').src;
  assert.throws(() => parseStatRow(row, 'units', dictionary, 2910488), {code: 'TABLE_IDENTITY_REVIEW_REQUIRED'});
  const duplicate = rakan();
  duplicate.links[1] = duplicate.links[0];
  assert.throws(() => parseStatRow(duplicate, 'units', dictionary, 2910488), {code: 'TABLE_DUPLICATE_LINK'});
});

test('a missing or mismatched percentage cannot be filled from old data', () => {
  const row = rakan();
  row.pick = '5.0%';
  assert.throws(() => parseStatRow(row, 'units', dictionary, 2910488), {code: 'TABLE_DENOMINATOR_MISMATCH'});
  row.pick = '4.0%'; row.win = '';
  assert.throws(() => parseStatRow(row, 'units', dictionary, 2910488), {code: 'TABLE_VALUE_INVALID'});
  row.win = '41.6%'; row.games = '117k';
  assert.throws(() => parseStatRow(row, 'units', dictionary, 2910488), {code: 'TABLE_VALUE_INVALID'});
});

test('short special-item holder lists are preserved instead of padding to five', () => {
  const row = {primary: {...icon('DA_Bard19_UniqueItem'), classes: 'TableItemImg'}, tier: 'D', avg: '4.90', win: '8.1%',
    games: '100', pick: '1.0%', links: [icon('DA_Bard19', 'champions')]};
  const result = parseStatRow(row, 'items', dictionary, 10000).row;
  assert.equal(result.kind, 'special');
  assert.deepEqual(result.holders, ['DA_Bard19']);
  assert.equal(result.base, null);
});

test('radiant base mapping is from the identity dictionary, not a name heuristic', () => {
  const row = {primary: {...icon('da_crownguardradiant'), classes: 'TableItemImg'}, tier: 'D', avg: '4.95', win: '8.5%',
    games: '5516', pick: '0.2%', links: ['DA_Thresh19', 'DA_Annie19', 'DA_Yorick19', 'DA_Zac19', 'DA_Garen19'].map(id => icon(id, 'champions'))};
  const result = parseStatRow(row, 'items', dictionary, 2911720).row;
  assert.equal(result.kind, 'radiant');
  assert.equal(result.base, 'DA_Crownguard');
  assert.equal(result.id, 'da_crownguardradiant');
});

test('one complete source count does not excuse missing or conflicting rows', () => {
  const observed = new Map();
  const sample = {count: 94, rows: [rakan()]};
  mergeObservedRows(observed, sample, 'units', dictionary, 2910488, 94);
  assert.equal(observed.size, 1);
  mergeObservedRows(observed, sample, 'units', dictionary, 2910488, 94);
  assert.equal(observed.size, 1);
  const changed = structuredClone(sample); changed.rows[0].avg = '2.15';
  assert.throws(() => mergeObservedRows(observed, changed, 'units', dictionary, 2910488, 94), {code: 'TABLE_SOURCE_CHANGED'});
  assert.throws(() => mergeObservedRows(observed, {...sample, count: 93}, 'units', dictionary, 2910488, 94), {code: 'TABLE_SOURCE_CHANGED'});
});

test('table scope validates the actual four filters and actual column schema', () => {
  const scope = {queue: 'Ranked', patch: '19.1c', window: 'Last 7 Days', rank: 'Emerald+'};
  const header = {columns: ['Item', 'Tier', 'Avg Place', 'Place Change\nEstimated', 'Win Rate', 'Frequency', 'Popular Units'],
    filters: ['Ranked', '19.1c', 'Last 7 Days', 'Emerald +'], denominator: 2911720, count: 146};
  assert.doesNotThrow(() => validateHeader(header, 'items', scope));
  const changed = structuredClone(header); changed.filters[3] = 'Diamond+';
  assert.throws(() => validateHeader(changed, 'items', scope), {code: 'TABLE_SCOPE_CHANGED'});
  changed.filters = header.filters; changed.columns.splice(3, 1);
  assert.throws(() => validateHeader(changed, 'items', scope), {code: 'TABLE_STRUCTURE_CHANGED'});
});

test('image keys use exact displayed filenames, never a broad champion-name match', () => {
  assert.equal(sourceImageId('https://cdn.metatft.com/file/metatft/champions/DA_Rakan19.png?size=32'), 'da_rakan19');
  assert.throws(() => sourceImageId('data:image/svg+xml,placeholder'), {code: 'TABLE_IMAGE_UNREVIEWED'});
});

test('only reviewed low-volume specials may record a persistent placeholder rather than guessed holders',()=>{
  const row={primary:{...icon('da_zekesherald'),classes:'TableItemImg'},tier:'C',avg:'4.53',win:'13.3%',
    games:'30',pick:'0.0%',links:[],holderPlaceholder:true};
  const parsed=parseStatRow(row,'items',dictionary,7580488).row;
  assert.deepEqual(parsed.holders,[]);assert.equal(parsed.holderStatus,'not-rendered');
  assert.throws(()=>parseStatRow({...row,holderPlaceholder:false},'items',dictionary,7580488),{code:'TABLE_ROW_INCOMPLETE'});
  assert.throws(()=>parseStatRow({...row,primary:{...icon('DA_AdaptiveHelm'),classes:'TableItemImg'}},'items',dictionary,7580488),
    {code:'TABLE_ROW_INCOMPLETE'});
});
