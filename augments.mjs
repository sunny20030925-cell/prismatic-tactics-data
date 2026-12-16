/**
 * MetaTFT's editorial augment list, using rendered public DOM only.
 *
 * The caller opens /augments and supplies reviewed identity requirements.
 * The dictionary may be reused only for its reviewed patch, never its statistics.
 * This module does not launch a browser, call an API, publish data,
 * read application internals, solve challenges, or reuse a previous capture.
 * Selectors and tier-frame styles were observed in the attended 2026-12-15
 * capture. A syntax check is not an unattended-runner acceptance test.
 */
const SOURCE = 'https://www.metatft.com/augments';
const TIMEZONE = 'Asia/Taipei';
const GRADES = ['S', 'A', 'B', 'C', 'D'];
const LIST_ROWS = '.TierListRow .AugmentWrapper';
const TABLE_ROWS = 'table tbody tr';
const TIMEOUT = 30_000;
const BOTTOM_SETTLE_MS = 2_500;
const MAX_SCROLL_STEPS = 400;

const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const rarity = value => value === '稜鏡' ? '彩' : value;
const taipeiDate = date => new Intl.DateTimeFormat('sv-SE', {timeZone: TIMEZONE}).format(date);
const taipeiTimestamp = date => new Date(date.getTime() + 28_800_000).toISOString().replace('Z', '+08:00');

function requireValue(condition, code, message) {
  if (!condition) throw Object.assign(new Error(message), {code});
}

function unwrapRequirements(value) {
  if (value?.structuredContent) return value.structuredContent;
  if (Array.isArray(value?.content)) {
    const block = value.content.find(part => part.type === 'text');
    requireValue(block, 'AUGMENT_REQUIREMENTS_MISSING', 'Missing augment requirements response.');
    return JSON.parse(block.text);
  }
  return value;
}

