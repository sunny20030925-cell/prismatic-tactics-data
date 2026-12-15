/** Public rendered DOM only. No page internals, private API or traffic replay. */
export function parseCompHeader(observed) {
  const rows = observed?.denominatorRows, counts = observed?.countLabels;
  const valid = Array.isArray(rows) && rows.length === 1 && /^Comps Analyzed:/.test(rows[0].label)
    && Array.isArray(rows[0].values) && rows[0].values.length === 1
    && /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(rows[0].values[0])
    && Array.isArray(counts) && counts.length === 1 && /^\(\s*[1-9]\d*\s*\)$/.test(counts[0])
    && Array.isArray(observed.filters) && observed.filters.length === 4;
  if (!valid) throw Object.assign(new Error('Missing or ambiguous independently displayed comp totals'), {code:'COMP_HEADER_INCOMPLETE'});
  const denominator = Number(rows[0].values[0].replaceAll(',', ''));
  const independentCount = Number(counts[0].match(/\d+/)[0]);
  if (!Number.isSafeInteger(denominator) || denominator <= 0 || !Number.isSafeInteger(independentCount)) {
    throw Object.assign(new Error('Invalid independently displayed comp totals'), {code:'COMP_HEADER_INCOMPLETE'});
  }
  return {denominator, filters:observed.filters, independentCount};
}

export function validateCompCapture(row, path, scope = null) {
  const id = row?.[0];
  if (!Array.isArray(row) || row.length !== 10 || typeof id !== 'string' || !/^\d+$/.test(id) || path?.id !== id
    || !row[1] || !/^[SABCD]$/.test(row[2]) || !row[3] || !row[4] || !Array.isArray(row[5]) || !row[5].length) throw Error('Incomplete comp row ' + id);
  if (row[5].some(u => !Array.isArray(u) || u.length !== 3 || typeof u[0] !== 'string' || !u[0] || ![0,1,2,3,4].includes(u[1]) || typeof u[2] !== 'string')) throw Error('Incomplete comp unit ' + id);
  if ([row[6],row[7]].some(v=>typeof v!=='string'||!/^\d+(\.\d+)?$/.test(v)) || +row[6] < 1 || +row[6] > 8 || +row[7] > 8) throw Error('Invalid comp averages ' + id);
  if ([row[8],row[9]].some(v => typeof v !== 'string' || !/^\d+(\.\d+)?%$/.test(v) || parseFloat(v) > 100) || parseFloat(row[8]) > parseFloat(row[9])) throw Error('Invalid comp outcome rates ' + id);
  if (!Array.isArray(path.early) || JSON.stringify(path.early.map(x=>x[0]?.length)) !== '[4,5,6,7]' || !Array.isArray(path.levelling) || path.levelling.length < 5) throw Error('Incomplete expanded comp ' + id);
  if (path.early.some(x => x.length !== 2 || !Array.isArray(x[0]) || x[0].some(u => typeof u !== 'string' || !u) || new Set(x[0]).size !== x[0].length
    || !/^\d+(\.\d+)?% Round Win Rate$/.test(x[1]) || parseFloat(x[1]) > 100)) throw Error('Missing or invalid early-board metric label ' + id);
  if (path.levelling.some(x => x.length !== 3 || !/^Lvl \d+$/.test(x[0]) || typeof x[1] !== 'string' || !x[1] || typeof x[2] !== 'string' || (x[2] !== '' && !/^\d+(\.\d+)?$/.test(x[2])))) throw Error('Incomplete levelling row ' + id);
  const roster=row[5].map(x=>x[0].replace(/^da_/,''));
  if (!Array.isArray(path.positions) || new Set(roster).size !== roster.length || path.positions.some(x => x.length !== 2 || !Number.isInteger(x[1]) || x[1] < 0 || x[1] > 27)) throw Error('Invalid position board ' + id);
  if (JSON.stringify([...roster].sort()) !== JSON.stringify(path.positions.map(x=>x[0]).sort()) || new Set(path.positions.map(x=>x[1])).size !== roster.length) throw Error('Position/roster mismatch ' + id);
  if (scope) validatePathIdentities(row, path, scope);
}

