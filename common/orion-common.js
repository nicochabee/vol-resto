'use strict';
/* Orion Aeroventures — code commun des applications Vol-… (météo, géo, horaires, carte de base, stockage Orion). Chargé avant app.js. */
const $=id=>document.getElementById(id);
// Clé navigateur Google Places (New) : restreinte par référent HTTP (orion-aeroventures.com) et limitée à Places API (New) dans la console Google.
const GKEY_DEFAULT='AIzaSyAL_MzHM9k71SLdP6ot3QS9eUEZcyba__o';
const getGKey=()=>GKEY_DEFAULT;
const LS={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const WALK_KMH=4.8,BIKE_KMH=15,DETOUR=1.3,OVERHEAD_MIN=12; // détour réseau routier, taxi+montée+descente
let AP=null;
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

async function loadAP(){if(AP)return AP;const r=await fetch(window.AP_URL||'data/airports.json');AP=(await r.json()).map(a=>({code:a[0],name:a[1],lat:a[2],lon:a[3],city:a[4],reg:a[5],rwy:a[6],surf:a[7],elev:a[8],rws:a[9]||[],wrwy:a[10]||0}));return AP}
const OVERPASS2=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function inPoly(lat,lon,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [yi,xi]=poly[i],[yj,xj]=poly[j];if((yi>lat)!==(yj>lat)&&lon<(xj-xi)*(lat-yi)/(yj-yi)+xi)c=!c}return c}
// ---------- stockage privé sur Orion (mes ajouts, configuration), protégé par mot de passe ----------
const ORION_API='https://orion-aeroventures.com/wp-json/vol-resto/v1/store/';
async function store(name,method,body){const t=LS.get('vrtoken','');if(!t)return null;
  const r=await fetch(ORION_API+name,{method:method||'GET',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  if(!r.ok)throw new Error(r.status===401?'Mot de passe refusé':'Orion '+r.status);return r.json()}
// ---------- météo (Open-Meteo, gratuit, sans clé) ----------
const LEVELS=[[925,2500],[850,4800],[800,6400],[700,9900],[600,14000],[500,18300]]; // hPa -> pieds approx.
const WX_ICON=(c,day)=>c===0?(day===0?'🌙':'☀️'):c===1?(day===0?'🌙':'🌤️'):c===2?'⛅':c===3?'☁️':c<=48?'🌫️':c<=57?'🌦️':c<=67?'🌧️':c<=77?'🌨️':c<=82?'🌧️':c<=86?'🌨️':'⛈️';
const WX_TXT=(c,day)=>c===0?(day===0?'Ciel dégagé':'Ensoleillé'):c===1?(day===0?'Généralement dégagé':'Généralement ensoleillé'):c===2?'Partiellement nuageux':c===3?'Généralement nuageux / couvert':c<=48?'Brouillard':c<=55?'Bruine':c<=57?'Bruine verglaçante':c===61?'Pluie légère':c===63?'Pluvieux':c===65?'Forte pluie':c<=67?'Pluie verglaçante':c===71?'Neige légère':c===73?'Neigeux':c<=77?'Neige forte / grains':c<=82?'Averses':c<=86?'Averses de neige':'Orages';
async function fetchWx(pts){ // pts: [{lat,lon}] -> tableau de réponses (même ordre) ou null
  const out=[];
  const vars=['is_day','wind_direction_10m','dew_point_2m','cloud_cover_low','cloud_cover_mid','temperature_2m','weather_code','cloud_cover','visibility','wind_speed_10m','wind_gusts_10m','precipitation_probability'];
  for(const [h] of LEVELS){vars.push('wind_speed_'+h+'hPa','wind_direction_'+h+'hPa')}
  for(let i=0;i<pts.length;i+=40){const ch=pts.slice(i,i+40);
    const u='https://api.open-meteo.com/v1/forecast?latitude='+ch.map(p=>p.lat.toFixed(3)).join(',')+'&longitude='+ch.map(p=>p.lon.toFixed(3)).join(',')+'&hourly='+vars.join(',')+'&wind_speed_unit=kn&timezone=GMT&forecast_days=7';
    const r=await fetch(u);if(!r.ok)throw new Error('Open-Meteo '+r.status);const j=await r.json();out.push(...(Array.isArray(j)?j:[j]));}
  return out;
}
function hIdx(w,utc){const t0=Date.parse(w.hourly.time[0]+'Z');const i=Math.round((utc.getTime()-t0)/3600e3);return i>=0&&i<w.hourly.time.length?i:-1}
function windAt(w,i,altFt){ // -> {u,v} composantes (vers où souffle le vent), en kt
  if(i<0)return null;const pts=LEVELS.map(([h,f])=>{const sp=w.hourly['wind_speed_'+h+'hPa'][i],d=w.hourly['wind_direction_'+h+'hPa'][i];return sp==null||d==null?null:{f,u:-sp*Math.sin(rad(d)),v:-sp*Math.cos(rad(d))}}).filter(Boolean);
  if(!pts.length)return null;let lo=pts[0],hi=pts[pts.length-1];
  for(let k=0;k<pts.length-1;k++)if(altFt>=pts[k].f&&altFt<=pts[k+1].f){lo=pts[k];hi=pts[k+1]}
  const t=hi.f===lo.f?0:Math.min(1,Math.max(0,(altFt-lo.f)/(hi.f-lo.f)));
  return{u:lo.u+(hi.u-lo.u)*t,v:lo.v+(hi.v-lo.v)*t};
}
function bearing(a,b,c,d){const y=Math.sin(rad(d-b))*Math.cos(rad(c)),x=Math.cos(rad(a))*Math.sin(rad(c))-Math.sin(rad(a))*Math.cos(rad(c))*Math.cos(rad(d-b));return(Math.atan2(y,x)*180/Math.PI+360)%360}
function groundSpeed(tas,track,wd){ // wd={u,v}: vent qui souffle vers (u est,v nord)
  if(!wd)return tas;const tr=rad(track),tu=Math.sin(tr),tv=Math.cos(tr);
  const along=wd.u*tu+wd.v*tv,cross=-wd.u*tv+wd.v*tu; // along>0 = vent arrière
  const s=Math.max(0,tas*tas-cross*cross);return Math.max(40,Math.sqrt(s)+along);
}
function wxAt(w,i){if(!w||i<0)return null;const h=w.hourly,g=k=>h[k][i];return{day:g('is_day'),wd:g('wind_direction_10m'),td:g('dew_point_2m'),low:g('cloud_cover_low'),mid:g('cloud_cover_mid'),code:g('weather_code'),t:g('temperature_2m'),cloud:g('cloud_cover'),vis:g('visibility'),ws:g('wind_speed_10m'),gust:g('wind_gusts_10m'),pop:g('precipitation_probability')}}
function ceilFt(x){if(x.low!=null&&x.low>=50&&x.t!=null&&x.td!=null)return Math.max(0,Math.round((x.t-x.td)*400/100)*100);return null}
function ceilTxt(x){const c=ceilFt(x);if(c!=null)return 'plafond ~'+c+' pi AGL';if(x.mid!=null&&x.mid>=50)return 'plafond moyen (> 6 500 pi)';return 'pas de plafond bas'}
function wxLevel(x){if(!x)return null;const cf=ceilFt(x);if(cf!=null&&cf<1000)return'bad';if(cf!=null&&cf<2500&&x.code<51)return'warn';if(x.code>=95||x.code>=65||(x.vis!=null&&x.vis<5000)||x.gust>=30)return'bad';if(x.code>=51||(x.vis!=null&&x.vis<8000)||x.cloud>=95||x.gust>=22)return'warn';return'ok'}
function wxHtml(x){if(!x)return'<span class="apm">Météo n/d</span>';const lv=wxLevel(x),sm=x.vis==null?'':(x.vis>=16000?'>10':(x.vis/1609).toFixed(x.vis<8000?1:0));
  return`<b>${WX_ICON(x.code,x.day)} ${WX_TXT(x.code,x.day)}</b> · ${Math.round(x.t)}°C<span class="dot ${lv}"></span><br>vent ${x.wd!=null?String(Math.round(x.wd)).padStart(3,'0')+'° ':''}${Math.round(x.ws)}${x.gust>x.ws+4?'G'+Math.round(x.gust):''} kt${sm?' · vis '+sm+' SM':''} · ${ceilTxt(x)} (estimé)`}
const SURF=c=>{c=(c||'').toUpperCase();return/ASP|BIT/.test(c)?'asphalte':/CON/.test(c)?'béton':/WAT/.test(c)?'eau 🛥️':/GRS|TURF|GRASS/.test(c)?'gazon':/GRV|GRAVEL|DIRT|GVL/.test(c)?'gravier/terre':c?c.toLowerCase():'?'};
function rwyHtml(a,x){
  const list=a.rws.slice(0,3).map(r=>`${esc(r[0])}/${esc(r[1])} ${r[2]} pi ${SURF(r[3])}`).join(' · ');
  let best='';
  if(x&&x.wd!=null&&x.ws!=null){let b=null;for(const r of (a.rws.some(q=>!/WAT/i.test(q[3]||''))?a.rws.filter(q=>!/WAT/i.test(q[3]||'')):a.rws)){for(const [id,h] of [[r[0],r[4]],[r[1],r[5]]]){if(h==null)continue;const rel=rad(x.wd-h),hw=x.ws*Math.cos(rel),cw=Math.abs(x.ws*Math.sin(rel));if(!b||hw>b.hw)b={id,hw,cw}}}
    if(b)best=` · <b>piste ${esc(b.id)}</b> : ${b.hw>=0?'face '+Math.round(b.hw):'arrière '+Math.round(-b.hw)} kt, travers ${Math.round(b.cw)} kt`}
  return`<div class="apm">🛬 ${list}${best}</div>`}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function gcPts(a,b,n=48){const f=x=>rad(x),p1=f(a.lat),l1=f(a.lon),p2=f(b.lat),l2=f(b.lon);
  const d=2*Math.asin(Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2));if(!d)return[[a.lat,a.lon],[b.lat,b.lon]];
  const out=[];for(let i=0;i<=n;i++){const t=i/n,A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d);
    const x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);
    out.push([Math.atan2(z,Math.hypot(x,y))*180/Math.PI,Math.atan2(y,x)*180/Math.PI])}return out}
