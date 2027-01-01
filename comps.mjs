import {selectScope} from './filters.mjs';
/** Public rendered DOM only. No page internals, private API or traffic replay. */
export function parseCompHeader(observed) {
  const rows = observed?.denominatorRows, counts = observed?.countLabels;
  const valid = Array.isArray(rows) && rows.length === 1 && /^Comps Analyzed:/.test(rows[0].label)
    && Array.isArray(rows[0].values) && rows[0].values.length === 1
    && /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(rows[0].values[0])
    && Array.isArray(counts) && counts.length <= 1 && counts.every(value => /^\(\s*\d+\s*\)$/.test(value))
    && Array.isArray(observed.filters) && observed.filters.length === 4;
  if (!valid) throw Object.assign(new Error('Missing comp denominator or ambiguous expanded-count label'), {code:'COMP_HEADER_INCOMPLETE'});
  const denominator = Number(rows[0].values[0].replaceAll(',', ''));
  const expandedCount = counts.length ? Number(counts[0].match(/\d+/)[0]) : null;
  if (!Number.isSafeInteger(denominator) || denominator <= 0 || (expandedCount !== null && !Number.isSafeInteger(expandedCount))) {
    throw Object.assign(new Error('Invalid comp denominator or expanded count'), {code:'COMP_HEADER_INCOMPLETE'});
  }
  // ClosedCompCount is the number of expanded cards, observed to fall by one
  // when one card closes while the total source roster remains unchanged.
  return {denominator, filters:observed.filters, expandedCount};
}

export function parseCompCensus(rowIds) {
  if (!Array.isArray(rowIds) || !rowIds.length || rowIds.some(id => typeof id !== 'string' || !/^row_\d+$/.test(id))
    || new Set(rowIds).size !== rowIds.length) {
    throw Object.assign(new Error('Missing, duplicate or invalid source row IDs in the rendered comp census'),{code:'COMP_CENSUS_INVALID'});
  }
  const sourceIds = rowIds.map(id => id.slice(4));
  return {countMethod:'rendered-row-id-census',sourceIds,independentCount:sourceIds.length};
}

export function assertCompCensusMatches(expected, ...observedSets) {
  const validate = ids => Array.isArray(ids) && ids.length > 0 && ids.every(id => typeof id === 'string' && /^\d+$/.test(id))
    && new Set(ids).size === ids.length;
  if (!validate(expected) || observedSets.some(ids => !validate(ids) || JSON.stringify([...ids].sort()) !== JSON.stringify([...expected].sort()))) {
    throw Object.assign(new Error('Captured comp IDs or the final DOM census differ from the initial source census'),{code:'COMP_CENSUS_MISMATCH'});
  }
}

/** Fail closed with source evidence when a row disappears mid-read. */
export async function visitCensusedComp(page, id) {
  const row = page.locator('#row_' + id);
  try {
    await row.scrollIntoViewIfNeeded();
    await row.locator('.Comp_Title').waitFor({state:'visible'});
  } catch (cause) {
    // An ordinary slow title is not evidence that the source changed.
    if (await row.count() === 0) {
      throw Object.assign(new Error('A censused source comp disappeared: ' + id + '; discard this capture.'), {code:'COMP_CENSUS_MISMATCH',cause});
    }
    throw cause;
  }
}

/** The filter label can settle before the ranking list replaces its old rows. */
export async function awaitStableCompRoster(read, {
  timeoutMs=12_000, stableMs=2_000, pollMs=200,
  now=Date.now, pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
}={}) {
  const deadline=now()+timeoutMs;
  let previous='', unchangedSince=now();
  do {
    const ids=await read();
    const key=JSON.stringify(ids);
    if (key!==previous) { previous=key;unchangedSince=now(); }
    if (ids.length&&now()-unchangedSince>=stableMs) return parseCompCensus(ids);
    await pause(pollMs);
  } while (now()<deadline);
  throw Object.assign(new Error('Rendered comp rows did not settle after changing filters'),{code:'COMP_CENSUS_UNSTABLE'});
}

