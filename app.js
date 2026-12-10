'use strict';
const $=id=>document.getElementById(id);
// Clé navigateur Google Places (New) : restreinte par référent HTTP (orion-aeroventures.com) et limitée à Places API (New) dans la console Google.
const GKEY_DEFAULT='AIzaSyAL_MzHM9k71SLdP6ot3QS9eUEZcyba__o';
const getGKey=()=>GKEY_DEFAULT;
const LS={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const WALK_KMH=4.8,BIKE_KMH=15,DETOUR=1.3,OVERHEAD_MIN=12; // détour réseau routier, taxi+montée+descente
const OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
let AP=null;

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
async function loadAP(){if(AP)return AP;const r=await fetch('data/airports.json');AP=(await r.json()).map(a=>({code:a[0],name:a[1],lat:a[2],lon:a[3],city:a[4],reg:a[5],rwy:a[6],surf:a[7],elev:a[8],rws:a[9]||[],wrwy:a[10]||0}));return AP}
const OVERPASS2=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function overpass(q){let err;
  for(let t=0;t<OVERPASS2.length*2;t++){const u=OVERPASS2[t%OVERPASS2.length];
    try{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(q)});
      const txt=await r.text();
      if(r.ok&&txt.trim().startsWith('{')){const j=JSON.parse(txt);if(!j.remark||(j.elements&&j.elements.length))return j;err=new Error(j.remark.slice(0,100))}
      else err=new Error((r.ok?'réponse invalide':'HTTP '+r.status)+' : '+txt.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,100))}
    catch(e){err=e}
    await sleep(1200);}
  throw err;}
function inPoly(lat,lon,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [yi,xi]=poly[i],[yj,xj]=poly[j];if((yi>lat)!==(yj>lat)&&lon<(xj-xi)*(lat-yi)/(yj-yi)+xi)c=!c}return c}
async function fetchPlacesLive(aps,radius,types){
  const out={},need=[];const key=a=>`pl3|${a.code}|${radius}|${types}`;let failed=0,lastErr='';out._terms={};
  for(const a of aps){const c=LS.get(key(a));if(c&&Date.now()-c.t<7*864e5){out[a.code]=c.v;out._terms[a.code]=c.tm||[]}else need.push(a)}
  const re=`^(${types})$`,N=12,R2=radius+700;
  for(let i=0;i<need.length;i+=N){const ch=need.slice(i,i+N);
    $('status').textContent=`Recherche des restos… ${Math.min(i+N,need.length)}/${need.length}`;
    const around=(r,f)=>ch.map(a=>f(`around:${r},${a.lat},${a.lon}`)).join('');
    const q=`[out:json][timeout:50];(`+around(R2,x=>`nwr(${x})["amenity"~"${re}"]["name"];`)+`)->.r1;`
      +`(`+around(2500,x=>`way(${x})["aeroway"="aerodrome"];`)+`)->.ad;.ad map_to_area->.aa;nwr(area.aa)["amenity"~"${re}"]["name"]->.r2;`
      +`(`+around(2000,x=>`nwr(${x})["aeroway"="terminal"];`)+`)->.t;(.r1;.r2;);out center tags qt;.ad out geom qt;.t out center tags qt;`;
    let j;try{j=await overpass(q)}catch(e){failed+=ch.length;lastErr=e.message;for(const a of ch)out[a.code]=null;await sleep(2500);continue}
    const info={};for(const a of ch)info[a.code]={polys:[],terms:[],pl:[]};
    const nearest=(lat,lon,max)=>{let best=null,bd=1e9;for(const a of ch){const d=distM(a.lat,a.lon,lat,lon);if(d<bd){bd=d;best=a}}return bd<=max?best:null};
    const rest=[];
    for(const e of j.elements){const t=e.tags||{};
      if(t.aeroway==='aerodrome'&&e.geometry){const poly=e.geometry.map(g=>[g.lat,g.lon]);const c=poly.reduce((s,p)=>[s[0]+p[0]/poly.length,s[1]+p[1]/poly.length],[0,0]);const a=nearest(c[0],c[1],4000);if(a)info[a.code].polys.push(poly)}
      else if(t.aeroway==='terminal'){const lat=e.lat??e.center?.lat,lon=e.lon??e.center?.lon;if(lat==null)continue;const a=nearest(lat,lon,3000);if(a)info[a.code].terms.push([lat,lon])}
      else if(t.amenity)rest.push(e)}
    for(const e of rest){const lat=e.lat??e.center?.lat,lon=e.lon??e.center?.lon;if(lat==null)continue;const t=e.tags;
      let best=null,air=false;
      for(const a of ch){if(info[a.code].polys.some(p=>inPoly(lat,lon,p))){best=a;air=true;break}}
      if(!best){const a=nearest(lat,lon,R2);if(!a)continue;best=a}
      const inf=info[best.code];let d=distM(best.lat,best.lon,lat,lon);for(const [tl,tn] of inf.terms)d=Math.min(d,distM(tl,tn,lat,lon));
      if(!air&&d<=120&&inf.terms.length)air=true;
      if(!air&&d>radius)continue;
      inf.pl.push({id:e.type+'/'+e.id,name:t.name,kind:t.amenity,cuisine:t.cuisine||'',oh:t.opening_hours||'',web:t.website||t['contact:website']||'',lat,lon,d:Math.round(d),air});}
    for(const a of ch){out[a.code]=info[a.code].pl;out._terms[a.code]=info[a.code].terms;LS.set(key(a),{t:Date.now(),v:out[a.code],tm:info[a.code].terms})}
    await sleep(800);
  }
  if(failed&&failed===need.length)throw new Error('Serveurs Overpass indisponibles ('+lastErr+'). Réessaie dans quelques minutes.');
  out._failed=failed;return out;
}

