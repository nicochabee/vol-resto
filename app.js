'use strict';
const $=id=>document.getElementById(id);
const LS={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const WALK_KMH=4.8,BIKE_KMH=15,DETOUR=1.3,OVERHEAD_MIN=12; // détour réseau routier, taxi+montée+descente
const OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
const DEFAULT_AC=[{n:'CGJDP – 2500 RPM FT Cruise',tas:150},{n:'CGJDP – 2600 RPM FT Cruise',tas:153},{n:'CGJDP – 2400 RPM FT Cruise',tas:147},{n:'CGJDP – 2700 RPM FT Cruise',tas:156},{n:'CGJDP – 1950 RPM FT Cruise',tas:125}];
let AP=null,aircraft=LS.get('aircraft',DEFAULT_AC);

// ---------- géo ----------
const rad=x=>x*Math.PI/180;
function distNm(a,b,c,d){const R=3440.065,dl=rad(c-a),dn=rad(d-b);const h=Math.sin(dl/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
function distM(a,b,c,d){return distNm(a,b,c,d)*1852}
// fuseau approximatif (Amérique du Nord) : offset UTC en heures, avec heure d'été
function nthSunday(y,m,n){const d=new Date(Date.UTC(y,m,1));const off=(7-d.getUTCDay())%7;return 1+off+7*(n-1)}
function isDST(utc){const y=utc.getUTCFullYear();const s=Date.UTC(y,2,nthSunday(y,2,2),7),e=Date.UTC(y,10,nthSunday(y,10,1),6);return utc>=s&&utc<e}
function tzOffset(lat,lon,utc){let o=lon>-52?-3.5:lon>-67.5?-4:lon>-87?-5:lon>-102?-6:lon>-115?-7:-8;if(lat>60&&lon>-67)o=-5;if(isDST(utc)&&o!==-3.5)o+=1;return o}
function localParts(utc,lat,lon){const o=tzOffset(lat,lon,utc);const l=new Date(utc.getTime()+o*3600e3);return{day:l.getUTCDay(),min:l.getUTCHours()*60+l.getUTCMinutes(),str:l.toISOString().slice(11,16),off:o}}
function fromLocalInput(v,lat,lon){const [d,t]=v.split('T');const [y,m,dd]=d.split('-').map(Number);const [h,mi]=t.split(':').map(Number);let u=new Date(Date.UTC(y,m-1,dd,h,mi));let o=tzOffset(lat,lon,u);u=new Date(u.getTime()-o*3600e3);return u}

// ---------- horaires OSM ----------
const DAYS={Mo:1,Tu:2,We:3,Th:4,Fr:5,Sa:6,Su:0};const DN=['Su','Mo','Tu','We','Th','Fr','Sa'];
function parseOH(s){ // -> [[day,startMin,endMin]] ou null si incompréhensible
  if(!s)return null;s=s.trim();if(s==='24/7')return[...Array(7).keys()].map(d=>[d,0,1440]);
  const iv=[];
  for(let rule of s.split(';')){rule=rule.trim();if(!rule)continue;
    if(/PH|SH|week|\[|easter|sunrise|sunset|"|\d{4}|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec/i.test(rule)&&!/^(Mo|Tu|We|Th|Fr|Sa|Su)/.test(rule))return null;
    if(/week|\[|easter|sunrise|sunset|"|\d{4}|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec/.test(rule))return null;
    const m=rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?)*)\s*(.*)$/);if(!m)return null;
    let days=[];
    if(m[1]){for(const p of m[1].split(',').filter(Boolean)){const [a,b]=p.split('-');let i=DAYS[a];days.push(i);if(b){while(i!==DAYS[b]){i=(i+1)%7;days.push(i)}}}}
    else days=[0,1,2,3,4,5,6];
    const t=m[2].trim();
    if(/^(off|closed)$/i.test(t)){for(const d of days)for(let k=iv.length-1;k>=0;k--)if(iv[k][0]===d)iv.splice(k,1);continue}
    if(!t||/^24\/7$/.test(t)){for(const d of days)iv.push([d,0,1440]);continue}
    for(const d of days)for(let k=iv.length-1;k>=0;k--)if(iv[k][0]===d&&iv[k].r)iv.splice(k,1);
    for(const seg of t.split(',')){const mm=seg.trim().match(/^(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)(\+)?$/);if(!mm)return null;
      const a=+mm[1]*60+ +mm[2];let b=+mm[3]*60+ +mm[4];if(b<=a)b+=1440;for(const d of days){const e=[d,a,b];e.r=1;iv.push(e)}}
  }
  return iv;
}
function openAt(iv,day,min){if(!iv)return null;for(const [d,a,b] of iv){if(d===day&&min>=a&&min<b)return true;if(b>1440&&d===(day+6)%7&&min+1440<b&&min+1440>=a)return true}return false}

// ---------- données ----------
async function loadAP(){if(AP)return AP;const r=await fetch('data/airports.json');AP=(await r.json()).map(a=>({code:a[0],name:a[1],lat:a[2],lon:a[3],city:a[4],reg:a[5],rwy:a[6],surf:a[7],elev:a[8]}));return AP}
async function overpass(q){let err;for(const u of OVERPASS){try{const r=await fetch(u,{method:'POST',body:'data='+encodeURIComponent(q)});if(r.ok)return await r.json();err=new Error('Overpass '+r.status)}catch(e){err=e}}throw err}
async function fetchPlaces(aps,radius,types){
  const out={},need=[];const key=a=>`pl|${a.code}|${radius}|${types}`;
  for(const a of aps){const c=LS.get(key(a));if(c&&Date.now()-c.t<7*864e5)out[a.code]=c.v;else need.push(a)}
  const re=`^(${types})$`;
  for(let i=0;i<need.length;i+=20){const ch=need.slice(i,i+20);
    $('status').textContent=`Recherche des restos… ${Math.min(i+20,need.length)}/${need.length}`;
    const q=`[out:json][timeout:60];(`+ch.map(a=>`nwr(around:${radius},${a.lat},${a.lon})["amenity"~"${re}"]["name"];`).join('')+`);out center tags;`;
    const j=await overpass(q);
    for(const a of ch)out[a.code]=[];
    for(const e of j.elements){const lat=e.lat??e.center?.lat,lon=e.lon??e.center?.lon;if(lat==null)continue;
      let best=null,bd=1e9;for(const a of ch){const d=distM(a.lat,a.lon,lat,lon);if(d<bd){bd=d;best=a}}
      if(bd>radius)continue;
      const t=e.tags;out[best.code].push({id:e.type+'/'+e.id,name:t.name,kind:t.amenity,cuisine:t.cuisine||'',oh:t.opening_hours||'',web:t.website||t['contact:website']||'',lat,lon,d:Math.round(bd)});}
    for(const a of ch)LS.set(key(a),{t:Date.now(),v:out[a.code]});
  }
  return out;
}

// ---------- recherche ----------
const KIND={restaurant:'🍽️ Resto',cafe:'☕ Café',bar:'🍺 Bar',pub:'🍺 Pub',fast_food:'🍔 Fast-food'};
$('form').addEventListener('submit',async ev=>{ev.preventDefault();
  const btn=$('go');btn.disabled=true;$('results').innerHTML='';
  try{
    await loadAP();
    const code=$('dep').value.trim().toUpperCase();
    const dep=AP.find(a=>a.code===code||a.code==='K'+code||(code.length===3&&a.code==='C'+code));
    if(!dep)throw new Error(`Aéroport « ${code} » introuvable (Canada/É.-U. seulement).`);
    const ac=aircraft[$('aircraft').value];const maxh=+$('maxh').value,wind=+$('wind').value;
    const walk=+$('maxwalk').value,bike=+$('maxbike').value;
    const tas=Math.max(60,ac.tas-wind);
    const maxNm=Math.max(0,(maxh*60-OVERHEAD_MIN)/60*tas);
    const dtUtc=fromLocalInput($('when').value,dep.lat,dep.lon);
    const reachM=Math.max(walk*WALK_KMH/60*1000,bike*BIKE_KMH/60*1000)/DETOUR;
    const types=[$('tRest').checked&&'restaurant',$('tCafe').checked&&'cafe',$('tBar').checked&&'bar|pub',$('tFast').checked&&'fast_food'].filter(Boolean).join('|');
    if(!types)throw new Error('Choisis au moins un type.');
    if(reachM<50)throw new Error('Distance à pied/vélo trop courte.');
    let cands=AP.filter(a=>a!==dep&&a.rwy>=2500).map(a=>({...a,nm:distNm(dep.lat,dep.lon,a.lat,a.lon)})).filter(a=>a.nm<=maxNm&&a.nm>5);
    cands.sort((a,b)=>b.rwy-a.rwy);const total=cands.length;cands=cands.slice(0,120);
    if(!cands.length)throw new Error('Aucun aéroport dans cette portée (piste ≥ 2500 pi).');
    $('status').textContent=`${total} aéroports dans la portée, recherche des restos…`;
    const places=await fetchPlaces(cands,Math.round(reachM),types);
    const res=[];
    for(const a of cands){
      const eta=new Date(dtUtc.getTime()+(a.nm/tas*60+OVERHEAD_MIN)*60e3);const lp=localParts(eta,a.lat,a.lon);
      const list=[];
      for(const p of places[a.code]||[]){
        const straight=p.d*DETOUR;const wm=Math.round(straight/1000/WALK_KMH*60),bm=Math.round(straight/1000/BIKE_KMH*60);
        const okW=wm<=walk,okB=bike>0&&bm<=bike;if(!okW&&!okB)continue;
        const iv=parseOH(p.oh);const op=iv?openAt(iv,lp.day,lp.min):null; // true/false/null
        if(op===false&&$('onlyOpen').checked)continue;
        list.push({...p,wm,bm,okW,op});
      }
      if(!list.length)continue;
      list.sort((x,y)=>(y.op===true)-(x.op===true)||x.d-y.d);
      res.push({a,eta:lp.str,ft:Math.round(a.nm/tas*60+OVERHEAD_MIN),list,nOpen:list.filter(l=>l.op===true).length});
    }
    res.sort((x,y)=>y.nOpen-x.nOpen||y.list.length-x.list.length||x.a.nm-y.a.nm);
    render(res,dep,total,cands.length);
  }catch(e){$('status').textContent='⚠️ '+e.message}
  btn.disabled=false;
});
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
let RES=[];
function render(res,dep,total,tested){RES=res;
  $('status').textContent=`${res.length} destinations avec resto à proximité (${tested} aéroports testés sur ${total} dans la portée${total>tested?' – les plus longues pistes d\'abord':''}). Horaires OSM : « ? » = non renseigné.`;
  $('results').innerHTML=res.map((r,i)=>{const a=r.a;
    return `<div class="ap"><div class="aph" data-i="${i}"><div><b>${esc(a.code)}</b> ${esc(a.name)}<div class="apm">${esc(a.city||'')} · ${Math.round(a.nm)} NM · piste ${a.rwy} pi (${esc(a.surf||'?')})</div></div>
    <div style="text-align:right"><div>${Math.floor(r.ft/60)}h${String(r.ft%60).padStart(2,'0')} · ETA ${r.eta}</div><div class="apm"><span class="b-ok">${r.nOpen} ouverts</span> · ${r.list.length} total</div></div></div><div class="rl" id="rl${i}" hidden></div></div>`}).join('');
  document.querySelectorAll('.aph').forEach(h=>h.onclick=()=>{const i=h.dataset.i,el=$('rl'+i);if(!el.innerHTML)el.innerHTML=RES[i].list.map((p,j)=>`<div class="r" data-i="${i}" data-j="${j}"><div><b>${esc(p.name)}</b><div class="apm">${KIND[p.kind]||p.kind}${p.cuisine?' · '+esc(p.cuisine.replace(/;/g,', ')):''}</div></div><div style="text-align:right;white-space:nowrap">${p.okW?'🚶 '+p.wm+' min':''} ${bikeTxt(p)}<div class="apm ${p.op===true?'b-ok':p.op===false?'b-bad':'b-warn'}">${p.op===true?'Ouvert':p.op===false?'Fermé':'Horaire ?'}</div></div></div>`).join('');
    el.hidden=!el.hidden;el.querySelectorAll('.r').forEach(r=>r.onclick=()=>openPlace(RES[r.dataset.i],RES[r.dataset.i].list[r.dataset.j]))});
}
const bikeTxt=p=>(+$('maxbike').value>0&&p.bm<=+$('maxbike').value)?'🚲 '+p.bm+' min':'';

// ---------- fiche (Google Places New) ----------
const sheet=$('sheet');
$('closeSheet').onclick=()=>sheet.classList.add('hidden');
async function openPlace(r,p){
  const body=$('sheetBody');sheet.classList.remove('hidden');
  const gm=`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;
  const base=`<h2>${esc(p.name)}</h2><div class="muted">${esc(r.a.code)} · ${KIND[p.kind]||p.kind} · 🚶 ${p.wm} min · 🚲 ${p.bm} min · arrivée ~${r.eta} (heure locale approx.)</div>
    <div class="muted">Horaires OSM : ${esc(p.oh||'non renseignés')}</div>
    <div class="links"><a href="${gm}" target="_blank" rel="noopener">Ouvrir dans Maps</a>${p.web?`<a href="${esc(p.web)}" target="_blank" rel="noopener">Site / menu</a>`:''}</div><div id="gp" class="muted" style="margin-top:12px">Chargement…</div>`;
  body.innerHTML=base;
  const key=LS.get('gkey','');
  if(!key){$('gp').innerHTML='Ajoute une clé Google Places dans ⚙️ Réglages pour voir photos, avis et horaires détaillés.';return}
  const ck=`gp|${p.id}`;let g=LS.get(ck);
  if(!g||Date.now()-g.t>3*864e5){
    try{
      const res=await fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,
        'X-Goog-FieldMask':'places.id,places.displayName,places.rating,places.userRatingCount,places.priceLevel,places.regularOpeningHours,places.photos,places.reviews,places.websiteUri,places.googleMapsUri,places.editorialSummary,places.formattedAddress'},
        body:JSON.stringify({textQuery:p.name,maxResultCount:1,locationBias:{circle:{center:{latitude:p.lat,longitude:p.lon},radius:150}}})});
      const j=await res.json();if(!res.ok)throw new Error(j.error?.message||res.status);
      g={t:Date.now(),v:(j.places||[])[0]||null};LS.set(ck,g);
    }catch(e){$('gp').textContent='⚠️ Google : '+e.message;return}
  }
  const v=g.v;if(!v){$('gp').textContent='Aucune fiche Google trouvée pour ce lieu.';return}
  const photos=(v.photos||[]).slice(0,8).map(ph=>`<img loading="lazy" alt="" src="https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=700&key=${encodeURIComponent(key)}">`).join('');
  const revs=(v.reviews||[]).slice().sort((a,b)=>(b.publishTime||'').localeCompare(a.publishTime||'')).map(rv=>`<div class="rev"><b>${'★'.repeat(rv.rating||0)}</b> <span class="muted">${esc(rv.relativePublishTimeDescription||'')} · ${esc(rv.authorAttribution?.displayName||'')}</span><div>${esc(rv.text?.text||rv.originalText?.text||'')}</div></div>`).join('');
  const links=`<div class="links">${v.googleMapsUri?`<a href="${esc(v.googleMapsUri)}" target="_blank" rel="noopener">Fiche Google (menu, photos)</a>`:''}${v.websiteUri?`<a href="${esc(v.websiteUri)}" target="_blank" rel="noopener">Site web / menu</a>`:''}</div>`;
  $('gp').outerHTML=`<div>${v.rating?`<b>★ ${v.rating}</b> (${v.userRatingCount||0} avis)`:''} ${v.priceLevel?'· '+esc(v.priceLevel.replace('PRICE_LEVEL_','')):''}</div>
    <div class="muted">${esc(v.formattedAddress||'')}</div><div>${esc(v.editorialSummary?.text||'')}</div>
    ${photos?`<div class="photos">${photos}</div>`:''}${links}
    <h3>Horaires (Google)</h3><div class="muted">${(v.regularOpeningHours?.weekdayDescriptions||['Non disponibles']).map(esc).join('<br>')}</div>
    <h3>Avis récents</h3>${revs||'<div class="muted">Aucun avis.</div>'}<div class="muted">Google ne fournit que 5 avis par lieu ; ils sont triés du plus récent au plus ancien.</div>
    <div class="muted" style="margin-top:8px">Données © Google · OpenStreetMap · OurAirports</div>`;
}

// ---------- réglages ----------
function fillAc(){const sel=$('aircraft'),cur=sel.value;sel.innerHTML=aircraft.map((a,i)=>`<option value="${i}">${esc(a.n)} (${a.tas} kt)</option>`).join('');if(cur)sel.value=cur}
function drawAcList(){$('acList').innerHTML=aircraft.map((a,i)=>`<div class="acrow"><input data-k="n" data-i="${i}" value="${esc(a.n)}" style="flex:1"><input data-k="tas" data-i="${i}" type="number" value="${a.tas}" style="width:90px" inputmode="numeric"><button class="ghost" data-del="${i}" style="width:44px">🗑</button></div>`).join('');
  $('acList').querySelectorAll('input').forEach(inp=>inp.onchange=()=>{aircraft[inp.dataset.i][inp.dataset.k]=inp.dataset.k==='tas'?+inp.value:inp.value;LS.set('aircraft',aircraft);fillAc()});
  $('acList').querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{if(aircraft.length>1){aircraft.splice(+b.dataset.del,1);LS.set('aircraft',aircraft);drawAcList();fillAc()}})}
$('btnSettings').onclick=()=>{drawAcList();$('gkey').value=LS.get('gkey','');$('settings').classList.remove('hidden')};
$('closeSettings').onclick=()=>$('settings').classList.add('hidden');
$('addAc').onclick=()=>{aircraft.push({n:'Nouveau profil',tas:140});LS.set('aircraft',aircraft);drawAcList();fillAc()};
$('saveKey').onclick=()=>{LS.set('gkey',$('gkey').value.trim());$('settings').classList.add('hidden')};
$('clearCache').onclick=()=>{try{Object.keys(localStorage).filter(k=>/^(pl|gp)\|/.test(k)).forEach(k=>localStorage.removeItem(k))}catch(e){}$('status').textContent='Cache vidé.'};

// ---------- init ----------
fillAc();
const now=new Date(Date.now()+3600e3);now.setMinutes(0,0,0);
$('when').value=new Date(now.getTime()-now.getTimezoneOffset()*60e3).toISOString().slice(0,16);
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
