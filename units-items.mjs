import {sameMembers} from './ranks.mjs';
/**
 * Capture the public unit/item tables, including their lazy-loaded rows.
 * Selectors and column labels were read from the rendered tables on 2026-12-15.
 * This module reads no application state, network response, or private endpoint.
 */
const TIMEZONE = 'Asia/Taipei';
const HEADERS = {
  units: ['Unit', 'Tier', 'Avg Place', 'Win Rate', 'Frequency', 'Popular Items'],
  items: ['Item', 'Tier', 'Avg Place', 'Place Change Estimated', 'Win Rate', 'Frequency', 'Popular Units'],
};
const ITEM_KINDS = new Set(['component', 'item', 'artifact', 'radiant', 'emblem', 'special']);
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const taipeiDate = date => new Intl.DateTimeFormat('sv-SE', {timeZone: TIMEZONE}).format(date);
const taipeiTimestamp = date => new Date(date.getTime() + 28_800_000).toISOString().replace('Z', '+08:00');

function ensure(condition, code, message) {
  if (!condition) throw Object.assign(new Error(message), {code});
}

export function sourceImageId(src) {
  ensure(typeof src === 'string' && src, 'TABLE_IMAGE_MISSING', 'A displayed source icon has no URL.');
  const path = new URL(src, 'https://www.metatft.com').pathname;
  const file = path.split('/').at(-1);
  ensure(/\.png$/i.test(file), 'TABLE_IMAGE_UNREVIEWED', 'Unreviewed source icon extension: ' + path);
  const id = file.replace(/\.png$/i, '').toLowerCase();
  ensure(/^[a-z0-9_+]+$/.test(id), 'TABLE_IMAGE_UNREVIEWED', 'Unreviewed source image identifier: ' + id);
  return id;
}

function dictionaryMap(rows, label) {
  ensure(Array.isArray(rows) && rows.length, 'TABLE_DICTIONARY_MISSING', 'Missing reviewed ' + label + ' identity dictionary.');
  const map = new Map();
  for (const row of rows) {
    ensure(typeof row.id === 'string' && row.id && !map.has(row.id.toLowerCase()), 'TABLE_DICTIONARY_AMBIGUOUS', 'Duplicate or missing ' + label + ' identity.');
    map.set(row.id.toLowerCase(), row);
  }
  return map;
}

function numeric(value, {percent = false, integer = false, min, max, field}) {
  const str = clean(value);
  const pattern = percent ? /^\d+(?:\.\d+)?%$/ : integer ? /^(?:\d{1,3}(?:,\d{3})+|\d+)$/ : /^-?\d+(?:\.\d+)?$/;
  ensure(pattern.test(str), 'TABLE_VALUE_INVALID', 'Missing or ambiguous visible ' + field + ': ' + str);
  const result = Number(str.replaceAll(',', '').replace(/%$/, ''));
  ensure(Number.isFinite(result) && (!integer || Number.isSafeInteger(result)) && result >= min && result <= max,
    'TABLE_VALUE_INVALID', 'Out-of-range visible ' + field + ': ' + str);
  return result;
}