// Base précalculée (data/restos/<CODE>.json, mise à jour mensuelle par GitHub Actions), repli sur Overpass en direct.
let DBINFO=undefined;
const DB_BASE=/github\.io$/.test(location.hostname)||location.hostname==='localhost'?'':'https://nicochabee.github.io/vol-resto/';
function goAp(i){const h=document.querySelector('.aph[data-i="'+i+'"]');if(!h)return;const box=h.closest('.ap');if($('rl'+i).hidden||!$('rl'+i).innerHTML)h.click();
  document.querySelectorAll('.ap.sel').forEach(x=>x.classList.remove('sel'));box.classList.add('sel');box.scrollIntoView({behavior:'smooth',block:'start'})}
async function dbInfo(){if(DBINFO!==undefined)return DBINFO;try{const r=await fetch(DB_BASE+'data/restos/index.json');DBINFO=r.ok?await r.json():null}catch(e){DBINFO=null}return DBINFO}
// ---------- stockage privé sur Orion (mes ajouts, configuration), protégé par mot de passe ----------
const ORION_API='https://orion-aeroventures.com/wp-json/vol-resto/v1/store/';
async function store(name,method,body){const t=LS.get('vrtoken','');if(!t)return null;
  const r=await fetch(ORION_API+name,{method:method||'GET',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  if(!r.ok)throw new Error(r.status===401?'Mot de passe refusé':'Orion '+r.status);return r.json()}
async function syncFromOrion(){if(!LS.get('vrtoken',''))return;
  try{const c=await store('config');if(c&&c.data&&c.data.oaipkey)LS.set('oaipkey',c.data.oaipkey);
    const m=await store('mes-ajouts');if(m)LS.set('vrmine',Array.isArray(m.data)?m.data:[]);
    const q=await store('manquants');if(q&&Array.isArray(q.data))try{LS.set('vrmiss',q.data.map(x=>({id:(x.google_place_id||'').slice(-12),name:x.name,type:x.type,lat:x.lat,lon:x.lon,airport:x.airport})))}catch(e){}}catch(e){console.warn('Synchro Orion :',e.message)}}
let MINEP=syncFromOrion();
const MKIND=t=>/cafe|coffee/.test(t)?'cafe':t==='bar'?'bar':t==='pub'?'pub':/fast_food|sandwich|hamburger|pizza_takeout/.test(t)?'fast_food':'restaurant';
function addMine(out,aps,radius,kinds){const mine=LS.get('vrmine',[]);const miss=LS.get('vrmiss',[]).filter(x=>!mine.some(m=>distM(m.lat,m.lon,x.lat,x.lon)<100)).map(x=>({id:'g'+x.id,name:x.name+' ⚠︎ non vérifié',kind:MKIND(x.type||''),lat:x.lat,lon:x.lon,airport:x.airport,unv:true}));
  mine.push(...miss);if(!mine.length)return;
  for(const a of aps){const list=out[a.code];if(!list)continue;const terms=(out._terms||{})[a.code]||[];const refs=terms.length?terms:[[a.lat,a.lon]];
    for(const m of mine){if(m.airport!==a.code||!kinds.has(m.kind))continue;
      const d=Math.round(Math.min(...refs.map(r=>distM(r[0],r[1],m.lat,m.lon))));const air=d<=(terms.length?120:250);
      if(!air&&d>radius)continue;
      const nn=m.name.toLowerCase().replace(/[^a-z0-9]/g,'');
      if(list.some(p=>!p.mine&&distM(p.lat,p.lon,m.lat,m.lon)<150&&(p.name.toLowerCase().replace(/[^a-z0-9]/g,'').includes(nn)||nn.includes(p.name.toLowerCase().replace(/[^a-z0-9]/g,'')))))continue;
      list.push({id:'mine'+m.id,name:m.name+(m.unv?'':' ★'),kind:m.kind,lat:m.lat,lon:m.lon,d,air,cuisine:m.cuisine||'',oh:m.oh||'',web:m.web||'',mine:true,unv:!!m.unv})}
    list.sort((x,y)=>x.d-y.d)}}
async function fetchPlaces(aps,radius,types){
  const info=await dbInfo();const out={_terms:{},_failed:0};const kinds=new Set(types.split('|'));let miss=[];
  if(!info){miss=aps}else{
    let idx=0;
    await Promise.all(Array.from({length:8},async()=>{while(idx<aps.length){const a=aps[idx++];
      try{const r=await fetch(`${DB_BASE}data/restos/${a.code}.json`);if(!r.ok)throw new Error(r.status);const j=await r.json();
        out._terms[a.code]=j.t||[];
        out[a.code]=(j.p||[]).filter(p=>kinds.has(p[2])&&(p[6]||p[5]<=radius)).map(p=>({id:p[0],name:p[1],kind:p[2],lat:p[3],lon:p[4],d:p[5],air:!!p[6],cuisine:p[7]||'',oh:p[8]||'',web:p[9]||''}))}
      catch(e){miss.push(a)}}}));
    out._dbDate=info.updated;
  }
  if(miss.length){$('status').textContent=`Base absente pour ${miss.length} aéroport(s), recherche en direct…`;
    const live=await fetchPlacesLive(miss,radius,types);
    for(const a of miss){out[a.code]=live[a.code];out._terms[a.code]=(live._terms||{})[a.code]||[]}
    out._failed=live._failed||0}
  await MINEP;addMine(out,aps,radius,kinds);
  return out;
}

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
// ---------- recherche ----------
const openTxt=r=>{const u=r.list.filter(l=>l.op==null).length;
  if(r.nOpen)return`<span class="b-ok">${r.nOpen} ouvert${r.nOpen>1?'s':''}</span>`;
  if(u)return`<span class="b-warn">0 confirmé · ${u} horaire ?</span>`;
  return'<span class="muted">0 ouvert</span>'};
const KIND={restaurant:'🍽️ Resto',cafe:'☕ Café',bar:'🍺 Bar',pub:'🍺 Pub',fast_food:'🍔 Fast-food'};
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
    const reachM=Math.max(walk*WALK_KMH/60*1000,bike*BIKE_KMH/60*1000)/DETOUR;
    const types=[$('tRest').checked&&'restaurant',$('tCafe').checked&&'cafe',$('tBar').checked&&'bar|pub',$('tFast').checked&&'fast_food'].filter(Boolean).join('|');
    if(!types)throw new Error('Choisis au moins un type.');
    if(reachM<50)throw new Error('Distance à pied/vélo trop courte.');
    // 1) présélection large (vent arrière de 60 kt possible)
    const preNm=Math.max(0,(maxh*60-OVERHEAD_MIN)/60*(tas+60));
    let cands=AP.filter(a=>a!==dep&&(a.rwy>=2500||($('incSea').checked&&a.wrwy>=2500))).map(a=>({...a,nm:distNm(dep.lat,dep.lon,a.lat,a.lon)})).filter(a=>a.nm<=preNm&&a.nm>5);
    cands.sort((a,b)=>b.rwy-a.rwy);const preTotal=cands.length;cands=cands.slice(0,200);
    if(!cands.length)throw new Error('Aucun aéroport dans cette portée (piste ≥ 2500 pi).');
    // 2) météo et vent prévus
    let wx=null,wxNote='';
    $('status').textContent=`${preTotal} aéroports candidats, chargement de la météo prévue…`;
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
    // 3) restos
    const places=await fetchPlaces(sel.map(k=>k.a),Math.round(reachM),types);const pf=places._failed||0;TERMS=places._terms||{};DBDATE=places._dbDate||null;
    const res=[];
    for(const k of sel){const a=k.a;const lp=localParts(k.eta,a.lat,a.lon);const list=[];
      for(const p of places[a.code]||[]){
        const straight=(p.air?Math.min(p.d,300):p.d)*DETOUR;const wm=Math.round(straight/1000/WALK_KMH*60),bm=Math.round(straight/1000/BIKE_KMH*60);
        const okW=wm<=walk||p.air,okB=bike>0&&bm<=bike;if(!okW&&!okB)continue;
        const iv=parseOH(p.oh);const op=iv?openAt(iv,lp.day,lp.min):null;
        if(op===false)continue;if(op==null&&!$('incUnk').checked)continue;
        list.push({...p,wm,bm,okW,op});
      }
      if(!list.length)continue;
      list.sort((x,y)=>(y.air&&y.op===true)-(x.air&&x.op===true)||(y.op===true)-(x.op===true)||(y.air===true)-(x.air===true)||x.d-y.d);
      res.push({a,lp,eta:lp.str,ft:k.ft,gs:k.gs,wxe:k.wxe,list,nOpen:list.filter(l=>l.op===true).length,airOpen:list.filter(l=>l.air&&l.op===true).length,airAny:list.filter(l=>l.air).length});
    }
    const pri=r=>r.airOpen?0:r.nOpen?1:2;
    res.sort((x,y)=>(pri(x)-pri(y))||(wxRank(x)-wxRank(y))||y.nOpen-x.nOpen||y.list.length-x.list.length||x.ft-y.ft);
    LASTR=[kept.length,sel.length,windMode+wxNote];render(res,dep,kept.length,sel.length,windMode+wxNote+(pf?` ; ⚠️ ${pf} aéroports non vérifiés (serveur occupé), relance pour compléter`:''));
  }catch(e){$('status').textContent='⚠️ '+e.message}
  btn.disabled=false;
});
const wxRank=r=>({ok:0,warn:1,bad:2}[wxLevel(r.wxe)]??1);
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
// ---------- carte (style carte des navigations Orion) ----------
let MAP=null,MLAYER=null,RESTO=null;const RESTO_ZOOM=12;
function gcPts(a,b,n=48){const f=x=>rad(x),p1=f(a.lat),l1=f(a.lon),p2=f(b.lat),l2=f(b.lon);
  const d=2*Math.asin(Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2));if(!d)return[[a.lat,a.lon],[b.lat,b.lon]];
  const out=[];for(let i=0;i<=n;i++){const t=i/n,A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d);
    const x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);
    out.push([Math.atan2(z,Math.hypot(x,y))*180/Math.PI,Math.atan2(y,x)*180/Math.PI])}return out}