/** Independently visit the complete rendered source list before reading rows. */
export async function collectCompCensus(page) {
  await page.locator('.CompListContainer').waitFor({state:'visible'});
  const read = () => page.locator('.CompListContainer .CompRow').evaluateAll(rows => rows.map(row => row.id));
  const visited = new Set();
  let stablePasses = 0;
  for (let pass = 1; pass <= 8; pass++) {
    const before = parseCompCensus(await read());
    for (const id of before.sourceIds) {
      if (visited.has(id)) continue;
      await visitCensusedComp(page, id);
      visited.add(id);
    }
    await page.locator('#row_' + before.sourceIds.at(-1)).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    // Allow the scroll-triggered render to paint before taking the next DOM
    // census; source title waits above, not a fabricated total, establish load.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const after = parseCompCensus(await read());
    if (before.sourceIds.some(id => !after.sourceIds.includes(id))) throw Object.assign(new Error('A source row disappeared during DOM census'),{code:'COMP_CENSUS_MISMATCH'});
    const pageEnd = await page.evaluate(() => ({scrollY:window.scrollY,viewport:window.innerHeight,height:document.documentElement.scrollHeight}));
    const atEnd = pageEnd.scrollY + pageEnd.viewport >= pageEnd.height - 2;
    const unchanged = JSON.stringify(before.sourceIds) === JSON.stringify(after.sourceIds);
    stablePasses = atEnd && unchanged && after.sourceIds.every(id => visited.has(id)) ? stablePasses + 1 : 0;
    if (stablePasses >= 2) return {...after,passes:pass,stablePasses,loadedTitles:visited.size,pageEnd,
      capturedAt:new Date(Date.now()+28800000).toISOString().replace('Z','+08:00')};
  }
  throw Object.assign(new Error('The source row-ID census did not stabilize at the page end'),{code:'COMP_CENSUS_UNSTABLE'});
}

export function expectedEarlyLayout(early, declared, patch) {
  const levels=[4,5,6,7];
  if(!Array.isArray(early)||early.length!==levels.length)return false;
  if(early.every((row,i)=>row[0]?.length===levels[i]))return true;
  // Level is the displayed stage, not the number of deployed pieces.
  // 19.2's observed sponsored list can show fewer units (e.g. 3 at level 4).
  // Admit it only with all four source labels, never infer a missing position.
  return ['19.2','19.2b'].includes(patch)&&JSON.stringify(declared)===JSON.stringify(levels)&&
    early.every((row,i)=>Number.isInteger(row[0]?.length)&&row[0].length>0&&row[0].length<=levels[i]);
}

export function validateCompCapture(row, path, scope = null) {
  const id = row?.[0];
  if (!Array.isArray(row) || row.length !== 10 || typeof id !== 'string' || !/^\d+$/.test(id) || path?.id !== id
    || !row[1] || !/^[SABCD]$/.test(row[2]) || !row[3] || !row[4] || !Array.isArray(row[5]) || !row[5].length) throw Error('Incomplete comp row ' + id);
  if (row[5].some(u => !Array.isArray(u) || u.length !== 3 || typeof u[0] !== 'string' || !u[0] || ![0,1,2,3,4].includes(u[1]) || typeof u[2] !== 'string')) throw Error('Incomplete comp unit ' + id);
  if ([row[6],row[7]].some(v=>typeof v!=='string'||!/^\d+(\.\d+)?$/.test(v)) || +row[6] < 1 || +row[6] > 8 || +row[7] > 8) throw Error('Invalid comp averages ' + id);
  if ([row[8],row[9]].some(v => typeof v !== 'string' || !/^\d+(\.\d+)?%$/.test(v) || parseFloat(v) > 100) || parseFloat(row[8]) > parseFloat(row[9])) throw Error('Invalid comp outcome rates ' + id);
  if (!expectedEarlyLayout(path.early,path.earlySourceLevels,scope?.patch) || !Array.isArray(path.levelling) || path.levelling.length < 5) throw Error('Incomplete expanded comp ' + id);
  if (path.early.some(x => x.length !== 2 || !Array.isArray(x[0]) || x[0].some(u => typeof u !== 'string' || !u) || new Set(x[0]).size !== x[0].length
    || !/^\d+(\.\d+)?% Round Win Rate$/.test(x[1]) || parseFloat(x[1]) > 100)) throw Error('Missing or invalid early-board metric label ' + id);
  if (path.levelling.some(x => x.length !== 3 || !/^Lvl \d+$/.test(x[0]) || typeof x[1] !== 'string' || !x[1] || typeof x[2] !== 'string' || (x[2] !== '' && !/^\d+(\.\d+)?$/.test(x[2])))) throw Error('Incomplete levelling row ' + id);
  const roster=row[5].map(x=>x[0].replace(/^da_/,''));
  if (!Array.isArray(path.positions) || !reviewedCompInstances(row[5],scope?.patch,id) || path.positions.some(x => x.length !== 2 || !Number.isInteger(x[1]) || x[1] < 0 || x[1] > 27)) throw Error('Invalid position board ' + id);
  if (JSON.stringify([...roster].sort()) !== JSON.stringify(path.positions.map(x=>x[0]).sort()) || new Set(path.positions.map(x=>x[1])).size !== roster.length) throw Error('Position/roster mismatch ' + id);
  if(isReviewedTrickshot(row[5],scope?.patch,id)){
    const expected=instanceEvidence(path.positions);
    if(expected.length!==6||JSON.stringify(path.positionInstances)!==JSON.stringify(expected))
      throw Error('Unverified physical copies for source roster '+id);
  }
  if (scope) validatePathIdentities(row, path, scope);
}