/** Validate aliases without replacing the source's displayed form keys. */
export function validatePathIdentities(row, path, scope) {
  const dictionary = scope.pathDictionary;
  if (scope.patch !== '19.1c' || !dictionary?.units?.length || !Array.isArray(dictionary.path_aliases)) throw Error('Path identities require a reviewed patch dictionary');
  const units = new Set(dictionary.units.map(unit => unit.id.toLowerCase()));
  const aliases = new Map(dictionary.path_aliases.map(alias => [alias.id.toLowerCase(), alias.entityId?.toLowerCase()]));
  if (aliases.size !== dictionary.path_aliases.length || [...aliases.values()].some(id => !units.has(id))) throw Error('Ambiguous reviewed path aliases');
  for (const [id] of row[5]) if (!units.has(id.toLowerCase())) throw Error('Unreviewed final-board unit ' + id);
  for (const [keys] of path.early) {
    const canonical = keys.map(key => {
      if (typeof key !== 'string' || !/^[a-z0-9_]+$/.test(key)) throw Error('Invalid source path unit key');
      const id = aliases.get(key) || 'da_' + key;
      if (!units.has(id)) throw Error('Unreviewed source path identity ' + key);
      return id;
    });
    if (new Set(canonical).size !== canonical.length) throw Error('Duplicate canonical path unit identity');
  }
}