// Carte de base partagée : fonds OSM/Topo/Satellite/OpenTopoMap, sectionnelle FAA et OpenAIP (si clé).
function baseMap(id){
  const MAP=L.map(id,{worldCopyJump:true,zoomControl:true});
    const esri=s=>L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/'+s+'/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:16,maxZoom:18,attribution:'Tiles © Esri'});
    const base={'OSM':L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(MAP),'Topo':esri('World_Topo_Map'),'Satellite':esri('World_Imagery'),'OpenTopoMap':L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxNativeZoom:17,maxZoom:18,subdomains:'abc',attribution:'© OpenStreetMap, SRTM | © OpenTopoMap'})};
    const ov={};const faa=L.tileLayer('https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/VFR_Sectional/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:12,minZoom:4,maxZoom:11,opacity:.9,attribution:'FAA VFR Sectional'});
    ov['Sectionnelle VFR FAA (É.-U., zoom ≤ 11)']=faa;
    const k=LS.get('oaipkey','');
    if(k){const oa=L.tileLayer('https://api.tiles.openaip.net/api/data/openaip/{z}/{x}/{y}.png?apiKey='+encodeURIComponent(k),{maxZoom:18,opacity:.95,attribution:'© OpenAIP (CC BY-NC)'}).addTo(MAP);ov['VFR OpenAIP (espaces aériens, aéroports)']=oa}
    L.control.layers(base,ov,{collapsed:true}).addTo(MAP);return MAP}