export function readRarity(frame, sourceId) {
  const fill = text(frame.fill).toLowerCase();
  const glow = text(frame.glow).toLowerCase();
  // These are the displayed tier-frame CSS variables, not augment icon names.
  if (glow === '#477dcb' && ['#aabace', '#9fb4ce', '#6886a5'].every(c => fill.includes(c))) return '銀';
  if (glow === '#a18e21' && ['#deba31', '#e7ba1e', '#d69c31'].every(c => fill.includes(c))) return '金';
  if (glow === '#6838ff' && /\/augments\/tiers\/tier3\.png(?:[)"']|$)/.test(fill)) return '彩';
  throw Object.assign(new Error('Unreviewed visible augment tier frame: ' + sourceId), {code: 'AUGMENT_RARITY_REVIEW_REQUIRED'});
}

export function validateRows(rows, independentCount, view) {
  requireValue(Number.isSafeInteger(independentCount) && independentCount > 0 && independentCount <= 5000,
    'AUGMENT_COUNT_MISSING', view + ' has no usable independent DOM row count.');
  requireValue(rows.length === independentCount, 'AUGMENT_INCOMPLETE', view + ' count and extracted rows differ.');
  const seen = new Set();
  return rows.map(row => {
    const originalSourceId = row.originalSourceId;
    requireValue(typeof originalSourceId === 'string' && /^DA_[A-Za-z0-9_+]+$/i.test(originalSourceId),
      'AUGMENT_SOURCE_ID_MISSING', view + ' has a missing or changed DOM source identifier.');
    const sourceId = originalSourceId.toLowerCase();
    requireValue(!seen.has(sourceId), 'AUGMENT_DUPLICATE_SOURCE_ID', 'Duplicate source identifier: ' + sourceId);
    seen.add(sourceId);
    requireValue(row.label && text(row.label) === text(row.alt), 'AUGMENT_NAME_MISMATCH', 'Visible label and image alt disagree: ' + sourceId);
    requireValue(GRADES.includes(text(row.tier)), 'AUGMENT_TIER_MISSING', 'Missing editorial grade: ' + sourceId);
    requireValue(row.frame, 'AUGMENT_RARITY_MISSING', 'Missing displayed tier frame: ' + sourceId);
    return {sourceId, originalSourceId, name: text(row.label), tier: text(row.tier),
      rarity: readRarity(row.frame, sourceId), elementId: row.elementId, frame: row.frame};
  });
}

export function assertSameRows(left, right, phase) {
  const previous = new Map(left.map(row => [row.sourceId, row]));
  requireValue(previous.size === right.length, 'AUGMENT_SOURCE_CHANGED', 'Augment roster changed ' + phase + '.');
  for (const row of right) {
    const other = previous.get(row.sourceId);
    requireValue(other && ['originalSourceId', 'name', 'tier', 'rarity'].every(key => other[key] === row[key]),
      'AUGMENT_SOURCE_CHANGED', 'Augment identity or grade changed ' + phase + ': ' + row.sourceId);
  }
}

async function readHeader(page, requiredScope) {
  const body = await page.locator('body').innerText();
  requireValue(/TFT Augment Tier List/.test(body), 'AUGMENT_PAGE_UNAVAILABLE', 'The public augment tier list is not visible.');
  requireValue(!/verify (?:that )?you are human|access denied|automated (?:traffic|requests)|unusual traffic/i.test(body),
    'AUGMENT_ACCESS_BLOCKED', 'The source is showing an access or human-verification message.');
  const set = requiredScope.match(/^Set\s+\d+/)?.[0];
  requireValue(set && body.includes(set) && body.includes('maintained by the MetaTFT Esports Team'),
    'AUGMENT_WRONG_SCOPE', 'The visible set or editorial maintainer differs from the reviewed scope.');
  const updated = text(body.match(/Last Updated\s*:\s*([^\n\r]+)/i)?.[1]);
  requireValue(updated && !/^Loading\b/i.test(updated), 'AUGMENT_NOT_LOADED', 'The visible Last Updated label is missing or still loading.');
  return {scope: requiredScope, lastUpdated: updated};
}

async function readFilters(page) {
  return page.evaluate(() => ({
    search: document.getElementById('TierListSearch')?.value ?? null,
    selected: Array.from(document.querySelectorAll('.item-category-selector .item-category-selector-item.selected'))
      .map(node => node.innerText.trim() || node.querySelector('img')?.alt || 'unknown selected filter'),
  }));
}

async function requireUnfiltered(page) {
  const filters = await readFilters(page);
  requireValue(filters.search === '' && filters.selected.length === 0,
    'AUGMENT_FILTERED', 'Augment search, stage or rarity filters are still active.');
  return filters;
}

/** Visit every viewport-sized segment; count DOM rows separately from extraction. */
async function sweepToStableBottom(page, rowSelector) {
  await page.evaluate(() => document.scrollingElement?.scrollTo({top: 0, behavior: 'instant'}));
  let lastKey = '', settledSince = null, maxHeight = 0;
  const countChanges = [];
  for (let step = 0; step < MAX_SCROLL_STEPS; step++) {
    const sample = await page.evaluate(selector => {
      const root = document.scrollingElement;
      const nodes = Array.from(document.querySelectorAll(selector));
      return {count: nodes.length, displayedCount: nodes.filter(node => node.getClientRects().length > 0).length,
        top: root?.scrollTop ?? 0, height: root?.scrollHeight ?? 0, viewport: document.documentElement.clientHeight,
        busy: !!document.querySelector('table[aria-busy="true"], .TierListRow[aria-busy="true"]')};
    }, rowSelector);
    requireValue(sample.viewport > 0 && sample.height > 0, 'AUGMENT_SCROLL_UNVERIFIED', 'Missing document scrolling geometry.');
    requireValue(sample.count <= 5000 && sample.count === sample.displayedCount,
      'AUGMENT_COUNT_UNVERIFIED', 'The DOM includes hidden rows or an unexpected number of entries.');
    maxHeight = Math.max(maxHeight, sample.height);
    if (countChanges.at(-1)?.count !== sample.count) countChanges.push({step, count: sample.count, top: sample.top});
    const bottom = sample.top + sample.viewport >= sample.height - 2;
    const key = [sample.count, sample.height, sample.busy].join(':');
    if (bottom && sample.count > 0 && !sample.busy) {
      if (settledSince === null || key !== lastKey) settledSince = Date.now();
      if (settledSince !== null && Date.now() - settledSince >= BOTTOM_SETTLE_MS) {
        return {...sample, steps: step + 1, maxHeight, stableBottomMs: Date.now() - settledSince, countChanges};
      }
    } else {
      settledSince = null;
    }
    lastKey = key;
    if (!bottom) {
      const before = sample.top;
      await page.evaluate(distance => document.scrollingElement?.scrollBy({top: distance, behavior: 'instant'}), Math.max(100, Math.floor(sample.viewport * 0.8)));
      const after = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0);
      requireValue(after > before, 'AUGMENT_SCROLL_UNVERIFIED', 'The page stopped scrolling before the document bottom.');
    }
    await page.waitForTimeout(bottom ? 250 : 120);
  }
  throw Object.assign(new Error('The full augment list did not settle at the document bottom.'), {code: 'AUGMENT_INCOMPLETE'});
}

async function readTierList(page) {
  return page.evaluate(() => {
    const groups = Array.from(document.querySelectorAll('.TierListRow'));
    return {grades: groups.map(group => group.querySelector('.TierListTierTitle')?.innerText.trim()),
      rows: groups.flatMap(group => Array.from(group.querySelectorAll('.AugmentWrapper')).map(node => {
        const images = node.querySelectorAll('img[id$="ListItem"]');
        const image = images.length === 1 ? images[0] : null;
        const frame = image?.closest('.AugmentTierWrapper');
        return {elementId: image?.id, originalSourceId: image?.id.replace(/ListItem$/, ''),
          alt: image?.alt, label: node.querySelector('.AugmentLabel')?.innerText,
          tier: group.querySelector('.TierListTierTitle')?.innerText,
          frame: frame ? {fill: frame.style.getPropertyValue('--augment-tier-fill'), glow: frame.style.getPropertyValue('--augment-tier-glow')} : null};
      }))};
  });
}

async function readTable(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('table tbody tr')).map(row => {
    const cells = row.querySelectorAll('td');
    const images = row.querySelectorAll('img[id^="augmentrow"]');
    const image = cells.length === 3 && images.length === 1 ? images[0] : null;
    const frame = image?.closest('.AugmentTierWrapper');
    return {elementId: image?.id, originalSourceId: image?.id.replace(/^augmentrow/, ''),
      alt: image?.alt, label: row.querySelector('.TableItemRow')?.innerText, tier: cells[1]?.innerText,
      frame: frame ? {fill: frame.style.getPropertyValue('--augment-tier-fill'), glow: frame.style.getPropertyValue('--augment-tier-glow')} : null};
  }));
}