function drawMap(res,dep){const el=$('map');
  if(typeof L==='undefined'){el.classList.add('hidden');return}
  el.classList.remove('hidden');$('legend').classList.remove('hidden');
  if(!MAP){MAP=L.map('map',{worldCopyJump:true,zoomControl:true});
    const esri=s=>L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/'+s+'/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:16,maxZoom:18,attribution:'Tiles © Esri'});
    const base={'OSM':L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(MAP),'Topo':esri('World_Topo_Map'),'Satellite':esri('World_Imagery'),'OpenTopoMap':L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxNativeZoom:17,maxZoom:18,subdomains:'abc',attribution:'© OpenStreetMap, SRTM | © OpenTopoMap'})};
    const ov={};const faa=L.tileLayer('https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/VFR_Sectional/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:12,minZoom:4,maxZoom:11,opacity:.9,attribution:'FAA VFR Sectional'});
    ov['Sectionnelle VFR FAA (É.-U., zoom ≤ 11)']=faa;
    const k=LS.get('oaipkey','');
    if(k){const oa=L.tileLayer('https://api.tiles.openaip.net/api/data/openaip/{z}/{x}/{y}.png?apiKey='+encodeURIComponent(k),{maxZoom:18,opacity:.95,attribution:'© OpenAIP (CC BY-NC)'}).addTo(MAP);ov['VFR OpenAIP (espaces aériens, aéroports)']=oa}
    L.control.layers(base,ov,{collapsed:true}).addTo(MAP);MAP.createPane('aptPane').style.zIndex=650;MAP.createPane('restoPane').style.zIndex=640;MAP.on('zoomend',()=>{if(!RESTO)return;if(MAP.getZoom()>=RESTO_ZOOM){if(!MAP.hasLayer(RESTO))RESTO.addTo(MAP)}else if(MAP.hasLayer(RESTO))RESTO.remove()})}
  if(MLAYER)MLAYER.remove();if(RESTO)RESTO.remove();MLAYER=L.layerGroup().addTo(MAP);RESTO=L.layerGroup();
  const COL={ok:'#80d572',warn:'#ddb837',bad:'#ff6b6b'};const bounds=[[dep.lat,dep.lon]];
  res.forEach((r,i)=>{const a=r.a;
    L.polyline(gcPts(dep,a),{color:'#E5007E',opacity:.6,weight:1.6}).addTo(MLAYER);bounds.push([a.lat,a.lon]);
    const lv=wxLevel(r.wxe);
    const fillC=r.nOpen?'#80d572':r.list.length?'#7d8b93':'#0F1F2D';
    const ring=lv?COL[lv]:'#fff';
    const m=r.airAny?L.marker([a.lat,a.lon],{pane:'aptPane',icon:L.divIcon({html:`<div class="apin ${r.airOpen?'o':'c'}" style="border-color:${ring}">🍽️</div>`,className:'',iconSize:[26,26],iconAnchor:[13,13]})}).addTo(MLAYER)
      :L.circleMarker([a.lat,a.lon],{pane:'aptPane',radius:7,color:ring,weight:3,fillColor:fillC,fillOpacity:1}).addTo(MLAYER);
    m.bindTooltip(a.code,{permanent:true,direction:'right',offset:[r.airAny?10:6,0],className:'apt'});
    m.on('click',()=>goAp(i));
    r.list.forEach((p,j)=>{const col=p.op===true?'#80d572':'#a1b0b8';const rad2=p.air?8:6;
      const pm=L.marker([p.lat,p.lon],{pane:'restoPane',icon:L.divIcon({html:`<div class="rm ${p.op===true?'open':'unk'}${p.air?' air':''}">${p.kind==='cafe'?'☕':p.kind==='bar'||p.kind==='pub'?'🍺':'🍴'}</div>`,className:'',iconSize:[30,30],iconAnchor:[15,15]})}).addTo(RESTO);
      pm.bindTooltip(p.name,{direction:'top',offset:[0,-16],className:'apt'});
      pm.bindPopup(`<b>${esc(p.name)}</b><br>${KIND[p.kind]||p.kind} · ${esc(a.code)}<br>${p.air?'<b>🛩️ Sur l\'aéroport</b>':(p.okW?'🚶 '+p.wm+' min ':'')+bikeTxt(p)}<br>${p.op===true?'Ouvert à l\'arrivée':'Horaire inconnu'}<br><a data-pl="${i}-${j}">Voir la fiche</a>`);
      pm.on('popupopen',e=>{const l=e.popup.getElement().querySelector('[data-pl]');if(l)l.onclick=()=>{MAP.closePopup();openPlace(r,p)}})});
  });
  L.circleMarker([dep.lat,dep.lon],{pane:'aptPane',radius:9,color:'#fff',weight:3,fillColor:'#E5007E',fillOpacity:1}).addTo(MLAYER).bindTooltip(dep.code,{permanent:true,direction:'right',offset:[8,0],className:'apt'});
  MAP.invalidateSize();MAP.fitBounds(bounds,{padding:[40,40],maxZoom:10});if(MAP.getZoom()>=RESTO_ZOOM)RESTO.addTo(MAP);
}
let SAMEDAY=false;let RES=[],DEP=null,TERMS={},LASTR=null,DBDATE=null;
function render(res,dep,total,tested,note){RES=res;DEP=dep;drawMap(res,dep);
  $('status').textContent=`${res.length} destinations avec resto.`;$('notes').textContent=`${DBDATE?'Base des restos (OpenStreetMap) mise à jour le '+DBDATE+'. ':'Restos cherchés en direct dans OpenStreetMap. '}Hypothèses de travail : ${tested} aéroports testés sur ${total} atteignables ; ${note}. Horaires OSM : « ? » = non renseigné. Aéroports publics seulement (OurAirports : code OACI/IATA ou fréquence publiée, sans mention « privé »). Seuls ceux avec au moins un resto ouvert (ou à horaire inconnu si coché) sont listés ; d'abord ceux avec un resto ouvert sur l'aéroport (🛩️🍽️), puis ceux avec un resto ouvert à proximité ; météo favorable ensuite.`;
  $('results').innerHTML=res.map((r,i)=>{const a=r.a;
    return `<div class="ap"><div class="aph" data-i="${i}"><div><span class="dot ${wxLevel(r.wxe)||''}" title="Météo à l\'arrivée"></span><b>${esc(a.code)}</b> ${esc(a.name)}<div class="apm">${esc(a.city||'')}${a.elev?' · élév. '+a.elev+' pi':''}</div>${rwyHtml(a,r.wxe)}<div class="apm wxl"><span class="muted">Prévu à l\'arrivée (~${r.eta} locale)</span><br>${wxHtml(r.wxe)}</div></div>
    <div style="text-align:right"><div>${Math.floor(r.ft/60)}h${String(r.ft%60).padStart(2,'0')} · ETA ${r.eta}</div><div class="apm">${Math.round(a.nm)} NM</div><div class="apm">${openTxt(r)} · ${r.list.length} total</div>${r.airOpen?'<div class="airbadge">🛩️🍽️ Resto ouvert sur l\'aéroport</div>':r.airAny?'<div class="airbadge dim">🛩️🍽️ Resto sur l\'aéroport</div>':''}</div></div><div class="rl" id="rl${i}" hidden></div></div>`}).join('');
  document.querySelectorAll('.aph').forEach(h=>h.onclick=()=>{const i=h.dataset.i,el=$('rl'+i);if(!el.innerHTML){el.innerHTML=`<div class="taf" id="taf${i}">Chargement TAF/METAR…</div><div class="gsrow"><button class="ghost gbtn" data-i="${i}">🔍 Resto manquant ? Compléter avec Google</button><span class="muted" id="gs${i}"></span></div>`+RES[i].list.map((p,j)=>`<div class="r" data-i="${i}" data-j="${j}"><div><b>${p.air?'🛩️ ':''}${esc(p.name)}</b><div class="apm">${p.air?'<b class="b-ok">Sur l\'aéroport</b> · ':''}${KIND[p.kind]||p.kind}${p.cuisine?' · '+esc(p.cuisine.replace(/;/g,', ')):''}</div></div><div style="text-align:right;white-space:nowrap">${p.air?'🛩️ sur place':(p.okW?'🚶 '+p.wm+' min':'')+' '+bikeTxt(p)}<div class="apm ${p.op===true?'b-ok':p.op===false?'b-bad':'b-warn'}">${p.op===true?'Ouvert':p.op===false?'Fermé':'Horaire ?'}</div></div></div>`).join('');loadTaf(i)}
    el.hidden=!el.hidden;if(!el.hidden&&MAP)MAP.flyTo([RES[i].a.lat,RES[i].a.lon],14,{duration:.6});el.querySelectorAll('.gbtn').forEach(b=>b.onclick=()=>googleSupplement(+b.dataset.i));el.querySelectorAll('.r').forEach(r=>r.onclick=()=>openPlace(RES[r.dataset.i],RES[r.dataset.i].list[r.dataset.j]))});
}
function openGoogle(periods,day,min){if(!periods||!periods.length)return null;const t=day*1440+min;
  for(const p of periods){if(!p.open)continue;if(!p.close)return true;const o=p.open.day*1440+(p.open.hour||0)*60+(p.open.minute||0);let c=p.close.day*1440+(p.close.hour||0)*60+(p.close.minute||0);if(c<=o)c+=10080;
    if((t>=o&&t<c)||(t+10080>=o&&t+10080<c))return true}return false}
