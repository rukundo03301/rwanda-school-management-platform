// Finds people listed more than once on the staff list: the same name on two different accounts,
// whatever the word order, capital letters or accents ("Emmanuel Rurangirwa" = "RURANGIRWA Emmanuel").
export const nameKey=n=>String(n||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");
export function listedTwice(team){
 const by=new Map();
 for(const m of team){if(!m.active)continue;const k=nameKey(m.name);if(!k)continue;
  if(!by.has(k))by.set(k,{key:k,name:m.name,ids:new Set()});by.get(k).ids.add(m.auth_user_id);}
 return [...by.values()].filter(x=>x.ids.size>1).map(x=>({key:x.key,name:x.name,count:x.ids.size}));
}