/** Current rendered views can briefly retain a row's name/id while its
 * rarity wrapper is lazy. Revisit only those specific IDs in the viewport. */
async function settleMissingFrames(page, view, initialRows) {
  const read=view==='Tier List'?async()=>(await readTierList(page)).rows:()=>readTable(page);
  const rows=new Map(initialRows.map(row=>[row.elementId,row]));
  const missing=initialRows.filter(row=>!row.frame);
  requireValue(rows.size===initialRows.length && missing.length<=8,'AUGMENT_RARITY_UNVERIFIED','The visible rarity frames did not settle in '+view+'.');
  for(const initial of missing){
    requireValue(/^(?:augmentrow)?DA_[A-Za-z0-9_+]+(?:ListItem)?$/i.test(initial.elementId||''),'AUGMENT_SOURCE_ID_MISSING','Cannot revisit an unidentified rarity frame');
    const portrait=page.locator('img[id="'+initial.elementId+'"]');
    requireValue(await portrait.count()===1,'AUGMENT_SOURCE_CHANGED','Missing or ambiguous visible augment: '+initial.elementId);
    await portrait.scrollIntoViewIfNeeded({timeout:TIMEOUT});
    let frameRow;
    for(let attempt=0;attempt<12;attempt++){
      const after=(await read()).find(row=>row.elementId===initial.elementId);
      requireValue(after && ['originalSourceId','label','alt','tier'].every(key=>after[key]===initial[key]),'AUGMENT_SOURCE_CHANGED','Identity changed while loading '+initial.elementId);
      if(after.frame){frameRow=after;break;}
      await page.waitForTimeout(250);
    }
    requireValue(frameRow,'AUGMENT_RARITY_MISSING','Missing displayed tier frame after an in-view check: '+initial.originalSourceId);
    rows.set(initial.elementId,frameRow);
  }
  return [...rows.values()];
}