/** Validate aliases without replacing the source's displayed form keys. */
export function validatePathIdentities(row, path, scope) {
  const dictionary = scope.pathDictionary;
  if (!['19.1c','19.2','19.2b'].includes(scope.patch) || !dictionary?.units?.length || !Array.isArray(dictionary.path_aliases)) throw Error('Path identities require a reviewed patch dictionary');
  if (['19.2','19.2b'].includes(scope.patch) && (dictionary.aliasReview?.patch!==scope.patch ||
    dictionary.aliasReview?.source!=='https://www.metatft.com/units/Seraphine19_Indie' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dictionary.aliasReview?.observedAt||''))) {
    throw Error('Path identities require a reviewed patch dictionary with 19.2 form evidence');
  }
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

/** A visible wrapper can precede loading of its four early boards. Wait
 * for real rows in the current panel without toggling it while loading. */
export async function waitForCompPanel(page,id) {
  const row=page.locator('#row_'+id+' .Comp_Title');
  const panel=page.locator('#Collapse_'+id);
  if(!(await panel.isVisible())) await row.click();
  const early=panel.locator('.CompEarlyOptions .CompOptionRow');
  try {
    await early.first().waitFor({state:'visible',timeout:45_000});
    await early.nth(3).waitFor({state:'visible',timeout:10_000});
  } catch(cause){
    throw Object.assign(new Error('Early guide did not load four visible boards for source comp '+id+'.'),{code:'COMP_EARLY_GUIDE_INCOMPLETE',cause});
  }
  return panel;
}

export function reviewedCompBoardLevel(team) {
  // Riot's Team Builder treats Baron as one unit using two team slots.
  return team.reduce((n,row)=>n+(/^da_baronnashor19$/i.test(row[0])?2:1),0);
}

