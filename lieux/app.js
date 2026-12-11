'use strict';
// Vol-Lieux : lieux d'intérêt près des aéroports (musées, histoire, nature, points de vue…). Utilise common/orion-common.js.
const LOCAL=/github\.io$/.test(location.hostname)||location.hostname==='localhost';
const DB=LOCAL?'data/':'https://nicochabee.github.io/vol-resto/lieux/data/';
window.AP_URL=LOCAL?'../data/airports.json':'https://nicochabee.github.io/vol-resto/data/airports.json';

const CATS={musee:{ic:'🏛️',n:'Musées & culture'},attr:{ic:'🎡',n:'Attractions'},hist:{ic:'🏰',n:'Histoire'},nat:{ic:'🌳',n:'Nature'},vue:{ic:'🔭',n:'Points de vue'},loisir:{ic:'⛳',n:'Loisirs'}};
const FREE=new Set(['nat','vue']); // accès libre quand aucun horaire n'est indiqué
const SUB={museum:'Musée',gallery:'Galerie d\'art',theatre:'Théâtre',arts_centre:'Centre d\'art',planetarium:'Planétarium',zoo:'Zoo',aquarium:'Aquarium',theme_park:'Parc d\'attractions',attraction:'Attraction',water_park:'Parc aquatique',castle:'Château',fort:'Fort',ruins:'Ruines',archaeological_site:'Site archéologique',battlefield:'Champ de bataille',aircraft:'Avion exposé',monument:'Monument',memorial:'Mémorial',viewpoint:'Point de vue',beach:'Plage',waterfall:'Chute',cave_entrance:'Grotte',hot_spring:'Source chaude',peak:'Sommet',national_park:'Parc national',nature_reserve:'Réserve naturelle',park:'Parc',garden:'Jardin',golf_course:'Golf',marina:'Marina'};
// enregistrement d'un lieu : [id,nom,cat,sous-type,lat,lon,distance(m),surAéroport,horaires,web,wikidata,score,aviation,placeIdGoogle]
const P=(p)=>({id:p[0],name:p[1],cat:p[2],sub:p[3],lat:p[4],lon:p[5],d:p[6],air:!!p[7],oh:p[8]||'',web:p[9]||'',wd:p[10]||'',sc:p[11]||0,av:!!p[12],gid:p[13]||''});

let DBINFO=undefined,SAMEDAY=false,RES=[],DEP=null,DBDATE=null;
async function dbInfo(){if(DBINFO!==undefined)return DBINFO;try{const r=await fetch(DB+'index.json');DBINFO=r.ok?await r.json():null}catch(e){DBINFO=null}return DBINFO}

async function fetchLieux(aps){
  const info=await dbInfo();if(!info)throw new Error('La base des lieux n\'est pas encore construite. Lance la mise à jour dans ⚙️ Réglages.');
  const out={},terms={};let idx=0;
  await Promise.all(Array.from({length:8},async()=>{while(idx<aps.length){const a=aps[idx++];
    try{const r=await fetch(`${DB}${a.code}.json`);if(r.status===404){out[a.code]=[];terms[a.code]=[];continue}if(!r.ok)throw new Error(r.status);const j=await r.json();out[a.code]=(j.p||[]).map(P);terms[a.code]=j.t||[]}
    catch(e){out[a.code]=[];terms[a.code]=[]}}}));
  DBDATE=info.updated;return out;
}

const wxRank=r=>({ok:0,warn:1,bad:2}[wxLevel(r.wxe)]??1);
const bikeTxt=p=>(+$('maxbike').value>0&&p.bm<=+$('maxbike').value)?'🚲 '+p.bm+' min':'';
const opCls=p=>p.op===true||p.free?'b-ok':p.op===false?'b-bad':'b-warn';
const opTxt=p=>p.op===true?'Ouvert':p.free?'Accès libre':p.op===false?'Fermé':'Horaire ?';

