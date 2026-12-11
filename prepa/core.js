'use strict';
/* Vol-Prépa — noyau : paramètres d'URL, contexte du vol, registre de modules.
   Lien d'entrée : /vol-prepa/?dep=CYHU&arr=CYOW&t=2026-12-12T14:30&tas=150&alt=5500
   (t = heure locale au départ, ou avec Z / décalage pour de l'UTC ; ajouter &go=0 pour ne pas lancer tout de suite).
   Ajouter un module : un fichier modules/xxx.js qui appelle PREPA.register({id,title,icon,order,run(ctx,box)}) puis une ligne <script> dans index.html. */
window.AP_URL=/^(localhost|127\.)/.test(location.hostname)?'../data/airports.json':'https://nicochabee.github.io/vol-resto/data/airports.json';
const PREPA=(()=>{
  const mods=[];
  const register=m=>{mods.push(m);mods.sort((a,b)=>(a.order||50)-(b.order||50))};
  const fmtT=(d,lat,lon)=>{const l=localParts(d,lat,lon);return String(l.min/60|0).padStart(2,'0')+':'+String(l.min%60).padStart(2,'0')};
  const fmtDur=min=>{min=Math.round(min);return(min/60|0)+' h '+String(min%60).padStart(2,'0')};
  // lever / coucher du soleil (NOAA simplifié) : {rise,set} en Date UTC, ou {up:"always"|"never"}
  function sunEq(lat,lon,d){
    const rd=Math.PI/180,J2000=2451545,ld=new Date(d.getTime()+tzOffset(lat,lon,d)*3600e3),n=Math.round(Date.UTC(ld.getUTCFullYear(),ld.getUTCMonth(),ld.getUTCDate(),12)/864e5+2440587.5-J2000);
    const Js=n+0.0009-lon/360,M=(357.5291+0.98560028*Js)%360,C=1.9148*Math.sin(M*rd)+0.02*Math.sin(2*M*rd)+0.0003*Math.sin(3*M*rd);
    const L=(M+C+180+102.9372)%360,Jt=J2000+Js+0.0053*Math.sin(M*rd)-0.0069*Math.sin(2*L*rd);
    const dec=Math.asin(Math.sin(L*rd)*Math.sin(23.4397*rd)),cw=(Math.sin(-0.833*rd)-Math.sin(lat*rd)*Math.sin(dec))/(Math.cos(lat*rd)*Math.cos(dec));
    if(cw<-1)return{up:'always'};if(cw>1)return{up:'never'};
    const w=Math.acos(cw)/rd,toD=j=>new Date((j-2440587.5)*864e5);
    return{rise:toD(Jt-w/360),set:toD(Jt+w/360)}}
  function params(){const q=new URLSearchParams(location.search);return Object.fromEntries(q.entries())}
  function parseT(s,ap){ // -> Date UTC
    if(!s)return null;if(/[zZ]$|[+-]\d\d:?\d\d$/.test(s)){const d=new Date(s);return isNaN(d)?null:d}
    const m=s.match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)/);return m?fromLocalInput(m[1]+'T'+m[2],ap.lat,ap.lon):null}
  function toLocalInput(d,ap){const l=new Date(d.getTime()+tzOffset(ap.lat,ap.lon,d)*3600e3);return l.toISOString().slice(0,16)}
  function findAp(c){c=(c||'').trim().toUpperCase();return AP.find(a=>a.code===c)||null}
  async function build(o){
    const ctx={dep:o.dep,arr:o.arr,tas:o.tas,alt:o.alt,dtUtc:o.dtUtc,mods:{}};
    const N=6;
    ctx.legPts=gcPts(o.dep,o.arr,N).map(p=>({lat:p[0],lon:p[1]}));
    ctx.nm=distNm(o.dep.lat,o.dep.lon,o.arr.lat,o.arr.lon);ctx.track=bearing(o.dep.lat,o.dep.lon,o.arr.lat,o.arr.lon);
    // météo prévue en route (Open-Meteo), partagée par tous les modules
    ctx.wx=null;ctx.wxErr='';
    try{ctx.wx=await fetchWx(ctx.legPts)}catch(e){ctx.wxErr=e.message}
    // temps par tronçon avec le vent prévu à l'altitude de croisière
    let t=o.dtUtc.getTime();ctx.legs=[];let ete=0;
    for(let i=0;i<N;i++){const a=ctx.legPts[i],b=ctx.legPts[i+1],nm=distNm(a.lat,a.lon,b.lat,b.lon),tr=bearing(a.lat,a.lon,b.lat,b.lon);
      let wd=null;if(ctx.wx){const w=ctx.wx[i],j=hIdx(w,new Date(t));wd=windAt(w,j,o.alt)}
      const gs=groundSpeed(o.tas,tr,wd),min=nm/gs*60;
      ctx.legs.push({from:a,to:b,nm,track:tr,gs:Math.round(gs),min,tUtc:new Date(t),wind:wd});t+=min*60e3;ete+=min}
    ctx.ete=ete;ctx.etaUtc=new Date(o.dtUtc.getTime()+ete*60e3);
    ctx.avgGs=ctx.nm/(ete/60);
    ctx.sameDay=Math.abs(o.dtUtc.getTime()-Date.now())<20*3600e3;
    ctx.fmtT=fmtT;ctx.fmtDur=fmtDur;ctx.sun=sunEq;
    ctx.wxAtLeg=(i,utc)=>ctx.wx?wxAt(ctx.wx[i],hIdx(ctx.wx[i],utc)):null;
    return ctx}
  // Relais aviationweather.gov (CORS) : type = metar|taf|airsigmet|pirep ; p = {ids|bbox|age|hours}
  async function awx(type,p){const u=new URL('https://orion-aeroventures.com/wp-json/vol-resto/v1/awx/'+type);Object.entries(p||{}).forEach(([k,v])=>u.searchParams.set(k,v));
    const r=await fetch(u);if(!r.ok)throw new Error('relais météo '+r.status);const j=await r.json();if(j.err)throw new Error('source météo occupée, réessayez');return j.data||[]}
  const corridor=(ctx,nm)=>{const pts=gcPts(ctx.dep,ctx.arr,48);return(lat,lon)=>{let m=1e9;for(const p of pts){const d=distNm(lat,lon,p[0],p[1]);if(d<m)m=d}return m}};
  const bbox=(ctx,padDeg)=>{const la=ctx.legPts.map(p=>p.lat),lo=ctx.legPts.map(p=>p.lon);return[Math.min(...la)-padDeg,Math.min(...lo)-padDeg,Math.max(...la)+padDeg,Math.max(...lo)+padDeg].map(x=>+x.toFixed(2)).join(',')};
  async function run(o){
    const mount=$('mods'),sum=$('summary');mount.innerHTML='';sum.innerHTML='';
    $('status').textContent='Calcul de la route et du vent prévu…';
    let ctx;try{ctx=await build(o)}catch(e){$('status').innerHTML='<span class="err">Erreur : '+esc(e.message)+'</span>';return}
    $('status').textContent=ctx.wxErr?'Météo prévue indisponible ('+ctx.wxErr+') : calcul sans vent.':'';
    window.PREPA_CTX=ctx;
    sum.innerHTML=`<div class="card"><h2>${esc(o.dep.code)} → ${esc(o.arr.code)}</h2><div class="apm">${esc(o.dep.name)} → ${esc(o.arr.name)}</div>
      <div class="kv"><div><b>${Math.round(ctx.nm)} NM</b><span>distance</span></div><div><b>${fmtDur(ctx.ete)}</b><span>durée estimée</span></div><div><b>${Math.round(ctx.track)}°</b><span>route vraie</span></div><div><b>${Math.round(ctx.avgGs)} kt</b><span>vitesse sol moyenne</span></div><div><b>${fmtT(o.dtUtc,o.dep.lat,o.dep.lon)}</b><span>départ (loc.)</span></div><div><b>${fmtT(ctx.etaUtc,o.arr.lat,o.arr.lon)}</b><span>arrivée (loc.)</span></div></div></div>`;
    const jobs=mods.map(m=>{
      const d=document.createElement('details');d.className='mod';d.id='mod-'+m.id;d.open=m.open!==false;
      d.innerHTML=`<summary><span>${m.icon||''} ${esc(m.title)}</span><span class="sum">…</span></summary><div class="body"><span class="apm">Chargement…</span></div>`;
      mount.appendChild(d);const box=d.querySelector('.body'),sm=d.querySelector('.sum');
      return Promise.resolve().then(()=>m.run(ctx,box)).then(r=>{if(typeof r==='string')sm.innerHTML=r;else sm.textContent=''}).catch(e=>{console.warn(m.id,e);box.innerHTML='<span class="err">Module indisponible : '+esc(e.message||e)+'</span>';sm.textContent=''})});
    await Promise.all(jobs)}
  async function start(){
    const p=params(),now=new Date();
    $('when').value=toLocalInput(new Date(Math.ceil((now.getTime()+3600e3)/36e5)*36e5),{lat:45.5,lon:-73.4});
    try{await loadAP()}catch(e){$('status').innerHTML='<span class="err">Base des aéroports indisponible : '+esc(e.message)+'</span>';return}
    if(p.dep)$('dep').value=p.dep;if(p.arr)$('arr').value=p.arr;if(p.tas)$('tas').value=p.tas;if(p.alt)$('alt').value=p.alt;
    const d0=findAp($('dep').value);
    if(p.t&&d0){const d=parseT(p.t,d0);if(d)$('when').value=toLocalInput(d,d0)}
    $('form').addEventListener('submit',e=>{e.preventDefault();go(true)});
    if(p.dep&&p.arr&&p.go!=='0')go(false)}
  function go(push){
    const dep=findAp($('dep').value),arr=findAp($('arr').value);
    if(!dep||!arr){$('status').innerHTML='<span class="err">Aéroport introuvable : '+esc(!dep?$('dep').value:$('arr').value)+' (code OACI, ex. CYHU).</span>';return}
    if(dep===arr){$('status').innerHTML='<span class="err">Départ et arrivée identiques.</span>';return}
    const tas=Math.max(60,+$('tas').value||150),alt=Math.max(1000,+$('alt').value||5500),when=$('when').value;
    const dtUtc=when?fromLocalInput(when,dep.lat,dep.lon):new Date();
    const u=new URL(location.href);u.search='';[['dep',dep.code],['arr',arr.code],['t',when],['tas',tas],['alt',alt]].forEach(([k,v])=>u.searchParams.set(k,v));
    history.replaceState(null,'',u);
    run({dep,arr,tas,alt,dtUtc})}
  return{register,awx,corridor,bbox,start,fmtT,fmtDur,sunEq,params}
})();