export function identityCheckFromTooltip(row, alias, visibleTooltip) {
  const tooltipText = text(visibleTooltip);
  requireValue(tooltipText.startsWith(row.name), 'AUGMENT_TOOLTIP_MISMATCH', 'The current tooltip does not identify ' + row.sourceId);
  const effect = text(tooltipText.slice(row.name.length));
  const observed = {sourceId: row.sourceId, name: row.name, rarity: row.rarity, effect};
  requireValue(effect && observed.name === text(alias.name) && observed.rarity === rarity(alias.rarity) && effect === text(alias.effect),
    'AUGMENT_IDENTITY_REVIEW_REQUIRED', 'Visible name, rarity or full effect changed: ' + row.sourceId);
  return {...observed, tooltipText};
}

/** No expected effect is returned as observed evidence: every effect is read now. */
async function readIdentityCheck(page, row, alias) {
  await page.getByText('Select View:', {exact: true}).hover({timeout: TIMEOUT});
  await page.locator('[role="tooltip"]:visible').waitFor({state: 'hidden', timeout: TIMEOUT});
  const image = page.locator('img[id="' + row.elementId + '"]');
  requireValue(await image.count() === 1, 'AUGMENT_IDENTITY_MISSING', 'Missing unique source row before hover: ' + row.sourceId);
  await image.hover({timeout: TIMEOUT});
  const tooltip = page.locator('[role="tooltip"]:visible');
  await tooltip.waitFor({state: 'visible', timeout: TIMEOUT});
  requireValue(await tooltip.count() === 1, 'AUGMENT_TOOLTIP_AMBIGUOUS', 'More than one visible tooltip for ' + row.sourceId);
  return identityCheckFromTooltip(row, alias, await tooltip.innerText());
}

/**
 * @param {import('playwright').Page} page Already opened on the public /augments page.
 * @param {{patch?: string, retrievedDate?: string, timezone?: string}} scope This run's metadata.
 * @param {object} requirements Reviewed read_source_requirements({kind:'augments'}) identity dictionary.
 * @returns {Promise<{raw: object, observed_count: number, evidence: object}>}
 */
