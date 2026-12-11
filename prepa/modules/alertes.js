// Points d'attention : règles simples + SIGMET/AIRMET + PIREP. Les NOTAMs eux-mêmes ne sont pas lisibles ici (voir module Liens).
PREPA.register({id:'alertes',title:"Points d'attention et NOTAMs",icon:'⚠️',order:30,async run(ctx,box){
  const F=[];const add=(lv,t)=>F.push({lv,t});
  const dep=ctx.dep,arr=ctx.arr;
  // 1) Jour / nuit
  const sA=ctx.sun(arr.lat,arr.lon,ctx.etaUtc),sD=ctx.sun(dep.lat,dep.lon,ctx.dtUtc);
  if(sA.set){const after=ctx.etaUtc>sA.set,before=ctx.etaUtc<sA.rise;
    if(after||before)add('bad','Arrivée de nuit à '+arr.code+' (soleil '+(after?'couché':'pas encore levé')+', coucher '+PREPA.fmtT(sA.set,arr.lat,arr.lon)+', lever '+PREPA.fmtT(sA.rise,arr.lat,arr.lon)+').');
    else if((sA.set-ctx.etaUtc)<45*60e3)add('warn','Coucher du soleil à '+arr.code+' à '+PREPA.fmtT(sA.set,arr.lat,arr.lon)+' : marge de moins de 45 min après l\'arrivée.')}
  if(sD.rise&&(ctx.dtUtc<sD.rise||ctx.dtUtc>sD.set))add('bad','Départ de nuit de '+dep.code+' (lever '+PREPA.fmtT(sD.rise,dep.lat,dep.lon)+', coucher '+PREPA.fmtT(sD.set,dep.lat,dep.lon)+').');
  // 2) Frontière
  const cc=a=>(a.reg||'').split('-')[0];
  if(cc(dep)&&cc(arr)&&cc(dep)!==cc(arr))add('warn','Vol transfrontalier ('+cc(dep)+' → '+cc(arr)+') : plan de vol/ADCUS ou DVFR, douane, et eAPIS ou CANPASS selon le sens. Vérifier que l\'aéroport d\'arrivée est un point d\'entrée.');
  // 3) Altitude de croisière (règle semi-circulaire VFR, avec la route vraie)
  const east=ctx.track<180,okAlt=((Math.round((ctx.alt-500)/1000)%2===1)===east)&&(ctx.alt%1000===500);
  if(ctx.alt>=3000&&ctx.alt<18000&&!okAlt)add('info',`Altitude ${ctx.alt} pi : en VFR, route ${Math.round(ctx.track)}° vraie → niveau ${east?'impair':'pair'} + 500 pi attendu (ex. ${east?'3 500, 5 500, 7 500':'4 500, 6 500, 8 500'}). À confirmer avec la route magnétique.`);
  if(ctx.alt>12500)add('warn','Au-dessus de 12 500 pi : oxygène requis (non pressurisé).');else if(ctx.alt>10000)add('info','Au-dessus de 10 000 pi : oxygène recommandé.');
  // 4) Vent, plafond, météo
  const hw=ctx.avgGs-ctx.tas;if(hw<-20)add('warn',`Vent de face moyen d'environ ${Math.round(-hw)} kt : durée ${PREPA.fmtDur(ctx.ete)}, vérifier le carburant et la réserve.`);
  const aX=ctx.wxAtLeg(ctx.legPts.length-1,ctx.etaUtc),dX=ctx.wxAtLeg(0,ctx.dtUtc);
  [[dep,dX,'au départ'],[arr,aX,'à l\'arrivée']].forEach(([ap,x,w])=>{if(!x)return;const l=wxLevel(x);if(l&&l!=='ok')add(l,`Météo ${l==='bad'?'défavorable':'à surveiller'} ${w} (${ap.code}) : ${WX_TXT(x.code,x.day)}, ${ceilTxt(x)}, vent ${Math.round(x.ws)}${x.gust>x.ws+4?'G'+Math.round(x.gust):''} kt.`)});
  // 5) Aéroport d'arrivée
  const land=arr.rws.filter(r=>!/WAT/i.test(r[3]||''));
  if(!land.length)add('warn',arr.code+' : aucune piste terrestre connue dans la base.');
  else{const best=Math.max(...land.map(r=>r[2]));if(best<2500)add('warn',`Piste la plus longue à ${arr.code} : ${best} pi. Calculer la distance d'atterrissage/décollage.`);else if(best<3000)add('info',`Piste la plus longue à ${arr.code} : ${best} pi (courte pour un décollage chaud).`);
    if(land.every(r=>/GRS|TURF|GRASS|GRV|GVL|DIRT/i.test(r[3]||'')))add('info',`Piste en gazon/gravier à ${arr.code}.`);
    if(aX&&aX.wd!=null){let b=null;for(const r of land)for(const [id,h] of [[r[0],r[4]],[r[1],r[5]]]){if(h==null)continue;const rel=rad(aX.wd-h),h1=aX.ws*Math.cos(rel),cw=Math.abs(aX.ws*Math.sin(rel));if(!b||h1>b.h)b={id,h:h1,cw}}
      if(b&&b.cw>=15)add('warn',`Vent traversier prévu ≈ ${Math.round(b.cw)} kt sur la piste ${b.id} (la mieux alignée) à ${arr.code}.`)}}
  if(arr.elev>4000||dep.elev>4000)add('info','Altitude-densité à vérifier (aéroport au-dessus de 4 000 pi).');
  const out=[];
  out.push(...F.map(f=>`<div class="flag ${f.lv}">${esc(f.t)}</div>`));
  if(!F.length)out.push('<div class="flag ok">Rien de particulier détecté par les règles automatiques.</div>');
  box.innerHTML=out.join('')+'<h3>SIGMET / AIRMET sur la route</h3><div id="al-sig"><span class="apm">Chargement…</span></div><h3>PIREP récents</h3><div id="al-pir"><span class="apm">Chargement…</span></div>'+
   `<h3>NOTAMs</h3><div class="flag info">Les NOTAMs ne sont pas lisibles dans cette application (pas de source ouverte fiable). Ouvrir le briefing officiel dans le module « Liens ». Avec Claude et le connecteur ForeFlight, on peut aussi les lire pour ${esc(dep.code)}, ${esc(arr.code)} et la route.</div>`;
  const bb=PREPA.bbox(ctx,1),route=gcPts(dep,arr,60);
  PREPA.awx('airsigmet',{}).then(list=>{const hit=[];const now=Date.now()/1000;
    for(const s of list){const cs=(s.coords||[]).map(c=>[c.lat,c.lon]);if(cs.length<3)continue;if(s.validTimeTo&&s.validTimeTo*1<ctx.dtUtc/1000-3600)continue;if(s.validTimeFrom&&s.validTimeFrom>ctx.etaUtc/1000+3600)continue;
      if(route.some(p=>inPoly(p[0],p[1],cs)))hit.push(s)}
    box.querySelector('#al-sig').innerHTML=hit.length?hit.map(s=>`<div class="flag bad"><b>${esc(s.airSigmetType||'')} ${esc(s.hazard||'')}</b> ${esc(s.severity||'')}<pre>${esc((s.rawAirSigmet||'').slice(0,700))}</pre></div>`).join(''):'<div class="flag ok">Aucun SIGMET/AIRMET valide croisant la route (États-Unis et zones couvertes par NOAA). Pour le Canada, voir les GFA et AIRMET/SIGMET de NAV CANADA.</div>';
    if(hit.length)box.closest('details').querySelector('.sum').innerHTML='<span class="b-bad">'+hit.length+' SIGMET/AIRMET</span>'})
   .catch(e=>box.querySelector('#al-sig').innerHTML='<span class="apm">SIGMET/AIRMET indisponibles ('+esc(e.message)+').</span>');
  PREPA.awx('pirep',{bbox:bb,age:3}).then(list=>{const dist=PREPA.corridor(ctx);
    const near=list.filter(p=>p.lat!=null&&dist(p.lat,p.lon)<=50&&(p.tbInt1||p.icgInt1||p.wxString||/TB|IC/.test(p.rawOb||''))).slice(0,6);
    box.querySelector('#al-pir').innerHTML=near.length?near.map(p=>`<div class="flag warn"><pre>${esc(p.rawOb||'')}</pre></div>`).join(''):'<span class="apm">Aucun PIREP de turbulence ou de givrage dans les 3 dernières heures à moins de 50 NM de la route.</span>'})
   .catch(e=>box.querySelector('#al-pir').innerHTML='<span class="apm">PIREP indisponibles ('+esc(e.message)+').</span>');
  const bad=F.filter(f=>f.lv==='bad').length,warn=F.filter(f=>f.lv==='warn').length;
  return bad?`<span class="b-bad">${bad} important${bad>1?'s':''}</span>`:warn?`<span class="b-warn">${warn} à vérifier</span>`:'<span class="b-ok">rien de particulier</span>'}});