/** Pure boundary: no statistics are obtained from the identity dictionary. */
export function parseStatRow(observed, kind, dictionary, denominator) {
  ensure(Object.hasOwn(HEADERS, kind), 'TABLE_KIND_INVALID', 'Unsupported table kind.');
  ensure(Number.isSafeInteger(denominator) && denominator > 0, 'TABLE_DENOMINATOR_MISSING', 'Missing current-page sample denominator.');
  ensure(observed && observed.primary && Array.isArray(observed.links), 'TABLE_ROW_INCOMPLETE', 'Incomplete rendered table row.');
  const units = dictionaryMap(dictionary?.units, 'unit');
  const items = dictionaryMap(dictionary?.items, 'item');
  const mainMap = kind === 'units' ? units : items;
  const relatedMap = kind === 'units' ? items : units;
  const sourceId = sourceImageId(observed.primary.src);
  const entry = mainMap.get(sourceId);
  ensure(entry, 'TABLE_IDENTITY_REVIEW_REQUIRED', 'Unreviewed ' + kind + ' source identity: ' + sourceId);
  ensure(!observed.primary.classes?.split(/\s+/).includes('ItemFrameOverlay'), 'TABLE_IMAGE_INVALID', 'An item frame is not an item identity.');
  const tier = clean(observed.tier);
  ensure(/^[SABCD]$/.test(tier), 'TABLE_GRADE_INVALID', 'Missing source tier: ' + sourceId);
  const avg = numeric(observed.avg, {min: 1, max: 8, field: 'average placement'});
  const win = numeric(observed.win, {percent: true, min: 0, max: 100, field: 'win rate'});
  const games = numeric(observed.games, {integer: true, min: 1, max: denominator, field: 'game count'});
  const pick = numeric(observed.pick, {percent: true, min: 0, max: 100, field: 'pick rate'});
  ensure(pick === Number((100 * games / denominator).toFixed(1)), 'TABLE_DENOMINATOR_MISMATCH', 'Displayed frequency does not match this page sample: ' + sourceId);
  const links = [], sourceLinks = [];
  for (const icon of observed.links) {
    // The observed artifact border is an image overlay, not a sixth item.
    if (String(icon.classes || '').split(/\s+/).includes('ItemFrameOverlay')) {
      ensure(/\/itemframes\//i.test(icon.src) && !clean(icon.alt), 'TABLE_DECORATION_CHANGED', 'A declared frame overlay now contains unreviewed content.');
      continue;
    }
    const relatedId = sourceImageId(icon.src);
    const related = relatedMap.get(relatedId);
    ensure(related, 'TABLE_IDENTITY_REVIEW_REQUIRED', 'Unreviewed related identity: ' + sourceId + ' → ' + relatedId);
    ensure(!sourceLinks.includes(relatedId), 'TABLE_DUPLICATE_LINK', 'Duplicate related identity: ' + sourceId + ' → ' + relatedId);
    sourceLinks.push(relatedId);
    links.push(related.id);
  }
  const missingHolders = kind==='items' && observed.holderPlaceholder===true &&
    entry.kind==='special' && pick===0 && observed.links.length===0 &&
    ['da_zekesherald','da_chaliceofpower','da_randuinsomen'].includes(sourceId);
  ensure((links.length > 0 || missingHolders) && links.length <= 5, 'TABLE_ROW_INCOMPLETE', 'Missing or changed popular association list: ' + sourceId);
  let row;
  if (kind === 'units') {
    row = [entry.id, tier, avg, win, games, pick, links];
  } else {
    ensure(entry.name && ITEM_KINDS.has(entry.kind) && (entry.base === null || typeof entry.base === 'string'),
      'TABLE_DICTIONARY_MISSING', 'Unreviewed item classification: ' + sourceId);
    row = {id: entry.id, name: entry.name, kind: entry.kind, base: entry.base, tier,
      avgPlace: avg, winRate: win, games, pickRate: pick, holders: links,
      ...(missingHolders ? {holderStatus:'not-rendered'} : {})};
  }
  return {row, sourceId, sourceLinks};
}

export function validateHeader(header, kind, scope) {
  ensure(JSON.stringify(header.columns.map(clean)) === JSON.stringify(HEADERS[kind]), 'TABLE_STRUCTURE_CHANGED', kind + ' columns no longer match the observed table.');
  const expected = [scope.queue, scope.patch, scope.window, scope.rankLabel||scope.rank].map(v => clean(v).replace(/\s/g, ''));
  ensure(JSON.stringify(header.filters.map(v => clean(v).replace(/\s/g, ''))) === JSON.stringify(expected), 'TABLE_SCOPE_CHANGED', kind + ' page does not have the exact requested filters.');
  ensure(Number.isSafeInteger(header.denominator) && header.denominator > 0, 'TABLE_DENOMINATOR_MISSING', kind + ' has no displayed sample denominator.');
  ensure(Number.isSafeInteger(header.count) && header.count > 0 && header.count <= 5000, 'TABLE_COUNT_MISSING', kind + ' has no usable independent DOM row count.');
}

async function readHeader(page, kind) {
  return page.evaluate(kind => {
    const text = document.body.innerText;
    return {
      denominator: Number(text.match(/Comps Analyzed:\s*([\d,]+)/)?.[1]?.replaceAll(',', '')),
      columns: Array.from(document.querySelectorAll('table thead th')).map(n => n.innerText.trim()),
      filters: Array.from(document.querySelectorAll('.StatsFilterContainer .FilterElement')).map(n => n.innerText.trim()),
      count: document.querySelectorAll('table tbody tr').length,
      search: document.getElementById(kind === 'units' ? 'unitsearch' : 'itemsearch')?.value,
      visibleAccessBlock: /verify (?:that )?you are human|access denied|unusual traffic/i.test(text),
    };
  }, kind);
}

async function clearSearchAndCheckCategories(page, kind) {
  await page.locator(kind === 'units' ? '#unitsearch' : '#itemsearch').fill('');
  if (kind === 'items') {
    const chips = await page.locator('.StatOptionChip.ItemTypeChip').evaluateAll(nodes => nodes.map(n => ({classes: n.className, label: n.querySelector('img.ItemTypeIcon')?.alt})));
    validateItemCategories(chips);
  }
}

export function validateItemCategories(chips) {
  const expected = ['Normal Item', 'Artifact Item', 'Radiant Item', 'Emblem', 'Trait Item'];
  const detail = JSON.stringify(Array.isArray(chips) ? chips.slice(0,8).map(chip => ({
    label:String(chip?.label ?? '').slice(0,120),classes:String(chip?.classes ?? '').slice(0,160)
  })) : []);
  ensure(Array.isArray(chips) && JSON.stringify(chips.map(c => c?.label).sort()) === JSON.stringify([...expected].sort()),
    'TABLE_CATEGORIES_CHANGED', 'The item category controls changed: ' + detail);
  ensure(chips.every(c => clean(c.classes) === 'StatOptionChip ItemTypeChip'), 'TABLE_CATEGORY_FILTERED',
    'An item category filter is active or changed; do not publish an incomplete all-item table: ' + detail);
}

async function readVisibleRows(page, kind, reviewed) {
  return page.evaluate(({kind,reviewed}) => {
    const sourceRows = Array.from(document.querySelectorAll('table tbody tr'));
    const root = document.scrollingElement;
    const viewport = document.documentElement.clientHeight;
    const pending = [];
    const rows = sourceRows.flatMap((node, index) => {
      const rect = node.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= viewport) return [];
      const cells = Array.from(node.querySelectorAll('td'));
      const primary = Array.from(node.querySelectorAll('img.TableItemImg')).filter(n => !n.classList.contains('ItemFrameOverlay'));
      const frequencyIndex = kind === 'units' ? 4 : 5;
      const frequency = cells[frequencyIndex]?.querySelector('.TableNumRight');
      const pick = cells[frequencyIndex]?.querySelector('.FrequencyPercent');
      const countOnly = frequency?.cloneNode(true);
      countOnly?.querySelectorAll('.FrequencyPercent').forEach(n => n.remove());
      const img = n => ({src: n.getAttribute('src'), alt: n.alt, classes: n.className});
      const holders=cells.at(-1)?.querySelector('img.AugmentStatTopUnit');
      const holderPlaceholder = !holders && kind==='items' && reviewed.includes(index) &&
        !!cells.at(-1)?.querySelector('.TableBestUnitRow .TableSkeleton');
      // Never infer a value from a placeholder. Only an explicit archive
      // gap may remain after the wait and second centered observation.
      if (cells.length !== (kind === 'units' ? 6 : 7) || primary.length !== 1 || !frequency || !pick || !cells[2]?.innerText.trim()
        || !node.querySelector('.StatTierBadge')?.innerText.trim() || !cells[kind === 'units' ? 3 : 4]?.innerText.trim()
        || !countOnly?.textContent.trim() || !pick.innerText.trim() || (!holders && !holderPlaceholder)) {
        pending.push(index);
        return [];
      }
      return [{index, holderPlaceholder, primary: img(primary[0]), tier: node.querySelector('.StatTierBadge')?.innerText,
        avg: cells[2].innerText, win: cells[kind === 'units' ? 3 : 4]?.innerText,
        games: countOnly?.textContent, pick: pick.innerText,
        links: Array.from(cells.at(-1).querySelectorAll('img.AugmentStatTopUnit')).map(img)}];
    });
    return {rows, pending, count: sourceRows.length, top: root?.scrollTop ?? 0, height: root?.scrollHeight ?? 0, viewport};
  }, {kind,reviewed});
}