export async function collectAugments(page, scope, requirements) {
  const req = unwrapRequirements(requirements);
  const spec = req?.requirements?.find(item => item.kind === 'augments');
  const template = spec?.raw_template;
  const dictionary = req?.dictionary;
  requireValue(template?.source === SOURCE && template.idNamespace === 'metatft' && dictionary?.rows?.length && Array.isArray(dictionary.extra) && Array.isArray(dictionary.sourceAliases),
    'AUGMENT_REQUIREMENTS_MISSING', 'Missing current MetaTFT identity dictionary and source namespace contract.');
  const patch = scope?.patch ?? req.supported_patch;
  requireValue(patch === req.supported_patch && patch === template.patch && dictionary.aliasReview?.patch === patch,
    'AUGMENT_PATCH_REVIEW_REQUIRED', 'The patch and reviewed source aliases do not agree.');
  requireValue((scope?.timezone ?? req.timezone) === TIMEZONE, 'AUGMENT_WRONG_DATE_SCOPE', 'Expected Asia/Taipei capture date.');
  const startedAt = new Date();
  const captureDate = taipeiDate(startedAt);
  requireValue(scope?.retrievedDate === captureDate,
    'AUGMENT_STALE_CAPTURE_DATE', 'Capture metadata must use the actual Taipei date.');
  requireValue(/^\d{4}-\d{2}-\d{2}$/.test(dictionary.aliasReview.observedAt) && dictionary.aliasReview.observedAt <= captureDate,
    'AUGMENT_UNREVIEWED_DICTIONARY', 'The identity review date is missing or later than the capture date.');
  const currentUrl = new URL(page.url());
  requireValue(currentUrl.origin + currentUrl.pathname === SOURCE, 'AUGMENT_WRONG_PAGE', 'The caller must open the public MetaTFT augment page.');
  await page.locator('#TierListSearch').waitFor({state: 'visible', timeout: TIMEOUT});
  await page.locator('#TierListSearch').fill('');
  // With no selected stage or rarity, the site displays the entire list.
  for (let i = 0; i < 6 && await page.locator('.item-category-selector .item-category-selector-item.selected').count(); i++) {
    await page.locator('.item-category-selector .item-category-selector-item.selected').first().click();
  }
  await requireUnfiltered(page);
  await page.getByText('Tier List', {exact: true}).click();
  await page.locator(LIST_ROWS).first().waitFor({state: 'visible', timeout: TIMEOUT});
  const startHeader = await readHeader(page, template.scope);
  const listCount = await sweepToStableBottom(page, LIST_ROWS);
  const list = await readTierList(page);
  requireValue(JSON.stringify(list.grades) === JSON.stringify(GRADES), 'AUGMENT_TIERS_INCOMPLETE', 'Expected all five editorial tier groups.');
  const listRows = validateRows(await settleMissingFrames(page,'Tier List',list.rows), listCount.count, 'Tier List');

  await page.getByText('Table', {exact: true}).click();
  await page.locator(TABLE_ROWS).first().waitFor({state: 'visible', timeout: TIMEOUT});
  await requireUnfiltered(page);
  const tableCount = await sweepToStableBottom(page, TABLE_ROWS);
  requireValue(listCount.count === tableCount.count, 'AUGMENT_INCOMPLETE', 'Independent Tier List and Table row counts differ.');
  const tableRows = validateRows(await settleMissingFrames(page,'Table',await readTable(page)), tableCount.count, 'Table');
  assertSameRows(listRows, tableRows, 'between public views');

  const known = new Map(dictionary.rows.map(item => [item.id.toLowerCase(), item]));
  const aliases = new Map(dictionary.sourceAliases.map(item => [item.sourceId.toLowerCase(), item]));
  requireValue(known.size === dictionary.rows.length && aliases.size === dictionary.sourceAliases.length,
    'AUGMENT_DICTIONARY_AMBIGUOUS', 'Duplicate reviewed identity entries.');
  const rows = [], extra = [], checks = [], tooltipEvidence = [];
  const canonicalSeen = new Set(), extraSeen = new Set();
  for (const row of tableRows) {
    const alias = aliases.get(row.sourceId);
    const canonicalId = alias?.canonicalId ?? row.sourceId;
    const entry = known.get(canonicalId);
    if (alias || entry) {
      requireValue(entry, 'AUGMENT_DICTIONARY_AMBIGUOUS', 'An alias points to an unreviewed canonical identity: ' + row.sourceId);
      const expectedName = alias?.name ?? entry.en;
      const expectedRarity = rarity(alias?.rarity ?? entry.rarity);
      requireValue(row.name === text(expectedName) && row.rarity === expectedRarity,
        'AUGMENT_IDENTITY_REVIEW_REQUIRED', 'The visible name or rarity changed: ' + row.sourceId);
      requireValue(!canonicalSeen.has(canonicalId), 'AUGMENT_DUPLICATE_CANONICAL_ID', 'Source rows collide after the reviewed server mapping: ' + row.sourceId);
      canonicalSeen.add(canonicalId);
      // Preserve source IDs. Only the server may apply canonical aliases.
      rows.push([row.sourceId, row.tier]);
      if (alias) {
        const observed = await readIdentityCheck(page, row, alias);
        checks.push({sourceId: observed.sourceId, name: observed.name, rarity: observed.rarity, effect: observed.effect});
        tooltipEvidence.push({...observed, elementId: row.elementId, observedAt: taipeiTimestamp(new Date())});
      }
    } else {
      const matches = dictionary.extra.filter(item => text(item.en) === row.name && rarity(item.rarity) === row.rarity);
      requireValue(matches.length === 1, 'AUGMENT_UNKNOWN_SOURCE_ID', 'Unreviewed or ambiguous augment source identity: ' + row.sourceId);
      const item = matches[0];
      requireValue(!extraSeen.has(item.en) && item.name && item.category,
        'AUGMENT_EXTRA_AMBIGUOUS', 'Duplicate or incomplete reviewed extra identity: ' + row.name);
      extraSeen.add(item.en);
      extra.push([item.en, item.name, row.tier + row.rarity, item.category]);
    }
  }
  requireValue(rows.length + extra.length === tableCount.count, 'AUGMENT_INCOMPLETE', 'Not every independently counted row was classified.');
  const endCount = await page.locator(TABLE_ROWS).count();
  requireValue(endCount === tableCount.count, 'AUGMENT_SOURCE_CHANGED', 'The independent table count changed during tooltip capture.');
  const endRows = validateRows(await settleMissingFrames(page,'Table',await readTable(page)), endCount, 'Final table');
  assertSameRows(tableRows, endRows, 'during tooltip capture');
  const filters = await requireUnfiltered(page);
  const endHeader = await readHeader(page, template.scope);
  requireValue(JSON.stringify(startHeader) === JSON.stringify(endHeader), 'AUGMENT_SOURCE_CHANGED', 'The visible editorial scope or Last Updated label changed during capture.');
  const endedAt = new Date();
  requireValue(taipeiDate(endedAt) === captureDate, 'AUGMENT_CAPTURE_CROSSED_DATE', 'Capture crossed the Taipei date boundary; start a fresh run.');
  const tierCounts = Object.fromEntries(GRADES.map(grade => [grade, tableRows.filter(row => row.tier === grade).length]));
  const sourceObservations = tableRows.map(row => ({sourceId: row.sourceId, originalSourceId: row.originalSourceId,
    name: row.name, rarity: row.rarity, tier: row.tier, tableElementId: row.elementId,
    tierListElementId: listRows.find(item => item.sourceId === row.sourceId).elementId}));
  return {
    observed_count: tableCount.count,
    raw: {source: SOURCE, retrievedDate: captureDate, patch, idNamespace: 'metatft', scope: template.scope,
      rows, extra, identityChecks: checks, lastUpdated: endHeader.lastUpdated, sourceObservations,
      notes: ['Editorial grades from the visible MetaTFT Esports Team list; no win rates or sample counts.',
        'Independent DOM counts after full scrolling: Tier List=' + listCount.count + ', Table=' + tableCount.count + '. Every source ID, visible name, rarity and grade agrees between views.',
        'Source IDs are read from rendered element IDs, never inferred from names or augment image filenames. Server-reviewed alias effects were re-read from live tooltips during this capture.',
        'Scope: ' + template.scope + '. Captured at ' + taipeiTimestamp(endedAt) + '. Last Updated: ' + endHeader.lastUpdated + '.']},
    evidence: {source: SOURCE, scope: template.scope, patch, startedAt: taipeiTimestamp(startedAt), capturedAt: taipeiTimestamp(endedAt),
      lastUpdated: {start: startHeader.lastUpdated, end: endHeader.lastUpdated}, independentCounts: {tierList: listCount, table: tableCount, finalTable: endCount},
      countMethod: 'Separate rendered Tier List wrapper count and Table body row count, each after a complete viewport-by-viewport scroll to a stable bottom.',
      filters, tierCounts, sourceObservations, identityChecks: tooltipEvidence},
  };
}
