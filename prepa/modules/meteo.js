(()=>{const LV={ok:0,warn:1,bad:2},LBL=['favorable','à surveiller','défavorable'];
PREPA.register({id:'meteo',title:'Météo',icon:'🌤️',order:20,async run(ctx,box){
  if(!ctx.wx){box.innerHTML='<span class="err">Météo prévue indisponible : '+esc(ctx.wxErr)+'</span>';return}
  let worst=0;
  const at=(i,utc)=>ctx.wxAtLeg(i,utc);
  const depX=at(0,ctx.dtUtc),arrX=at(ctx.legPts.length-1,ctx.etaUtc);
  const lv=x=>{const l=wxLevel(x);return l?LV[l]:0};
  const rows=ctx.legPts.map((p,i)=>{const utc=i===0?ctx.dtUtc:i===ctx.legPts.length-1?ctx.etaUtc:ctx.legs[i].tUtc;const x=at(i,utc);worst=Math.max(worst,lv(x));
    const lab=i===0?ctx.dep.code:i===ctx.legPts.length-1?ctx.arr.code:`Point ${i} (${Math.round(ctx.legs.slice(0,i).reduce((s,l)=>s+l.nm,0))} NM)`;
    return`<tr><td>${esc(lab)}</td><td>${PREPA.fmtT(utc,p.lat,p.lon)}</td><td>${x?WX_ICON(x.code,x.day)+' '+WX_TXT(x.code,x.day)+'<span class="dot '+wxLevel(x)+'"></span>':'n/d'}</td><td>${x?Math.round(x.t)+'°C':''}</td><td>${x?(x.wd!=null?String(Math.round(x.wd)).padStart(3,'0')+'°/':'')+Math.round(x.ws)+(x.gust>x.ws+4?'G'+Math.round(x.gust):'')+' kt':''}</td><td>${x&&x.vis!=null?(x.vis>=16000?'>10':(x.vis/1609).toFixed(1))+' SM':''}</td><td>${x?ceilTxt(x):''}</td></tr>`}).join('');
  box.innerHTML=`<h3>Au départ, en route, à l'arrivée <small class="apm">(prévision Open-Meteo, heure de passage estimée)</small></h3>
  <table class="t"><tr><th>Point</th><th>Heure loc.</th><th>Ciel</th><th>Temp.</th><th>Vent sol</th><th>Vis.</th><th>Plafond estimé</th></tr>${rows}</table>
  <h3>METAR / TAF</h3><div id="mt-dep"></div><div id="mt-arr"></div><h3>Stations METAR près de la route</h3><div id="mt-route"><span class="apm">Chargement…</span></div>
  <p class="apm">Plafond et visibilité de la prévision sont des estimations : se fier au METAR/TAF et au briefing officiel.</p>`;
  const sd=ctx.sameDay;
  tafHtml(ctx.dep.code,sd).then(h=>box.querySelector('#mt-dep').innerHTML=`<b>${esc(ctx.dep.code)}</b> ${h}`);
  tafHtml(ctx.arr.code,sd).then(h=>box.querySelector('#mt-arr').innerHTML=`<b>${esc(ctx.arr.code)}</b> ${h}`);
  PREPA.awx('metar',{bbox:PREPA.bbox(ctx,.6),hours:2}).then(list=>{const dist=PREPA.corridor(ctx);const cat={LIFR:0,IFR:1,MVFR:2,VFR:3};
    const near=list.map(m=>({m,d:dist(m.lat,m.lon)})).filter(x=>x.d<=30&&x.m.icaoId!==ctx.dep.code&&x.m.icaoId!==ctx.arr.code).sort((a,b)=>(cat[a.m.fltCat]??4)-(cat[b.m.fltCat]??4)||a.d-b.d).slice(0,8);
    box.querySelector('#mt-route').innerHTML=near.length?near.map(x=>`<div class="flag ${x.m.fltCat==='VFR'?'ok':x.m.fltCat==='MVFR'?'warn':'bad'}"><b>${esc(x.m.icaoId)}</b> ${esc(x.m.fltCat||'')} · à ${Math.round(x.d)} NM de la route<pre>${esc(x.m.rawOb||'')}</pre></div>`).join(''):'<span class="apm">Aucun METAR récent à moins de 30 NM de la route (normal en région isolée).</span>'})
   .catch(e=>box.querySelector('#mt-route').innerHTML='<span class="apm">METAR en route indisponibles ('+esc(e.message)+').</span>');
  return `<span class="b-${['ok','warn','bad'][worst]}">${LBL[worst]}</span>`}})})();