$('form').addEventListener('submit',async ev=>{ev.preventDefault();{const d=new Date(),p=n=>String(n).padStart(2,'0');SAMEDAY=($('when').value||'').slice(0,10)===`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`}
  const btn=$('go');btn.disabled=true;$('results').innerHTML='';
  try{
    await loadAP();
    const code=$('dep').value.trim().toUpperCase();
    const dep=AP.find(a=>a.code===code||a.code==='K'+code||(code.length===3&&a.code==='C'+code));
    if(!dep)throw new Error(`Aéroport « ${code} » introuvable (Canada/É.-U. seulement).`);
    const maxh=+$('maxh').value;
    const manual=$('wind').value.trim()===''?null:+$('wind').value;const altFt=+$('alt').value||5000;
    const walk=+$('maxwalk').value,bike=+$('maxbike').value;const tas=+$('tas').value;
    const dtUtc=fromLocalInput($('when').value,dep.lat,dep.lon);
    const cats=new Set([...document.querySelectorAll('#cats input:checked')].map(x=>x.value));
    if(!cats.size)throw new Error('Choisis au moins un type de lieu.');
    if(Math.max(walk*WALK_KMH,bike*BIKE_KMH)/60*1000/DETOUR<50)throw new Error('Distance à pied/vélo trop courte.');
    const notable=$('onlyNotable').checked;
    const {kept,sel,windMode,wxNote}=await planCandidates({dep,dtUtc,maxh,tas,altFt,manual,incSea:$('incSea').checked},m=>{$('status').textContent=m});
    $('status').textContent='Chargement des lieux…';
    const db=await fetchLieux(sel.map(k=>k.a));
    const res=[];
    for(const k of sel){const a=k.a;const lp=localParts(k.eta,a.lat,a.lon);const list=[];
      for(const p0 of db[a.code]||[]){
        if(!cats.has(p0.cat))continue;if(notable&&p0.sc<3&&!p0.air)continue;
        const straight=(p0.air?Math.min(p0.d,300):p0.d)*DETOUR;const wm=Math.round(straight/1000/WALK_KMH*60),bm=Math.round(straight/1000/BIKE_KMH*60);
        const okW=wm<=walk||p0.air,okB=bike>0&&bm<=bike;if(!okW&&!okB)continue;
        const iv=parseOH(p0.oh);let op=iv?openAt(iv,lp.day,lp.min):null;
        const free=!p0.oh&&FREE.has(p0.cat);
        if(op===false)continue;if(op==null&&!free&&!$('incUnk').checked)continue;
        list.push({...p0,wm,bm,okW,op,free});
      }
      if(!list.length)continue;
      list.sort((x,y)=>(y.air-x.air)||(y.sc-x.sc)||x.d-y.d);
      const ok=l=>l.op===true||l.free;
      const cc={};for(const l of list)cc[l.cat]=(cc[l.cat]||0)+1;
      res.push({a,lp,eta:lp.str,ft:k.ft,gs:k.gs,wxe:k.wxe,list,cc,nTop:list.filter(l=>l.sc>=4).length,airOk:list.filter(l=>l.air&&ok(l)).length,airAny:list.filter(l=>l.air).length,
        avia:list.filter(l=>l.av).length,score:list.slice(0,10).reduce((s,l)=>s+l.sc,0)});
    }
    const pri=r=>r.airOk?0:r.nTop?1:2;
    res.sort((x,y)=>(pri(x)-pri(y))||(wxRank(x)-wxRank(y))||y.score-x.score||x.ft-y.ft);
    render(res,dep,kept.length,sel.length,windMode+wxNote);
  }catch(e){$('status').textContent='⚠️ '+e.message}
  btn.disabled=false;
});

// ---------- carte ----------
let MAP=null,MLAYER=null,PLACES=null;const PLACE_ZOOM=12;
function goAp(i){const h=document.querySelector('.aph[data-i="'+i+'"]');if(!h)return;const box=h.closest('.ap');if($('rl'+i).hidden||!$('rl'+i).innerHTML)h.click();
  document.querySelectorAll('.ap.sel').forEach(x=>x.classList.remove('sel'));box.classList.add('sel');box.scrollIntoView({behavior:'smooth',block:'start'})}
