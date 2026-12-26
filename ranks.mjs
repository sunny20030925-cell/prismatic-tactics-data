export const singles=['Iron','Bronze','Silver','Gold','Platinum','Emerald','Diamond','Master','Grandmaster','Challenger'];
export const targets=['Emerald+','All Ranks','Gold','Platinum','Emerald','Diamond','Silver','Bronze','Iron','Master','Grandmaster','Challenger'];
export function members(rank){
  if(!targets.includes(rank))throw Error('Unsupported rank '+rank);
  return rank==='All Ranks'?[...singles]:rank==='Emerald+'?singles.slice(5):[rank];
}
export function rankKey(rank){
  members(rank);
  return rank==='All Ranks'?'all':rank==='Emerald+'?'emerald-plus':rank.toLowerCase();
}
export function sameMembers(rank,list){
  const wanted=members(rank);
  return Array.isArray(list)&&list.length===wanted.length&&wanted.every(x=>list.includes(x));
}
export function rankFile(rank){return rank==='Emerald+'?'data/current.json':'data/ranks/'+rankKey(rank)+'/current.json';}