export async function collectComps(page, scope) {
  const source = 'https://www.metatft.com/comps';
  if (new URL(page.url()).origin + new URL(page.url()).pathname !== source) throw Error('Unexpected comps page');
  const readRawHeader = () => page.evaluate(() => ({
    denominatorRows: Array.from(document.querySelectorAll('.DataInfoRow'))
      .filter(row => /^Comps Analyzed:/.test(row.innerText.trim()))
      .map(row => ({label:row.innerText.trim().split('\n')[0], values:Array.from(row.querySelectorAll('.DataInfoNumber')).map(e => e.innerText.trim())})),
    filters: Array.from(document.querySelectorAll('.StatsFilterContainer .FilterElement')).map(e => e.innerText.trim()),
    countLabels: Array.from(document.querySelectorAll('button.CompUnhideButton span.ClosedCompCount')).map(e => e.innerText.trim())
  }));
  const readHeader = async () => parseCompHeader(await readRawHeader());
  await page.locator('.CompRow').first().waitFor({state:'visible'});
  // The row shell can render before its independently displayed totals. Wait
  // for the same visible evidence we validate below, without substituting a
  // row count for the source's own count or weakening any scope checks.
  try {
    await page.waitForFunction(() => {
      const rows = Array.from(document.querySelectorAll('.DataInfoRow')).filter(row => /^Comps Analyzed:/.test(row.innerText.trim()));
      const counts = document.querySelectorAll('button.CompUnhideButton span.ClosedCompCount');
      if (rows.length !== 1 || counts.length !== 1) return false;
      const values = rows[0].querySelectorAll('.DataInfoNumber');
      if (values.length !== 1) return false;
      const denominator = values[0].innerText.trim(), count = counts[0].innerText.trim();
      return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(denominator) && Number(denominator.replaceAll(',', '')) > 0
        && /^\(\s*[1-9]\d*\s*\)$/.test(count);
    }, null, {timeout: 30_000});
  } catch (error) {
    const visible = await readRawHeader();
    visible.renderedRowShells = await page.locator('.CompRow').count();
    throw new Error('Independent comp totals did not become visible within 30 seconds: ' + JSON.stringify(visible), {cause: error});
  }
  const header = await readHeader();
  for (const value of ['Ranked',scope.patch,scope.window]) if(!header.filters.includes(value)) throw Error('Unexpected comps scope: '+value);
  if(!header.filters.some(x=>x.replace(/\s/g,'')==='Emerald+')) throw Error('Unexpected rank scope');
  if(!Number.isSafeInteger(header.denominator)||header.denominator<=0||!Number.isSafeInteger(header.independentCount)||header.independentCount<=0) throw Error('Missing independently displayed comp total');
  const ids = await page.locator('.CompRow').evaluateAll(rows=>rows.map(r=>r.id.replace(/^row_/,'')));
  if(ids.length!==header.independentCount||new Set(ids).size!==ids.length||ids.some(id=>!/^\d+$/.test(id))) throw Error('Incomplete comp list');
  const rows=[],paths=[];
  for(const id of ids){
    // CompRow placeholders exist before their titles/details are lazy-loaded.
    // Waiting on an unattached child alone cannot scroll its parent into view.
    await page.locator('#row_'+id).scrollIntoViewIfNeeded();
    await page.locator('#row_'+id+' .Comp_Title').waitFor({state:'visible'});
    const panel=page.locator('#Collapse_'+id);
    if(!(await panel.isVisible())) await page.locator('#row_'+id+' .Comp_Title').click();
    await panel.locator('.CompEarlyOptions .CompOptionRow').first().waitFor({state:'visible'});
    const captured=await page.evaluate(id=>{
      const r=document.getElementById('row_'+id),e=document.getElementById('Collapse_'+id);
      const key=s=>(s||'').split('/').pop().replace(/\.png.*$/,'').toLowerCase();
      const row=[id,r.querySelector('.Comp_Title')?.textContent.trim(),r.querySelector('.CompRowTierBadge')?.textContent.trim(),
        Array.from(r.querySelectorAll('.CompRowTag')).map(n=>n.textContent.trim()).join('|'),
        Array.from(r.querySelectorAll('.TraitCompactContainer')).map(n=>{
          const s=n.querySelector('.TraitCompactIconContainer')?.getAttribute('style');
          return(s?.match(/\/traits\/([^".)]+)\.png/)?.[1]||'')+':'+n.textContent.trim();
        }).join('|'),
        Array.from(r.querySelectorAll('.UnitsContainer .Unit_Wrapper')).filter(n=>n.querySelector('img.Unit_img')).map(n=>[
          key(n.querySelector('img.Unit_img').getAttribute('src')),
          Number(n.querySelector('.Stars_img')?.getAttribute('src')?.match(/\/(\d)\.png/)?.[1]||0),
          Array.from(n.querySelectorAll('a.Items_Wrapper')).map(a=>a.getAttribute('href').split('/').pop()).join('|')]),
        ...Array.from(r.querySelectorAll('.Stat_Number')).map(n=>n.textContent.trim())];
      const path={id,early:Array.from(e.querySelectorAll('.CompEarlyOptions .CompOptionRow')).map(n=>[
        Array.from(n.querySelectorAll('img.Unit_img')).map(i=>key(i.getAttribute('src')).replace(/^da_/,'')),
        [n.querySelector('.CompOptionStatNumber')?.textContent.trim(),n.innerText.trim().split('\n').at(-1)].join(' ')]),
        levelling:Array.from(e.querySelectorAll('.levelcontainer')).map(n=>[n.querySelector('.stage')?.textContent.trim(),n.querySelector('.level')?.textContent.trim(),n.querySelector('.rolls')?.textContent.trim()||'']),
        positions:Array.from(e.querySelectorAll('polygon[id^="Hex_"]')).filter(n=>n.parentElement.querySelector('image.UnitHexImage')).map(n=>[
          key(n.parentElement.querySelector('image.UnitHexImage').getAttribute('href')).replace(/^da_/,''),Number(n.id.replace('Hex_',''))])};
      return {row,path};
    },id);
    const {row,path}=captured;
    validateCompCapture(row,path,scope);
    rows.push(row);paths.push(path);
  }
  const end=await readHeader();
  if(JSON.stringify(header)!==JSON.stringify(end)) throw Error('Source changed during comp capture; retain previous complete capture');
  const capturedAt=new Date(Date.now()+28800000).toISOString().replace('Z','+08:00');
  const common={source,retrievedDate:capturedAt.slice(0,10),timezone:'Asia/Taipei',patch:scope.patch,queue:'Ranked',rank:'Emerald+',window:scope.window,
    method:'Playwright rendered public DOM; all rows expanded; no private endpoints or hidden application state.',notes:'Independently displayed count and denominator verified before and after capture. No unobserved late boards added.'};
  return {observed_count:header.independentCount,
    comps:{...common,capturedAt,compsAnalyzed:header.denominator,columns:['id','title','tier','tags','traits','units','avgPlacement','playersPerLobby','winRate','top4Rate'],rows},
    paths:{...common,rows:paths},evidence:{header,expanded:paths.length,earlyBoards:paths.reduce((n,p)=>n+p.early.length,0)}};
}
