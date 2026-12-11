// Liens vers les sources officielles et ForeFlight (le connecteur ForeFlight de Claude lit les NOTAMs, le briefing et le plan de vol : à demander dans une conversation).
PREPA.register({id:'liens',title:'Briefing officiel et liens',icon:'🔗',order:90,open:false,async run(ctx,box){
  const d=ctx.dep.code,a=ctx.arr.code;
  const L=[[`foreflightmobile://maps/search?q=${d}%20${a}`,'Ouvrir la route dans ForeFlight (iPad)'],
   [`https://skyvector.com/?ll=${((ctx.dep.lat+ctx.arr.lat)/2).toFixed(3)},${((ctx.dep.lon+ctx.arr.lon)/2).toFixed(3)}&chart=301&zoom=6&plan=${d}:${a}`,'SkyVector (route)'],
   ['https://plan.navcanada.ca/wxrecall/','NAV CANADA : météo et NOTAMs (GFA, NOTAM)'],
   ['https://flightplanning.navcanada.ca/','NAV CANADA : planification de vol (CFPS)'],
   ['https://notams.aim.faa.gov/notamSearch/nsapp.html#/','FAA : recherche NOTAM'],
   ['https://aviationweather.gov/gfa/','aviationweather.gov : GFA (États-Unis)'],
   [`https://aviationweather.gov/data/taf/?ids=${d},${a}`,`TAF ${d} ${a}`],
   [`https://www.windy.com/?${((ctx.dep.lat+ctx.arr.lat)/2).toFixed(2)},${((ctx.dep.lon+ctx.arr.lon)/2).toFixed(2)},6`,'Windy']];
  box.innerHTML=`<div class="links">${L.map(([h,t])=>`<a target="_blank" rel="noopener" href="${esc(h)}">${esc(t)}</a>`).join('')}</div>
   <p class="apm">Pour lire les NOTAMs, générer un briefing ou déposer un plan de vol dans ForeFlight, demander à Claude : « prépare le vol ${esc(d)} → ${esc(a)} » (le connecteur ForeFlight n'est pas accessible depuis cette page).</p>`;return''}});