// Sélection des destinations atteignables (présélection, météo/vent prévus, durée de vol, ETA). Partagée par toutes les apps Vol-…
// o : {dep, dtUtc, maxh, tas, altFt, manual, incSea} ; st(msg) : callback d'état.
async function planCandidates(o,st){
  const {dep,dtUtc,maxh,tas,altFt,manual}=o;
  // 1) présélection large (vent arrière de 60 kt possible)
  const preNm=Math.max(0,(maxh*60-OVERHEAD_MIN)/60*(tas+60));
  let cands=AP.filter(a=>a!==dep&&(a.rwy>=2500||(o.incSea&&a.wrwy>=2500))).map(a=>({...a,nm:distNm(dep.lat,dep.lon,a.lat,a.lon)})).filter(a=>a.nm<=preNm&&a.nm>5);
  cands.sort((a,b)=>b.rwy-a.rwy);const preTotal=cands.length;cands=cands.slice(0,200);
  if(!cands.length)throw new Error('Aucun aéroport dans cette portée (piste ≥ 2500 pi).');
  // 2) météo et vent prévus
  let wx=null,wxNote='';
  st(`${preTotal} aéroports candidats, chargement de la météo prévue…`);
  try{wx=await fetchWx([dep,...cands])}catch(e){wxNote=' (météo indisponible : '+e.message+')'}
  const depW=wx?wx[0]:null;const depI=depW?hIdx(depW,dtUtc):-1;
  let windMode=manual!=null?`vent de face manuel ${manual} kt`:wx&&depI>=0?`vent prévu à ${altFt} pi (Open-Meteo)`:'sans vent';
  const kept=[];
  cands.forEach((a,k)=>{
    const w=wx?wx[k+1]:null;let gs=tas;const track=bearing(dep.lat,dep.lon,a.lat,a.lon);
    if(manual!=null)gs=Math.max(40,tas-manual);
    else if(w&&depI>=0){const est=a.nm/tas*3600e3/2;const mi=hIdx(w,new Date(dtUtc.getTime()+est));
      const w1=windAt(depW,depI,altFt),w2=windAt(w,mi,altFt);
      const wd=w1&&w2?{u:(w1.u+w2.u)/2,v:(w1.v+w2.v)/2}:(w1||w2);gs=groundSpeed(tas,track,wd)}
    const ft=a.nm/gs*60+OVERHEAD_MIN;
    if(ft>maxh*60)return;
    const eta=new Date(dtUtc.getTime()+ft*60e3);
    kept.push({a,w,gs:Math.round(gs),ft:Math.round(ft),eta,wxe:w?wxAt(w,hIdx(w,eta)):null});
  });
  if(!kept.length)throw new Error('Aucun aéroport atteignable dans ce temps de vol.');
  kept.sort((x,y)=>x.ft-y.ft);const sel=kept.slice(0,80);
  return{kept,sel,windMode,wxNote,preTotal};
}