function drawMap(res,dep){const el=$('map');
  if(typeof L==='undefined'){el.classList.add('hidden');return}
  el.classList.remove('hidden');$('legend').classList.remove('hidden');
  if(!MAP){MAP=baseMap('map');MAP.createPane('aptPane').style.zIndex=650;MAP.createPane('restoPane').style.zIndex=640;
    MAP.on('zoomend',()=>{if(!PLACES)return;if(MAP.getZoom()>=PLACE_ZOOM){if(!MAP.hasLayer(PLACES))PLACES.addTo(MAP)}else if(MAP.hasLayer(PLACES))PLACES.remove()})}
  if(MLAYER)MLAYER.remove();if(PLACES)PLACES.remove();MLAYER=L.layerGroup().addTo(MAP);PLACES=L.layerGroup();
  const COL={ok:'#80d572',warn:'#ddb837',bad:'#ff6b6b'};const bounds=[[dep.lat,dep.lon]];
  res.forEach((r,i)=>{const a=r.a;
    L.polyline(gcPts(dep,a),{color:'#E5007E',opacity:.6,weight:1.6}).addTo(MLAYER);bounds.push([a.lat,a.lon]);
    const lv=wxLevel(r.wxe);const fillC=r.nTop?'#80d572':'#7d8b93';const ring=lv?COL[lv]:'#fff';
    const m=r.airAny?L.marker([a.lat,a.lon],{pane:'aptPane',icon:L.divIcon({html:`<div class="apin ${r.airOk?'o':'c'}" style="border-color:${ring}">⭐</div>`,className:'',iconSize:[26,26],iconAnchor:[13,13]})}).addTo(MLAYER)
      :L.circleMarker([a.lat,a.lon],{pane:'aptPane',radius:7,color:ring,weight:3,fillColor:fillC,fillOpacity:1}).addTo(MLAYER);
    m.bindTooltip(a.code,{permanent:true,direction:'right',offset:[r.airAny?10:6,0],className:'apt'});
    m.on('click',()=>goAp(i));
    r.list.forEach((p,j)=>{
      const pm=L.marker([p.lat,p.lon],{pane:'restoPane',icon:L.divIcon({html:`<div class="rm ${p.op===true||p.free?'open':'unk'}${p.air?' air':''}">${CATS[p.cat].ic}</div>`,className:'',iconSize:[30,30],iconAnchor:[15,15]})}).addTo(PLACES);
      pm.bindTooltip(p.name,{direction:'top',offset:[0,-16],className:'apt'});
      pm.bindPopup(`<b>${esc(p.name)}</b><br>${esc(SUB[p.sub]||p.sub)} · ${esc(a.code)}<br>${p.air?'<b>🛩️ Sur l\'aéroport</b>':(p.okW?'🚶 '+p.wm+' min ':'')+bikeTxt(p)}<br>${opTxt(p)}<br><a data-pl="${i}-${j}">Voir la fiche</a>`);
      pm.on('popupopen',e=>{const l=e.popup.getElement().querySelector('[data-pl]');if(l)l.onclick=()=>{MAP.closePopup();openPlace(r,p)}})});
  });
  L.circleMarker([dep.lat,dep.lon],{pane:'aptPane',radius:9,color:'#fff',weight:3,fillColor:'#E5007E',fillOpacity:1}).addTo(MLAYER).bindTooltip(dep.code,{permanent:true,direction:'right',offset:[8,0],className:'apt'});
  MAP.invalidateSize();MAP.fitBounds(bounds,{padding:[40,40],maxZoom:10});if(MAP.getZoom()>=PLACE_ZOOM)PLACES.addTo(MAP);
}

