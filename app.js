'use strict';
const OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'];

// ---------- géo ----------

// ---------- données ----------
async function overpass(q){let err;
  for(let t=0;t<OVERPASS2.length*2;t++){const u=OVERPASS2[t%OVERPASS2.length];
    try{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(q)});
      const txt=await r.text();
      if(r.ok&&txt.trim().startsWith('{')){const j=JSON.parse(txt);if(!j.remark||(j.elements&&j.elements.length))return j;err=new Error(j.remark.slice(0,100))}
      else err=new Error((r.ok?'réponse invalide':'HTTP '+r.status)+' : '+txt.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,100))}
    catch(e){err=e}
    await sleep(1200);}
  throw err;}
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
    const {kept,sel,windMode,wxNote}=await planCandidates({dep,dtUtc,maxh,tas,altFt,manual,incSea:$('incSea').checked},m=>{$('status').textContent=m});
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
// ---------- carte (style carte des navigations Orion) ----------
let MAP=null,MLAYER=null,RESTO=null;const RESTO_ZOOM=12;
function drawMap(res,dep){const el=$('map');
  if(typeof L==='undefined'){el.classList.add('hidden');return}
  el.classList.remove('hidden');$('legend').classList.remove('hidden');
  if(!MAP){MAP=baseMap('map');MAP.createPane('aptPane').style.zIndex=650;MAP.createPane('restoPane').style.zIndex=640;MAP.on('zoomend',()=>{if(!RESTO)return;if(MAP.getZoom()>=RESTO_ZOOM){if(!MAP.hasLayer(RESTO))RESTO.addTo(MAP)}else if(MAP.hasLayer(RESTO))RESTO.remove()})}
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
  document.querySelectorAll('.aph').forEach(h=>h.onclick=()=>{const i=h.dataset.i,el=$('rl'+i);if(!el.innerHTML){el.innerHTML=prepaBtn(RES[i].a.code)+`<div class="taf" id="taf${i}">Chargement TAF/METAR…</div><div class="gsrow"><button class="ghost gbtn" data-i="${i}">🔍 Resto manquant ? Compléter avec Google</button><span class="muted" id="gs${i}"></span></div>`+RES[i].list.map((p,j)=>`<div class="r" data-i="${i}" data-j="${j}"><div><b>${p.air?'🛩️ ':''}${esc(p.name)}</b><div class="apm">${p.air?'<b class="b-ok">Sur l\'aéroport</b> · ':''}${KIND[p.kind]||p.kind}${p.cuisine?' · '+esc(p.cuisine.replace(/;/g,', ')):''}</div></div><div style="text-align:right;white-space:nowrap">${p.air?'🛩️ sur place':(p.okW?'🚶 '+p.wm+' min':'')+' '+bikeTxt(p)}<div class="apm ${p.op===true?'b-ok':p.op===false?'b-bad':'b-warn'}">${p.op===true?'Ouvert':p.op===false?'Fermé':'Horaire ?'}</div></div></div>`).join('');loadTaf(i)}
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
async function loadTaf(i){const a=RES[i].a,el=$('taf'+i);el.innerHTML=await tafHtml(a.code,SAMEDAY)}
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
  $('gp').outerHTML='<div>'+await gDetails(p)+'</div>';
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