/** Accumulate by independent DOM index; no gap, duplicate or conflicting overlap may pass. */
export function mergeObservedRows(observed, sample, kind, dictionary, denominator, expectedCount) {
  ensure(sample.count === expectedCount, 'TABLE_SOURCE_CHANGED', 'The independent source row count changed during capture.');
  for (const item of sample.rows) {
    ensure(Number.isSafeInteger(item.index) && item.index >= 0 && item.index < expectedCount, 'TABLE_INDEX_INVALID', 'Unverified DOM row index.');
    const parsed = parseStatRow(item, kind, dictionary, denominator);
    const existing = observed.get(item.index);
    ensure(!existing || JSON.stringify(existing) === JSON.stringify(parsed), 'TABLE_SOURCE_CHANGED', 'An overlapping source row changed during capture: ' + item.index);
    observed.set(item.index, parsed);
  }
}

async function collectStats(page, scope, kind) {
  const source = 'https://www.metatft.com/' + kind;
  const url = new URL(page.url());
  ensure(url.origin + url.pathname === source, 'TABLE_WRONG_PAGE', 'The caller must open ' + source + '.');
  ensure(scope.queue === 'Ranked' && (scope.rankMembers?sameMembers(scope.rank,scope.rankMembers):scope.rank === 'Emerald+') && scope.timezone === TIMEZONE, 'TABLE_WRONG_SCOPE', 'Expected a reviewed Ranked / Asia/Taipei scope.');
  const started = new Date();
  ensure(scope.retrievedDate === taipeiDate(started), 'TABLE_STALE_DATE', 'The capture date must be the actual Taipei date.');
  await page.locator('table tbody tr').first().waitFor({state: 'visible'});
  await clearSearchAndCheckCategories(page, kind);
  const header = await readHeader(page, kind);
  validateHeader(header, kind, scope);
  ensure(header.search === '' && !header.visibleAccessBlock, 'TABLE_SOURCE_UNAVAILABLE', 'Source is filtered or blocked.');
  const observed = new Map(), scrollPositions = [], counts = new Set();
  await page.evaluate(() => document.scrollingElement?.scrollTo({top: 0, behavior: 'instant'}));
  let bottomSince = null, pendingSince = null;
  const revisited=new Set(), reviewed=new Set();
  for (let step = 0; step < 1200; step++) {
    const sample = await readVisibleRows(page, kind, [...reviewed]);
    ensure(sample.viewport > 0 && sample.height > 0, 'TABLE_SCROLL_UNVERIFIED', 'Missing document scrolling geometry.');
    if (scrollPositions.at(-1) !== sample.top) scrollPositions.push(sample.top);
    counts.add(sample.count);
    mergeObservedRows(observed, sample, kind, scope.dictionary, header.denominator, header.count);
    if (sample.pending.length) {
      bottomSince=null;
      pendingSince ??= Date.now();
      const elapsed=Date.now()-pendingSince;
      if(elapsed>=1500 && !revisited.has(sample.pending[0])){
        const index=sample.pending[0];revisited.add(index);
        await page.locator('table tbody tr').nth(index).evaluate(row=>row.scrollIntoView({block:'center',behavior:'instant'}));
      }
      if(kind==='items' && elapsed>=20000 && sample.pending.some(idx=>!reviewed.has(idx))){
        for(const idx of sample.pending)reviewed.add(idx);
        continue;
      }
      ensure(elapsed < 21000, 'TABLE_ROW_INCOMPLETE', 'Visible lazy-loaded rows did not resolve: ' + sample.pending.join(','));
      await page.waitForTimeout(250);
      continue;
    }
    pendingSince = null;
    const bottom = sample.top + sample.viewport >= sample.height - 2;
    if (bottom) {
      bottomSince ??= Date.now();
      if (Date.now() - bottomSince >= 2500) break;
    } else {
      bottomSince = null;
      await page.evaluate(distance => document.scrollingElement?.scrollBy({top: distance, behavior: 'instant'}), Math.max(100, Math.floor(sample.viewport * 0.7)));
      const after = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0);
      ensure(after > sample.top, 'TABLE_SCROLL_UNVERIFIED', 'Source stopped scrolling before the document bottom.');
    }
    await page.waitForTimeout(bottom ? 250 : 200);
  }
  const end = await readHeader(page, kind);
  validateHeader(end, kind, scope);
  ensure(JSON.stringify(header) === JSON.stringify(end), 'TABLE_SOURCE_CHANGED', 'The source filters, sample denominator or row total changed during capture.');
  ensure(bottomSince !== null && observed.size === header.count, 'TABLE_INCOMPLETE', 'Missing lazy-loaded source rows: ' + Array.from({length: header.count}, (_, i) => i).filter(i => !observed.has(i)).join(','));
  const ordered = Array.from({length: header.count}, (_, i) => observed.get(i));
  ensure(new Set(ordered.map(r => r.sourceId)).size === header.count, 'TABLE_DUPLICATE_IDENTITY', 'Source contains duplicate identities at different indices.');
  const ended = new Date();
  ensure(taipeiDate(ended) === scope.retrievedDate, 'TABLE_CAPTURE_CROSSED_DATE', 'Capture crossed Taipei midnight; discard the partial capture.');
  const raw = {source, retrievedDate: scope.retrievedDate, timezone: TIMEZONE, patch: scope.patch,
    queue: scope.queue, rank: scope.rank, rankMembers:scope.rankMembers, window: scope.window, capturedAt: taipeiTimestamp(ended),
    compsAnalyzed: header.denominator,
    method: 'Rendered public table DOM; viewport-by-viewport capture of all independently counted rows; exact reviewed identifier mapping; decorative ItemFrameOverlay images excluded.',
    rows: ordered.map(r => r.row)};
  if (kind === 'units') raw.columns = ['id', 'tier', 'avgPlace', 'winRatePct', 'games', 'pickRatePct', 'popularItems'];
  return {kind, observed_count: header.count, raw,
    evidence: {source, startedAt: taipeiTimestamp(started), capturedAt: raw.capturedAt, header,
      independentObservedCount: header.count, countMethod: 'All table tbody DOM rows counted separately before capture and again after a full document sweep; individual loaded rows accumulated by source index.',
      scrollPositions, countsObserved: [...counts], sourceIndexRange: [0, header.count - 1],
      identities: ordered.map((r, index) => ({index, sourceId: r.sourceId, sourceLinks: r.sourceLinks}))}};
}

export const collectUnits = (page, scope) => collectStats(page, scope, 'units');
export const collectItems = (page, scope) => collectStats(page, scope, 'items');
