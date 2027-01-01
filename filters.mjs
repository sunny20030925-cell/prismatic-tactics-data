import {members,sameMembers} from './ranks.mjs';
import {assertCurrentPatch,measureWindow,reviewedWindow} from './coverage.mjs';

async function dateRows(menu) {
  const rows=menu.getByRole('menuitem');
  await rows.first().waitFor({state:'visible'});
  const choices=[];
  for(const row of await rows.all()){
    if(!await row.isVisible() || !await row.isEnabled())continue;
    const label=row.locator('.FilterCheckboxText');
    const text=await label.count()===1 ? label : row;
    const value=(await text.innerText()).replace(/\s+/g,' ').trim();
    if(reviewedWindow(value))choices.push({value,row});
  }
  return choices;
}

export async function readDateMenu(page, scope) {
  const controls=page.locator('.StatsFilterContainer .FilterElement');
  await controls.first().waitFor({state:'visible'});
  await readReviewedFilters(page,scope);
  await controls.nth(2).click();
  const menu=page.getByRole('menu');
  await menu.waitFor({state:'visible'});
  const choices=(await dateRows(menu)).map(item=>item.value);
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  await readReviewedFilters(page,scope);
  return choices;
}

export function isReviewedInitialScopeReady(scope, values) {
  if(!Array.isArray(values)||values.length!==4)throw Error('Source filter structure changed');
  const patch=String(values[1]).replace(/\s+/g,' ').trim();
  // Observed on the real runner before the public page finishes loading.
  // This label supplies no version evidence and must never be treated as one.
  if(patch==='Current Patch')return false;
  assertCurrentPatch(scope,patch);
  return true;
}

async function readReviewedFilters(page, scope) {
  let original=await page.locator('.StatsFilterContainer .FilterElement').allTextContents();
  if(!isReviewedInitialScopeReady(scope,original)){
    try {
      await page.waitForFunction(()=>{
        const controls=document.querySelectorAll('.StatsFilterContainer .FilterElement');
        return controls.length!==4||controls[1].innerText.replace(/\s+/g,' ').trim()!=='Current Patch';
      },null,{timeout:30_000});
    } catch(error) {
      const filters=await page.locator('.StatsFilterContainer .FilterElement').allTextContents();
      throw Object.assign(new Error('The visible patch control did not resolve its Current Patch loading label within 30 seconds: '+JSON.stringify(filters),{cause:error}),{code:'SCOPE_PATCH_LOADING'});
    }
    original=await page.locator('.StatsFilterContainer .FilterElement').allTextContents();
    if(!isReviewedInitialScopeReady(scope,original))throw Object.assign(new Error('The visible patch control returned to its loading label'),{code:'SCOPE_PATCH_LOADING'});
  }
  return original;
}

function visibleCompCount(label) {
  const count=String(label ?? '').replaceAll(',','').trim();
  return /^\d+$/.test(count) && Number.isSafeInteger(+count) && +count>0 ? +count : null;
}

export function narrowerCompPopulation(before, after) {
  const count0=visibleCompCount(before), count1=visibleCompCount(after);
  return count0!==null && count1!==null && count1<count0;
}

// Wait for data under the narrower population, not just the selected label.
// For the observed default Platinum+ → Emerald+ transition, the old board
// and its sample count stayed visible for several seconds after Apply.
const readCompCount=page=>page.evaluate(()=>document.body.innerText.match(/Comps Analyzed:\s*([\d,]+)/)?.[1]??null);