const normName=n=>(n||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
async function googleSupplement(i){const r=RES[i],a=r.a,msg=$('gs'+i);const key=getGKey();
  if(!key){msg.textContent=' Clé Google non configurée.';return}
  msg.textContent=' Recherche Google…';
  try{
    const res=await fetch('https://places.googleapis.com/v1/places:searchNearby',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':'places.id,places.displayName,places.location,places.primaryType,places.regularOpeningHours,places.formattedAddress,places.websiteUri'},
      body:JSON.stringify({includedTypes:['restaurant','cafe','bar'],maxResultCount:20,locationRestriction:{circle:{center:{latitude:a.lat,longitude:a.lon},radius:1500}}})});
    const j=await res.json();if(!res.ok)throw new Error(j.error?.message||res.status);
    const have=new Set(r.list.map(p=>normName(p.name)));const terms=TERMS[a.code]||[];let added=0;
    const walk=+$('maxwalk').value,bike=+$('maxbike').value;
    for(const g of j.places||[]){const name=g.displayName?.text;if(!name||have.has(normName(name)))continue;
      const lat=g.location.latitude,lon=g.location.longitude;let d=distM(a.lat,a.lon,lat,lon);for(const [tl,tn] of terms)d=Math.min(d,distM(tl,tn,lat,lon));
      const addr=g.formattedAddress||'';const air=d<=250||/a[ée]roport|airport|aerodrome|aérodrome/i.test(name+' '+addr);
      const straight=(air?Math.min(d,300):d)*DETOUR;const wm=Math.round(straight/1000/WALK_KMH*60),bm=Math.round(straight/1000/BIKE_KMH*60);
      const okW=wm<=walk||air,okB=bike>0&&bm<=bike;if(!okW&&!okB)continue;
      const op=openGoogle(g.regularOpeningHours?.periods,r.lp.day,r.lp.min);if(op===false)continue;if(op==null&&!$('incUnk').checked)continue;
      const kind=g.primaryType==='cafe'||/cafe/.test(g.primaryType||'')?'cafe':/bar|pub/.test(g.primaryType||'')?'bar':'restaurant';
      r.list.push({id:'g/'+g.id,name,kind,cuisine:'',oh:'',web:g.websiteUri||'',lat,lon,d:Math.round(d),air,wm,bm,okW,op,fromG:true});added++}
    r.list.sort((x,y)=>(y.air&&y.op===true)-(x.air&&x.op===true)||(y.op===true)-(x.op===true)||(y.air===true)-(x.air===true)||x.d-y.d);
    r.nOpen=r.list.filter(l=>l.op===true).length;r.airOpen=r.list.filter(l=>l.air&&l.op===true).length;r.airAny=r.list.filter(l=>l.air).length;
    const pri=q=>q.airOpen?0:q.nOpen?1:2;RES.sort((x,y)=>(pri(x)-pri(y))||(wxRank(x)-wxRank(y))||y.nOpen-x.nOpen||y.list.length-x.list.length||x.ft-y.ft);
    render(RES,DEP,LASTR[0],LASTR[1],LASTR[2]);const ni=RES.indexOf(r);const h=document.querySelector('.aph[data-i="'+ni+'"]');if(h){h.click();h.scrollIntoView({block:'start'});const m=$('gs'+ni);if(m)m.textContent=added?` ${added} lieu(x) ajouté(s) depuis Google.`:' Rien de plus trouvé sur Google.'}
  }catch(e){msg.textContent=' ⚠️ Google : '+e.message}}
