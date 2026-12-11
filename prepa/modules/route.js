PREPA.register({id:'route',title:'Route',icon:'🧭',order:10,async run(ctx,box){
  const rows=ctx.legs.map((l,i)=>{const w=l.wind,sp=w?Math.round(Math.hypot(w.u,w.v)):null,fr=w?Math.round((Math.atan2(-w.u,-w.v)*180/Math.PI+360)%360):null;
    return`<tr><td>${i+1}</td><td>${Math.round(l.nm)} NM</td><td>${String(Math.round(l.track)).padStart(3,'0')}°</td><td>${w?String(fr).padStart(3,'0')+'°/'+sp+' kt':'n/d'}</td><td>${l.gs} kt</td><td>${PREPA.fmtDur(l.min)}</td></tr>`}).join('');
  box.innerHTML=`<div id="map"></div><table class="t"><tr><th>Tronçon</th><th>Dist.</th><th>Route vraie</th><th>Vent à ${ctx.alt} pi</th><th>Vit. sol</th><th>Temps</th></tr>${rows}</table>
  <p class="apm">Grand cercle, vent prévu Open-Meteo à ${ctx.alt} pi (interpolé entre niveaux de pression). Routes vraies : il faut appliquer la déclinaison magnétique pour obtenir les caps.</p>`;
  try{const M=baseMap('map');
    const line=gcPts(ctx.dep,ctx.arr,48);L.polyline(line,{color:'#e5007e',weight:4}).addTo(M);
    [ctx.dep,ctx.arr].forEach(a=>L.marker([a.lat,a.lon]).addTo(M).bindTooltip(a.code,{permanent:true,direction:'top'}));
    M.fitBounds(L.latLngBounds(line),{padding:[30,30]});ctx.map=M;
  }catch(e){$('map').textContent='Carte indisponible : '+e.message}
  return `${Math.round(ctx.nm)} NM · ${PREPA.fmtDur(ctx.ete)}`}});