// ---------- liste ----------
function render(res,dep,total,tested,note){RES=res;DEP=dep;drawMap(res,dep);
  $('status').textContent=`${res.length} destination${res.length>1?'s':''} avec des lieux d'intérêt.`;
  $('notes').textContent=`Base des lieux (OpenStreetMap) mise à jour le ${DBDATE}. Hypothèses de travail : ${tested} aéroports testés sur ${total} atteignables ; ${note}. Horaires OSM : « ? » = non renseigné ; les plages, parcs, points de vue et réserves sans horaire sont considérés en accès libre. Aéroports publics seulement (OurAirports). Sont listés d'abord les aéroports ayant un lieu ouvert sur place (⭐), puis ceux avec des lieux bien connus (fiche Wikipédia ou site officiel) ; météo favorable ensuite.`;
  $('results').innerHTML=res.map((r,i)=>{const a=r.a;
    const chips=Object.keys(CATS).filter(c=>r.cc[c]).map(c=>`<span class="chip">${CATS[c].ic} ${r.cc[c]}</span>`).join('');
    return `<div class="ap"><div class="aph" data-i="${i}"><div><span class="dot ${wxLevel(r.wxe)||''}" title="Météo à l\'arrivée"></span><b>${esc(a.code)}</b> ${esc(a.name)}<div class="apm">${esc(a.city||'')}${a.elev?' · élév. '+a.elev+' pi':''}</div>${rwyHtml(a,r.wxe)}<div class="apm wxl"><span class="muted">Prévu à l\'arrivée (~${r.eta} locale)</span><br>${wxHtml(r.wxe)}</div></div>
    <div style="text-align:right"><div>${Math.floor(r.ft/60)}h${String(r.ft%60).padStart(2,'0')} · ETA ${r.eta}</div><div class="apm">${Math.round(a.nm)} NM</div><div class="apm">${r.list.length} lieu${r.list.length>1?'x':''}</div><div>${chips}</div>${r.airOk?'<div class="airbadge">⭐ Lieu ouvert sur l\'aéroport</div>':r.airAny?'<div class="airbadge dim">⭐ Lieu sur l\'aéroport</div>':''}${r.avia?'<div><span class="chip av">✈️ Aviation</span></div>':''}</div></div><div class="rl" id="rl${i}" hidden></div></div>`}).join('');
  document.querySelectorAll('.aph').forEach(h=>h.onclick=()=>{const i=h.dataset.i,el=$('rl'+i);
    if(!el.innerHTML){el.innerHTML=prepaBtn(RES[i].a.code)+`<div class="taf" id="taf${i}">Chargement TAF/METAR…</div>`+RES[i].list.map((p,j)=>`<div class="r" data-i="${i}" data-j="${j}"><div><b>${p.air?'⭐ ':''}${CATS[p.cat].ic} ${esc(p.name)}</b><div class="apm">${p.air?'<b class="b-ok">Sur l\'aéroport</b> · ':''}${esc(SUB[p.sub]||p.sub)}${p.av?' · ✈️ aviation':''}${p.sc>=4?' · ⭐ bien connu':''}</div></div><div style="text-align:right;white-space:nowrap">${p.air?'🛩️ sur place':(p.okW?'🚶 '+p.wm+' min':'')+' '+bikeTxt(p)}<div class="apm ${opCls(p)}">${opTxt(p)}</div></div></div>`).join('');
      tafHtml(RES[i].a.code,SAMEDAY).then(h=>{$('taf'+i).innerHTML=h})}
    el.hidden=!el.hidden;if(!el.hidden&&MAP)MAP.flyTo([RES[i].a.lat,RES[i].a.lon],14,{duration:.6});
    el.querySelectorAll('.r').forEach(r=>r.onclick=()=>openPlace(RES[r.dataset.i],RES[r.dataset.i].list[r.dataset.j]))});
}