async function loadTaf(i){const a=RES[i].a,el=$('taf'+i);const link=`<a href="https://aviationweather.gov/data/taf/?ids=${encodeURIComponent(a.code)}" target="_blank" rel="noopener">Ouvrir sur aviationweather.gov</a>`;
  if(!SAMEDAY){el.innerHTML='<span class="muted">TAF et METAR affichés seulement quand le départ est aujourd\'hui.</span> '+link;return}
  try{const r=await fetch('https://orion-aeroventures.com/wp-json/vol-resto/v1/wx/'+encodeURIComponent(a.code));if(!r.ok)throw new Error(r.status);const j=await r.json();const t=j.taf||'',m=j.metar||'';
    el.innerHTML=(t.trim()||m.trim())?`<b>METAR</b><pre>${esc(m.trim()||'Aucun METAR')}</pre><b>TAF</b><pre>${esc(t.trim()||(j.err?'TAF momentanément indisponible (source météo occupée), réessayez dans un instant':'Aucun TAF pour cet aéroport'))}</pre>${link}`:`Pas de TAF/METAR pour ${esc(a.code)}. ${link}`}
  catch(e){el.innerHTML='TAF indisponible ici. '+link}}
const bikeTxt=p=>(+$('maxbike').value>0&&p.bm<=+$('maxbike').value)?'🚲 '+p.bm+' min':'';