// TAF + METAR (aviationweather.gov, via le relais Orion à cause du CORS), seulement quand le départ est aujourd'hui.
async function tafHtml(code,sameDay){
  const link=`<a href="https://aviationweather.gov/data/taf/?ids=${encodeURIComponent(code)}" target="_blank" rel="noopener">Ouvrir sur aviationweather.gov</a>`;
  if(!sameDay)return'<span class="muted">TAF et METAR affichés seulement quand le départ est aujourd\'hui.</span> '+link;
  try{const r=await fetch('https://orion-aeroventures.com/wp-json/vol-resto/v1/wx/'+encodeURIComponent(code));if(!r.ok)throw new Error(r.status);const j=await r.json();const t=j.taf||'',m=j.metar||'';
    return(t.trim()||m.trim())?`<b>METAR</b><pre>${esc(m.trim()||'Aucun METAR')}</pre><b>TAF</b><pre>${esc(t.trim()||(j.err?'TAF momentanément indisponible (source météo occupée), réessayez dans un instant':'Aucun TAF pour cet aéroport'))}</pre>${link}`:`Pas de TAF/METAR pour ${esc(code)}. ${link}`}
  catch(e){return'TAF indisponible ici. '+link}}

// Fiche Google Places (New) : photos, avis récents, horaires. p={name,lat,lon,gid?} ; renvoie du HTML (clé publique du projet vol-resto-public).
async function gDetails(p){
  const key=getGKey();if(!key)return'Clé Google non configurée.';
  const ck=`gp|${p.gid||p.id}`;let g=LS.get(ck);
  if(!g||Date.now()-g.t>3*864e5){
    try{
      const mask='id,displayName,rating,userRatingCount,priceLevel,regularOpeningHours,photos,reviews,websiteUri,googleMapsUri,editorialSummary,formattedAddress';
      let res,j;
      if(p.gid){res=await fetch('https://places.googleapis.com/v1/places/'+encodeURIComponent(p.gid),{headers:{'X-Goog-Api-Key':key,'X-Goog-FieldMask':mask}});j=await res.json();if(!res.ok)throw new Error(j.error?.message||res.status);g={t:Date.now(),v:j}}
      else{res=await fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':mask.split(',').map(x=>'places.'+x).join(',')},
        body:JSON.stringify({textQuery:p.name,maxResultCount:1,locationBias:{circle:{center:{latitude:p.lat,longitude:p.lon},radius:150}}})});
        j=await res.json();if(!res.ok)throw new Error(j.error?.message||res.status);g={t:Date.now(),v:(j.places||[])[0]||null}}
      LS.set(ck,g);
    }catch(e){return'⚠️ Google : '+esc(e.message)}
  }
  const v=g.v;if(!v)return'Aucune fiche Google trouvée pour ce lieu.';
  const photos=(v.photos||[]).slice(0,8).map(ph=>`<img loading="lazy" alt="" src="https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=700&key=${encodeURIComponent(key)}">`).join('');
  const revs=(v.reviews||[]).slice().sort((a,b)=>(b.publishTime||'').localeCompare(a.publishTime||'')).map(rv=>`<div class="rev"><b>${'★'.repeat(rv.rating||0)}</b> <span class="muted">${esc(rv.relativePublishTimeDescription||'')} · ${esc(rv.authorAttribution?.displayName||'')}</span><div>${esc(rv.text?.text||rv.originalText?.text||'')}</div></div>`).join('');
  const links=`<div class="links">${v.googleMapsUri?`<a href="${esc(v.googleMapsUri)}" target="_blank" rel="noopener">Fiche Google (menu, photos)</a>`:''}${v.websiteUri?`<a href="${esc(v.websiteUri)}" target="_blank" rel="noopener">Site web</a>`:''}</div>`;
  return`<div>${v.rating?`<b>★ ${v.rating}</b> (${v.userRatingCount||0} avis)`:''} ${v.priceLevel?'· '+esc(v.priceLevel.replace('PRICE_LEVEL_','')):''}</div>
    <div class="muted">${esc(v.formattedAddress||'')}</div><div>${esc(v.editorialSummary?.text||'')}</div>
    ${photos?`<div class="photos">${photos}</div>`:''}${links}
    <h3>Horaires (Google)</h3><div class="muted">${(v.regularOpeningHours?.weekdayDescriptions||['Non disponibles']).map(esc).join('<br>')}</div>
    <h3>Avis récents</h3>${revs||'<div class="muted">Aucun avis.</div>'}<div class="muted">Google ne fournit que 5 avis par lieu ; ils sont triés du plus récent au plus ancien.</div>
    <div class="muted" style="margin-top:8px">Données © Google · OpenStreetMap · OurAirports</div>`;
}

// Bouton « Préparer ce vol » : ouvre Vol-Prépa avec départ, arrivée, heure locale, vitesse et altitude lus dans le formulaire de l'app courante.
function prepaBtn(arrCode){
  const raw=(($('dep')||{}).value||'').trim().toUpperCase();const a=AP&&AP.find(x=>x.code===raw||x.code==='K'+raw||(raw.length===3&&x.code==='C'+raw));
  const q=new URLSearchParams({dep:a?a.code:raw,arr:arrCode});const w=$('when')&&$('when').value,tas=$('tas')&&$('tas').value,alt=$('alt')&&$('alt').value;
  if(w)q.set('t',w);if(tas)q.set('tas',tas);if(alt)q.set('alt',alt);
  const base=/^(localhost|127\.)/.test(location.hostname)?'../prepa/':'../vol-prepa/';
  return `<a class="prepabtn" href="${base}?${q}">🧭 Préparer ce vol</a>`}
