// Espaces aériens traversés : OpenAIP (clé gratuite à entrer une fois dans l'appareil). Sans clé : carte seulement.
(()=>{const TYPES={0:'Autre',1:'Zone réglementée (R)',2:'Zone dangereuse (D)',3:'Zone interdite (P)',4:'CTR',5:'TMZ',6:'RMZ',7:'TMA',8:'TRA',9:'TSA',10:'FIR',11:'UIR',12:'ADIZ',13:'ATZ',14:'MATZ',15:'Voie aérienne',16:'MTR',17:'Alerte',18:'Avertissement',19:'Zone protégée',20:'HTZ',21:'Vol à voile',22:'TRP',23:'TIZ',24:'TIA',25:'MTA',26:'CTA',27:'Secteur ACC',28:'Sport aérien',29:'Survol bas',30:'MRT',31:'TFR',32:'Secteur VFR',33:'Secteur FIS'};
const CLS=['A','B','C','D','E','F','G'];
const lim=l=>{if(!l)return'?';const v=l.value,u=l.unit,d=l.referenceDatum;if(u===6)return'FL'+v;const ft=u===0?Math.round(v*3.281):v;return d===0?(ft===0?'SFC':ft+' pi ASFC'):ft+' pi'};
const ftOf=l=>{if(!l)return null;if(l.unit===6)return l.value*100;return l.unit===0?l.value*3.281:l.value};
PREPA.register({id:'espaces',title:'Espaces aériens',icon:'🛡️',order:40,open:true,async run(ctx,box){
  const key=LS.get('oaipkey','');
  const form=`<form id="oaip" class="inline" style="display:flex;gap:8px;margin-top:8px"><input id="oaipk" placeholder="Clé API OpenAIP" style="flex:1" autocomplete="off"><button type="submit">Enregistrer</button></form>`;
  if(!key){box.innerHTML=`<div class="flag info">La liste des espaces aériens traversés demande une clé API gratuite d'OpenAIP (compte sur openaip.net, section « API Client »). Elle est gardée seulement sur cet appareil. La carte de la route montre déjà la sectionnelle FAA (États-Unis).</div>${form}`;
    box.querySelector('#oaip').onsubmit=e=>{e.preventDefault();const v=box.querySelector('#oaipk').value.trim();if(v){LS.set('oaipkey',v);location.reload()}};return'clé OpenAIP requise'}
  const pts=gcPts(ctx.dep,ctx.arr,Math.max(8,Math.round(ctx.nm/8)));const found=new Map();
  const call=async p=>{const r=await fetch(`https://api.core.openaip.net/api/airspaces?limit=100&pos=${p[0].toFixed(4)},${p[1].toFixed(4)}&dist=6000`,{headers:{'x-openaip-api-key':key}});if(!r.ok)throw new Error('OpenAIP '+r.status);return(await r.json()).items||[]};
  for(let i=0;i<pts.length;i+=4){const res=await Promise.all(pts.slice(i,i+4).map(p=>call(p).then(items=>({p,items}))));
    for(const {p,items} of res)for(const a of items){const g=a.geometry;if(!g||g.type!=='Polygon')continue;if(!inPoly(p[0],p[1],g.coordinates[0].map(c=>[c[1],c[0]])))continue;
      const lo=ftOf(a.lowerLimit),hi=ftOf(a.upperLimit);if(lo!=null&&lo>ctx.alt+500)continue;if(hi!=null&&hi<ctx.alt-500)continue;
      if(!found.has(a._id))found.set(a._id,{a,first:distNm(ctx.dep.lat,ctx.dep.lon,p[0],p[1])})}}
  const list=[...found.values()].filter(x=>![10,11].includes(x.a.type)).sort((x,y)=>x.first-y.first);
  box.innerHTML=list.length?`<table class="t"><tr><th>Après</th><th>Espace</th><th>Type</th><th>Classe</th><th>Limites</th></tr>${list.map(({a,first})=>`<tr><td>${Math.round(first)} NM</td><td>${esc(a.name||'')}</td><td>${esc(TYPES[a.type]||'Type '+a.type)}</td><td>${a.icaoClass!=null&&CLS[a.icaoClass]||''}</td><td>${lim(a.lowerLimit)} – ${lim(a.upperLimit)}</td></tr>`).join('')}</table><p class="apm">Espaces rencontrés à ${ctx.alt} pi (± 500 pi) le long de la route, échantillonnée tous les ~8 NM : un petit espace peut passer entre deux points. Source OpenAIP (CC BY-NC) : confirmer sur la carte officielle.</p>`:'<div class="flag ok">Aucun espace aérien contrôlé ou réglementé détecté sur la route à cette altitude.</div>';
  return list.length+' espace'+(list.length>1?'s':'')}})})();