// ---------- fiche (Google Places New) ----------
const sheet=$('sheet');
$('closeSheet').onclick=()=>sheet.classList.add('hidden');
async function openPlace(r,p){
  if(MAP)MAP.flyTo([p.lat,p.lon],17,{duration:.6});
  const body=$('sheetBody');sheet.classList.remove('hidden');
  const gm=`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;
  const base=`<h2>${esc(p.name)}</h2><div class="muted">${esc(r.a.code)} · ${KIND[p.kind]||p.kind} · 🚶 ${p.wm} min · 🚲 ${p.bm} min · arrivée ~${r.eta} (heure locale approx.)</div>
    <div class="muted">Horaires OSM : ${esc(p.oh||'non renseignés')}</div>
    <div class="links"><a href="${gm}" target="_blank" rel="noopener">Ouvrir dans Maps</a>${p.web?`<a href="${esc(p.web)}" target="_blank" rel="noopener">Site / menu</a>`:''}</div><div id="gp" class="muted" style="margin-top:12px">Chargement…</div>`;
  body.innerHTML=base;
  const key=getGKey();
  if(!key){$('gp').innerHTML='Clé Google non configurée.';return}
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
$('btnSettings').onclick=async()=>{const i=await dbInfo();$('dbinfo').textContent=i?`Base des restos : mise à jour le ${i.updated} — ${i.airports} aéroports, ${i.places} lieux${i.failed&&i.failed.length?', '+i.failed.length+' échecs':''}.`:'Base des restos : pas encore construite (recherche en direct).';$('okey').value=LS.get('oaipkey','');$('vrtoken').value=LS.get('vrtoken','');$('settings').classList.remove('hidden')};
$('closeSettings').onclick=()=>$('settings').classList.add('hidden');
$('saveKey').onclick=async()=>{LS.set('oaipkey',$('okey').value.trim());
  const t=$('vrtoken').value.trim();if(t&&t!==LS.get('vrtoken',''))LS.set('vrtoken',t);
  try{if(LS.get('vrtoken','')){const c=await store('config');const d=(c&&c.data)||{};d.oaipkey=LS.get('oaipkey','');await store('config','PUT',d);MINEP=syncFromOrion();await MINEP;$('status').textContent='Réglages enregistrés et synchronisés avec Orion.'}}
  catch(e){$('status').textContent='Synchro Orion impossible : '+e.message}
  $('settings').classList.add('hidden')};
$('clearCache').onclick=()=>{try{Object.keys(localStorage).filter(k=>/^(pl|gp)\|/.test(k)).forEach(k=>localStorage.removeItem(k))}catch(e){}$('status').textContent='Cache vidé.'};

// ---------- init ----------
const whenTxt=()=>{const v=$('when').value;if(!v){$('whenTxt').textContent='';return}const [d,t]=v.split('T'),[y,m,dd]=d.split('-').map(Number);const dt=new Date(Date.UTC(y,m-1,dd,12));$('whenTxt').textContent=new Intl.DateTimeFormat('fr-CA',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(dt)+' à '+t};

$('tas').value=LS.get('tas',125);$('tasv').textContent=$('tas').value;
$('alt').value=LS.get('alt',5000);const altUpd=()=>{$('altv').textContent=(+$('alt').value).toLocaleString('fr-CA');LS.set('alt',+$('alt').value)};altUpd();$('alt').oninput=altUpd;
['maxwalk:walkv:mw','maxbike:bikev:mb'].forEach(x=>{const [id,v,k]=x.split(':'),el=$(id);const saved=LS.get(k,null);if(saved!=null)el.value=saved;$(v).textContent=el.value;el.oninput=()=>{$(v).textContent=el.value;LS.set(k,+el.value)}});
$('incSea').checked=LS.get('incSea',false);$('incSea').onchange=()=>LS.set('incSea',$('incSea').checked);
$('tas').oninput=()=>{$('tasv').textContent=$('tas').value;LS.set('tas',+$('tas').value)};
const now=new Date(Date.now()+3600e3);now.setMinutes(0,0,0);
$('when').value=new Date(now.getTime()-now.getTimezoneOffset()*60e3).toISOString().slice(0,16);
$('when').addEventListener('input',whenTxt);$('when').addEventListener('change',whenTxt);whenTxt();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
