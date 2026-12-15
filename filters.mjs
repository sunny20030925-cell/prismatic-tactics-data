import {assertCurrentPatch,verifyPatchCoverage} from './coverage.mjs';

export async function selectScope(page, scope) {
  await page.locator('.StatsFilterContainer .FilterElement').first().waitFor({state:'visible'});
  const original=await page.locator('.StatsFilterContainer .FilterElement').allTextContents();
  if(original.length!==4)throw Error('Source filter structure changed');
  assertCurrentPatch(scope,original[1]);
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
  const values=await page.locator('.StatsFilterContainer .FilterElement').allTextContents();
  if(JSON.stringify(values.map(x=>x.replace(/\s/g,'')))!==JSON.stringify(expected.map(x=>x.replace(/\s/g,''))))throw Error('Filter selection did not take effect');
  return verifyPatchCoverage(scope,values[2],{observedPatch:values[1],at:new Date()});
}