// Verified on the provider's rendered 19.2b ranked card and its seven
// distinct positioning hexes. Never infer a hex or merge items between copies.
function isReviewedTrickshot(team,patch,id) {
  return patch==='19.2b' && id==='432041' && team.length===7 &&
    team.map(u=>String(u[0]).toLowerCase()).sort().join('|')===
    'da_braum19|da_braum19|da_draven19|da_draven19|da_gragas19|da_kaisa19|da_kaisa19';
}
export function reviewedCompInstances(team, patch, compId) {
  if(isReviewedTrickshot(team,patch,compId))return true;
  const grouped=new Map();
  for(const row of team||[]){
    const id=String(row[0]).toLowerCase(), found=grouped.get(id)||[];
    found.push(row);grouped.set(id,found);
  }
  return [...grouped].every(([id,rows])=>rows.length===1 ||
    (['19.2','19.2b'].includes(patch)&&id==='da_baronnashor19'&&rows.length===2&&rows[0][1]===rows[1][1]&&rows[0][2]===rows[1][2]));
}
export function instanceEvidence(positions){
  const counts=new Map();
  for(const [key] of positions)counts.set(key,(counts.get(key)||0)+1);
  return positions.filter(([key])=>counts.get(key)>1)
    .map(([sourceUnitKey,hex])=>({sourceUnitKey,hex,sourceInstanceId:sourceUnitKey+'@'+hex}));
}
export function exactPositionRoster(team, positions, patch, compId) {
  if(!Array.isArray(team)||!Array.isArray(positions)||!team.length||team.length!==positions.length)return false;
  const key=id=>String(id).toLowerCase().replace(/^da_/,'');
  const expected=team.map(row=>key(row[0])), observed=positions.map(row=>key(row[0]));
  return expected.every(id=>/^[a-z0-9_]+$/.test(id))&&reviewedCompInstances(team,patch,compId)&&
    JSON.stringify([...expected].sort())===JSON.stringify([...observed].sort())&&
    positions.every(row=>row.length===2&&Number.isInteger(row[1])&&row[1]>=0&&row[1]<=27)&&
    new Set(positions.map(row=>row[1])).size===expected.length;
}

/** Read only a provider-rendered planner populated by its exact ranked level option.
 * Never compose a board from separate per-unit hex frequencies. The new browser
 * page is separate from the census so the source panel remains unchanged. */
async function readExactPlannerBoard(page,id,team,scope,sample) {
  const planner=await page.context().newPage();
  let opened=null;
  try{
    planner.setDefaultTimeout(25_000);
    const response=await planner.goto('https://www.metatft.com/comps',{waitUntil:'domcontentloaded',timeout:45_000});
    if(!response?.ok() || /verify (?:that )?you are human|access denied|automated (?:requests|traffic).*blocked/i.test(await planner.locator('body').innerText())) throw Error('Ranked source browser requires manual validation or is unavailable.');
    await selectScope(planner,scope,{compPopulation:true,expectedPopulation:sample});
    const row=planner.locator('#row_'+id),portraitSource=()=>row.locator('.UnitsContainer img.Unit_img').evaluateAll(imgs=>imgs.map(i=>i.getAttribute('src')?.split('/').at(-1)?.replace(/\.png.*$/i,'').toLowerCase()).sort());
    const target=team.map(unit=>unit[0].toLowerCase()).sort();
    await visitCensusedComp(planner,id);
    if(JSON.stringify(await portraitSource())!==JSON.stringify(target))throw Error('The independently opened comp no longer has the same exact roster.');
    const panel=await waitForCompPanel(planner,id);
    const boardLevel=reviewedCompBoardLevel(team);
    const tabs=panel.locator('button[role=tab]:visible');
    const levels=await tabs.evaluateAll((buttons,n)=>buttons.flatMap((b,index)=>b.innerText.trim().split('\n')[0]==='Lvl '+n?[index]:[]),boardLevel);
    if(levels.length!==1)throw Error('The source has no unique finishing-level tab with this exact roster size.');
    await tabs.nth(levels[0]).click();
    const cards=panel.locator('.CompOptionRow:visible');
    await cards.first().waitFor({state:'visible'});
    const matching=await cards.evaluateAll((rows,target)=>rows.flatMap((row,idx)=>{
      const keys=[...row.querySelectorAll('img.Unit_img')].map(i=>i.getAttribute('src')?.split('/').at(-1)?.replace(/\.png.*$/i,'').toLowerCase()).sort();
      return JSON.stringify(keys)===JSON.stringify(target)?[idx]:[];
    }),target);
    if(matching.length!==1)throw Error('No unique exact roster option in the observed finishing level.');
    const origin=cards.nth(matching[0]).locator('a.TeambuilderLink');
    if(await origin.count()!==1)throw Error('No unique provider planner control for the exact finishing board.');
    const pagesBefore=new Set(planner.context().pages());
    await origin.click();
    const guideURL='https://www.metatft.com/team-builder';
    for(let i=0;i<24;i++){
      if(new URL(planner.url()).origin+new URL(planner.url()).pathname===guideURL){opened=planner;break;}
      opened=planner.context().pages().find(p=>!pagesBefore.has(p)&&p.url().startsWith(guideURL));
      if(opened)break;
      await planner.waitForTimeout(500);
    }
    if(!opened)throw Error('The provider planner did not open from the selected board.');
    const read=()=>opened.locator('polygon[id^="Hex_"]').evaluateAll(nodes=>nodes.flatMap(node=>{
      const img=node.parentElement.querySelector('image.UnitHexImage');
      const src=img?.getAttribute('href');
      const id=src?.split('/').at(-1)?.replace(/\.png.*$/i,'').toLowerCase().replace(/^da_/,'');
      return id?[[id,Number(node.id.slice(4))]]:[];
    }));
    for(let attempt=0;attempt<20;attempt++){
      const positions=await read();
      if(exactPositionRoster(team,positions,scope.patch,id))return {positions,source:'https://www.metatft.com/team-builder',selectedLevel:boardLevel,sourceRoster:target};
      await planner.waitForTimeout(500);
    }
    throw Error('The provider planner did not show all exact roster members on distinct valid hexes.');
  } catch(cause){
    throw Object.assign(new Error('Exact source position board unavailable for '+id+': '+cause.message),{code:'COMP_EXACT_POSITION_UNAVAILABLE',cause});
  } finally {if(opened&&opened!==planner)await opened.close();await planner.close()}
}

