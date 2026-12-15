import {assertCurrentPatch,verifyPatchCoverage} from './coverage.mjs';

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

export async function selectScope(page, scope) {
  await page.locator('.StatsFilterContainer .FilterElement').first().waitFor({state:'visible'});
  await readReviewedFilters(page,scope);
  const expected=['Ranked',scope.patch,scope.window,'Emerald+'];
  for(let index=0;index<4;index++) {
    const controls=page.locator('.StatsFilterContainer .FilterElement');
    if(await controls.count()!==4) throw Error('Source filter structure changed');
    const current=(await controls.nth(index).innerText()).replace(/\s+/g,' ').trim();
    if(current.replace(/\s/g,'')===expected[index].replace(/\s/g,''))continue;
    await controls.nth(index).click();
    const menu=page.getByRole('menu');await menu.waitFor({state:'visible'});
    if(index===3){
      const desired=new Set(['Emerald','Diamond','Master','Grandmaster','Challenger']);
      const actual=await menu.getByRole('menuitem').evaluateAll(rows=>rows.filter(r=>r.querySelector('input[type="checkbox"]')).map(r=>({label:r.querySelector('.FilterCheckboxText')?.textContent.trim(),checked:r.querySelector('input').checked})));
      if(![...desired].every(name=>actual.some(r=>r.label===name)))throw Error('Missing rank filters');
      for(const row of actual){if(row.checked!==desired.has(row.label))await menu.getByRole('menuitem').filter({has:page.locator('.FilterCheckboxText').filter({hasText:new RegExp('^'+row.label+'$')})}).click();}
      const apply=menu.getByRole('menuitem').filter({hasText:/^Apply$/});
      await apply.click();
    }else{
      const label=expected[index];
      const target=menu.getByRole('menuitem').filter({has:page.locator('.FilterCheckboxText').filter({hasText:new RegExp('^'+label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')})});
      if(await target.count()!==1)throw Error('Exact filter not available: '+label);
      await target.click();
    }
    await page.getByRole('menu').waitFor({state:'hidden'});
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
  return verifyPatchCoverage(scope,values[2],{observedPatch:values[1],at:new Date()});
}