// ---------- fiche ----------
const sheet=$('sheet');$('closeSheet').onclick=()=>sheet.classList.add('hidden');
async function openPlace(r,p){
  if(MAP)MAP.flyTo([p.lat,p.lon],17,{duration:.6});
  sheet.classList.remove('hidden');
  const gm=`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;
  $('sheetBody').innerHTML=`<h2>${CATS[p.cat].ic} ${esc(p.name)}</h2><div class="muted">${esc(r.a.code)} · ${esc(SUB[p.sub]||p.sub)}${p.air?' · sur l\'aéroport':' · 🚶 '+p.wm+' min · 🚲 '+p.bm+' min'} · arrivée ~${r.eta} (heure locale approx.)</div>
    <div class="muted">Horaires OSM : ${esc(p.oh||(p.free?'accès libre (aucun horaire indiqué)':'non renseignés'))}</div>
    <div class="links"><a href="${gm}" target="_blank" rel="noopener">Ouvrir dans Maps</a>${p.web?`<a href="${esc(p.web)}" target="_blank" rel="noopener">Site officiel</a>`:''}${p.wd?`<a href="https://www.wikidata.org/wiki/${esc(p.wd)}" target="_blank" rel="noopener">Wikidata</a>`:''}</div><div id="gp" class="muted" style="margin-top:12px">Chargement…</div>`;
  const h=await gDetails(p);if($('gp'))$('gp').outerHTML='<div>'+h+'</div>';
}

// ---------- réglages ----------
$('btnSettings').onclick=async()=>{const i=await dbInfo();$('dbinfo').textContent=i?`Base des lieux : mise à jour le ${i.updated} — ${i.airports} aéroports, ${i.places} lieux.`:'Base des lieux : pas encore construite.';$('okey').value=LS.get('oaipkey','');$('vrtoken').value=LS.get('vrtoken','');$('settings').classList.remove('hidden')};
$('closeSettings').onclick=()=>$('settings').classList.add('hidden');
$('saveKey').onclick=async()=>{LS.set('oaipkey',$('okey').value.trim());
  const t=$('vrtoken').value.trim();if(t&&t!==LS.get('vrtoken',''))LS.set('vrtoken',t);
  try{if(LS.get('vrtoken','')){const c=await store('config');const d=(c&&c.data)||{};d.oaipkey=LS.get('oaipkey','');await store('config','PUT',d);$('status').textContent='Réglages enregistrés et synchronisés avec Orion.'}}
  catch(e){$('status').textContent='Synchro Orion impossible : '+e.message}
  $('settings').classList.add('hidden')};
$('clearCache').onclick=()=>{try{Object.keys(localStorage).filter(k=>/^(pl|gp)\|/.test(k)).forEach(k=>localStorage.removeItem(k))}catch(e){}$('status').textContent='Cache vidé.'};
// la clé OpenAIP enregistrée sur Orion est reprise à l'ouverture
(async()=>{if(!LS.get('vrtoken',''))return;try{const c=await store('config');if(c&&c.data&&c.data.oaipkey)LS.set('oaipkey',c.data.oaipkey)}catch(e){}})();

// ---------- init ----------
$('cats').innerHTML=Object.entries(CATS).map(([k,v])=>`<span><input type="checkbox" value="${k}" id="c-${k}" ${LS.get('lc-'+k,true)?'checked':''}> ${v.ic} ${v.n}</span>`).join('');
document.querySelectorAll('#cats input').forEach(x=>x.onchange=()=>LS.set('lc-'+x.value,x.checked));
const whenTxt=()=>{const v=$('when').value;if(!v){$('whenTxt').textContent='';return}const [d,t]=v.split('T'),[y,m,dd]=d.split('-').map(Number);const dt=new Date(Date.UTC(y,m-1,dd,12));$('whenTxt').textContent=new Intl.DateTimeFormat('fr-CA',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(dt)+' à '+t};
$('tas').value=LS.get('tas',125);$('tasv').textContent=$('tas').value;
$('alt').value=LS.get('alt',5000);const altUpd=()=>{$('altv').textContent=(+$('alt').value).toLocaleString('fr-CA');LS.set('alt',+$('alt').value)};altUpd();$('alt').oninput=altUpd;
['maxwalk:walkv:mw','maxbike:bikev:mb'].forEach(x=>{const [id,v,k]=x.split(':'),el=$(id);const saved=LS.get(k,null);if(saved!=null)el.value=saved;$(v).textContent=el.value;el.oninput=()=>{$(v).textContent=el.value;LS.set(k,+el.value)}});
$('incSea').checked=LS.get('incSea',false);$('incSea').onchange=()=>LS.set('incSea',$('incSea').checked);
$('onlyNotable').checked=LS.get('onlyNotable',false);$('onlyNotable').onchange=()=>LS.set('onlyNotable',$('onlyNotable').checked);
$('tas').oninput=()=>{$('tasv').textContent=$('tas').value;LS.set('tas',+$('tas').value)};
const now=new Date(Date.now()+3600e3);now.setMinutes(0,0,0);
$('when').value=new Date(now.getTime()-now.getTimezoneOffset()*60e3).toISOString().slice(0,16);
$('when').addEventListener('input',whenTxt);$('when').addEventListener('change',whenTxt);whenTxt();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