export function earlyReady(early){
  return Array.isArray(early)&&early.length===4&&early.every(([members,metric])=>
    Array.isArray(members)&&members.length&&members.every(Boolean)&&new Set(members).size===members.length&&
    /^\d+(\.\d+)?% Round Win Rate$/.test(metric)&&parseFloat(metric)<=100);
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
  // The source denominator can arrive after the row shells. Expanded-card
  // counts are optional here and are never used as a total roster count.
  try {
    await page.waitForFunction(() => {
      const rows = Array.from(document.querySelectorAll('.DataInfoRow')).filter(row => /^Comps Analyzed:/.test(row.innerText.trim()));
      if (rows.length !== 1) return false;
      const values = rows[0].querySelectorAll('.DataInfoNumber');
      if (values.length !== 1) return false;
      const denominator = values[0].innerText.trim();
      return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(denominator) && Number(denominator.replaceAll(',', '')) > 0;
    }, null, {timeout: 30_000});
  } catch (error) {
    const visible = await readRawHeader();
    visible.renderedRowShells = await page.locator('.CompRow').count();
    throw new Error('The comp sample denominator did not become visible within 30 seconds: ' + JSON.stringify(visible), {cause: error});
  }
  await awaitStableCompRoster(()=>page.locator('.CompListContainer .CompRow').evaluateAll(rows=>rows.map(row=>row.id)));
  const censusAtStart = await collectCompCensus(page);
  const initialHeader = await readHeader();
  const header = {denominator:initialHeader.denominator,filters:initialHeader.filters,
    independentCount:censusAtStart.independentCount,countMethod:censusAtStart.countMethod};
  for (const value of ['Ranked',scope.patch,scope.window]) if(!header.filters.includes(value)) throw Error('Unexpected comps scope: '+value);
  if(!header.filters.some(x=>x.replace(/\s/g,'')===(scope.rankLabel||scope.rank).replace(/\s/g,''))) throw Error('Unexpected rank scope');
  const ids = censusAtStart.sourceIds;
  const rows=[],paths=[];
  for(const id of ids){
    // CompRow placeholders exist before their titles/details are lazy-loaded.
    // Waiting on an unattached child alone cannot scroll its parent into view.
    await visitCensusedComp(page, id);
    await waitForCompPanel(page,id);
    const readPanel=()=>page.evaluate(id=>{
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
      const visibleLines=e.innerText.split('\n').map(s=>s.trim()).filter(Boolean);
      // Only accept a single contiguous, exact run of the four rendered
      // Early header labels. UI tabs and the independently rendered levelling
      // history cannot be used as a substitute for those labels.
      const earlyHeaders=['Lvl 4','Lvl 5','Lvl 6','Lvl 7'];
      const matches=visibleLines.flatMap((_,i)=>earlyHeaders.every((label,j)=>visibleLines[i+j]===label)?[i]:[]);
      const path={id,...(matches.length===1?{earlySourceLevels:[4,5,6,7]}:{}),early:Array.from(e.querySelectorAll('.CompEarlyOptions .CompOptionRow')).map(n=>[
        Array.from(n.querySelectorAll('img.Unit_img')).map(i=>key(i.getAttribute('src')).replace(/^da_/,'')),
        [n.querySelector('.CompOptionStatNumber')?.textContent.trim(),n.innerText.trim().split('\n').at(-1)].join(' ')]),
        levelling:Array.from(e.querySelectorAll('.levelcontainer')).map(n=>[n.querySelector('.stage')?.textContent.trim(),n.querySelector('.level')?.textContent.trim(),n.querySelector('.rolls')?.textContent.trim()||'']),
        positions:Array.from(e.querySelectorAll('polygon[id^="Hex_"]')).filter(n=>n.parentElement.querySelector('image.UnitHexImage')).map(n=>[
          key(n.parentElement.querySelector('image.UnitHexImage').getAttribute('href')).replace(/^da_/,''),Number(n.id.replace('Hex_',''))])};
      return {row,path};
    },id);
    // Visible card shells may precede the actual portraits and percentages.
    // Each retry is an atomic re-read of the same expanded comp.
    let captured=await readPanel();
    for(let retry=0;retry<8&&!earlyReady(captured.path.early);retry++){
      await page.waitForTimeout(500);
      captured=await readPanel();
    }
    const {row,path}=captured;
    if(!earlyReady(path.early))throw Error('Incomplete early boards '+id+': '+JSON.stringify(path.early));
    if(['19.2','19.2b'].includes(scope.patch) && !exactPositionRoster(row[5],path.positions,scope.patch,id)){
      const board=await readExactPlannerBoard(page,id,row[5],scope,header.denominator);
      path.positions=board.positions;
      path.positionSource={url:board.source,selectedLevel:board.selectedLevel,sourceRoster:board.sourceRoster};
      console.log('Verified exact rendered planner positions for source comp '+id+' ('+board.positions.length+' units).');
    }
    const copies=instanceEvidence(path.positions);
    if(copies.length)path.positionInstances=copies;
    validateCompCapture(row,path,scope);
    if(copies.length)console.log('Verified independent source positions for comp '+id+' ('+copies.length+' physical copies).');
    rows.push(row);paths.push(path);
  }
  const censusAtFinish = await collectCompCensus(page);
  assertCompCensusMatches(ids,censusAtFinish.sourceIds,rows.map(row=>row[0]),paths.map(path=>path.id));
  const end=await readHeader();
  if(header.denominator!==end.denominator||JSON.stringify(header.filters)!==JSON.stringify(end.filters)) throw Error('Source changed during comp capture; retain previous complete capture');
  if(end.expandedCount!==header.independentCount) throw Error('The visible expanded-card count does not match every independently censused source ID');
  const capturedAt=new Date(Date.now()+28800000).toISOString().replace('Z','+08:00');
  const common={source,retrievedDate:capturedAt.slice(0,10),timezone:'Asia/Taipei',patch:scope.patch,queue:'Ranked',rank:scope.rank,rankMembers:scope.rankMembers,window:scope.window,
    method:'Playwright rendered public DOM; independent row-ID census before and after capture; every source ID expanded.',notes:'Roster count comes from a separate fully scrolled DOM ID census, not a source-reported total. The expanded-card UI count is a final cross-check. The same source IDs and page denominator must remain unchanged. No unobserved late boards added.'};
  return {observed_count:header.independentCount,
    comps:{...common,capturedAt,compsAnalyzed:header.denominator,columns:['id','title','tier','tags','traits','units','avgPlacement','playersPerLobby','winRate','top4Rate'],rows},
    paths:{...common,rows:paths},evidence:{header,countMethod:censusAtStart.countMethod,sourceIds:[...ids],censusAtStart,censusAtFinish,
      expanded:end.expandedCount,earlyBoards:paths.reduce((n,p)=>n+p.early.length,0)}};
}