async function waitForCompPopulation(read,{before=null,differentFrom=null,expectedPopulation=null,now=Date.now,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  const deadline=now()+30_000;
  let last=null,since=now();
  do {
    const current=visibleCompCount(await read());
    if(current!==last){last=current;since=now();}
    if(current!==null && current!==differentFrom && (before===null||narrowerCompPopulation(before,current)) &&
      (expectedPopulation===null||relatedRankedPopulation(expectedPopulation,current)) && now()-since>=2000) return current;
    await pause(200);
  }while(now()<deadline);
  throw Object.assign(new Error('The rendered comp population did not settle after the ranked filter changed.'),{code:'SCOPE_COMP_POPULATION_UNVERIFIED'});
}
export {waitForCompPopulation};

export function relatedRankedPopulation(a,b) {
  a=visibleCompCount(a); b=visibleCompCount(b);
  // Pages update separately, so exact equality would reject normal drift.
  // This is an extra rejection guard; it never substitutes for exact filters.
  return a!==null && b!==null && Math.max(a,b)/Math.min(a,b)<=1.05;
}

const readRanks=menu=>menu.getByRole('menuitem').evaluateAll(rows=>rows.filter(r=>r.querySelector('input[type="checkbox"]')).map(r=>({label:r.querySelector('.FilterCheckboxText')?.textContent.trim(),checked:r.querySelector('input').checked})));
const selectedRanks=async menu=>(await readRanks(menu)).filter(x=>x.checked).map(x=>x.label);
export async function applyEmerald(menu,page,rank='Emerald+') {
  const desired=new Set(members(rank));
  const actual=await readRanks(menu);
  if(![...desired].every(name=>actual.some(r=>r.label===name)))throw Error('Missing rank filters '+JSON.stringify(actual));
  // Check requested ranks before deselecting the old ones. Never pass through
  // an empty selection, which some controls reset to the default.
  for(const enabled of [true,false]){
    for(const row of await readRanks(menu)){
      if(row.checked===enabled||desired.has(row.label)!==enabled)continue;
      const chip=menu.getByRole('menuitem').filter({has:page.locator('.FilterCheckboxText').filter({hasText:new RegExp('^'+row.label+'$')})});
      if(await chip.count()!==1||!await chip.isVisible()||!await chip.isEnabled())throw Error('Unavailable rank '+row.label);
      // Same accessible menu operation as Apply. Fixed ads can cover the last row.
      await chip.press('Enter');
      if((await selectedRanks(menu)).includes(row.label)!==enabled)throw Error('Rank did not toggle '+row.label);
    }
  }
  const got=await selectedRanks(menu);
  if(!sameMembers(rank,got))throw Error('Rank selection mismatch '+JSON.stringify(got));
  const apply=menu.getByRole('menuitem').filter({hasText:/^Apply$/});
  // Activate the visible menu item using its keyboard control. A sticky
  // advertisement can cover its pointer hit area without hiding the menu.
  if(await apply.count()!==1 || !await apply.isVisible() || !await apply.isEnabled()) throw Error('Exact Apply control unavailable');
  await apply.press('Enter');
}

export async function selectScope(page, scope, {compPopulation=false,expectedPopulation=null}={}) {
  await page.locator('.StatsFilterContainer .FilterElement').first().waitFor({state:'visible'});
  await readReviewedFilters(page,scope);
  const expected=['Ranked',scope.patch,scope.window,scope.rank];
  for(let index=0;index<4;index++) {
    const controls=page.locator('.StatsFilterContainer .FilterElement');
    if(await controls.count()!==4) throw Error('Source filter structure changed');
    const current=(await controls.nth(index).innerText()).replace(/\s+/g,' ').trim();
    if(index!==3 && current.replace(/\s/g,'')===expected[index].replace(/\s/g,''))continue;
    const checkPopulation=index===3&&compPopulation;
    const before=checkPopulation ? await waitForCompPopulation(()=>readCompCount(page)) : null;
    await controls.nth(index).click();
    const menu=page.getByRole('menu');await menu.waitFor({state:'visible'});
    if(index===3){
      const selected=await selectedRanks(menu);
      if(!sameMembers(scope.rank,selected)){
        await applyEmerald(menu,page,scope.rank);
        await menu.waitFor({state:'hidden'});
        if(before)await waitForCompPopulation(()=>readCompCount(page),{differentFrom:before,expectedPopulation});
        await controls.nth(index).click();
        await menu.waitFor({state:'visible'});
      }
      const checked=await selectedRanks(menu);
      if(!sameMembers(scope.rank,checked))throw Error('Visible filter readback mismatch '+JSON.stringify(checked));
      await page.keyboard.press('Escape');
      await menu.waitFor({state:'hidden'});
      expected[3]=(await controls.nth(index).innerText()).trim();
      if(!expected[3])throw Error('Empty rank caption');
      scope.rankLabel=expected[3];scope.checkedMembers=checked;
      console.log('Verified visible rank filter',scope.rank,expected[3],checked,await readCompCount(page));
      continue;
    }else if(index===2){
      const targets=(await dateRows(menu)).filter(item=>item.value===scope.window);
      if(targets.length!==1)throw Error('Exact enabled date filter not available: '+scope.window);
      await targets[0].row.click();
    }else{
      const label=expected[index];
      const target=menu.getByRole('menuitem').filter({has:page.locator('.FilterCheckboxText').filter({hasText:new RegExp('^'+label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')})});
      if(await target.count()!==1)throw Error('Exact filter not available: '+label);
      await target.click();
    }
    await page.getByRole('menu').waitFor({state:'hidden'});
    if(checkPopulation) await waitForCompPopulation(()=>readCompCount(page),{before});
  }
  // Closing a menu does not mean its reactive labels have settled yet.
  // This shared boundary applies to comps, units and items alike. An actual
  // different patch or changed control structure still reaches the hard gate.
  try {
    await page.waitForFunction(wanted=>{
      const values=Array.from(document.querySelectorAll('.StatsFilterContainer .FilterElement')).map(e=>e.innerText.replace(/\s/g,''));
      return values.length!==4||(values[1]!=='CurrentPatch'&&values[1]!==wanted[1])
        ||JSON.stringify(values)===JSON.stringify(wanted);
    },expected.map(value=>value.replace(/\s/g,'')),{timeout:30_000});
  } catch(error) {
    const filters=await page.locator('.StatsFilterContainer .FilterElement').allTextContents();
    throw Object.assign(new Error('The selected visible source filters did not settle within 30 seconds: '+JSON.stringify(filters),{cause:error}),{code:'SCOPE_FILTERS_LOADING'});
  }
  const values=await readReviewedFilters(page,scope);
  if(JSON.stringify(values.map(x=>x.replace(/\s/g,'')))!==JSON.stringify(expected.map(x=>x.replace(/\s/g,''))))throw Error('Filter selection did not take effect');
  if(expectedPopulation!==null) await waitForCompPopulation(()=>readCompCount(page),{expectedPopulation});
  return measureWindow(scope,values[2],{observedPatch:values[1],at:new Date()});
}

// Reopen the actual rank menu after the row sweep. A changed label alone
// does not prove the data refreshed, so also require a stable population.
export async function readPageSample(page, scope) {
  const controls=page.locator('.StatsFilterContainer .FilterElement');
  await controls.nth(3).click();
  const menu=page.getByRole('menu');
  await menu.waitFor({state:'visible'});
  const checked=await selectedRanks(menu);
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  if(!sameMembers(scope.rank,checked))throw Error('Page rank changed '+scope.rank);
  const filters=(await readReviewedFilters(page,scope)).map(v=>v.trim());
  const expected=[scope.queue,scope.patch,scope.window,scope.rankLabel];
  if(filters.some((v,i)=>v.replace(/\s/g,'')!==expected[i].replace(/\s/g,'')))throw Error('Page scope changed');
  const denominator=await waitForCompPopulation(()=>readCompCount(page));
  return {at:new Date().toISOString(),filters,checked,denominator};
}
