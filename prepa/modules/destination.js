(()=>{let FQ=null;
async function freqs(){if(FQ)return FQ;const r=await fetch('https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv');if(!r.ok)throw new Error('fréquences '+r.status);const t=await r.text();FQ={};
  for(const line of t.split('\n').slice(1)){const c=[];let cur='',q=false;for(const ch of line){if(ch==='"')q=!q;else if(ch===','&&!q){c.push(cur);cur=''}else cur+=ch}c.push(cur);if(c.length<6)continue;(FQ[c[2]]=FQ[c[2]]||[]).push([c[3],c[4],c[5].trim()])}
  return FQ}
PREPA.register({id:'destination',title:'Destination : aéronautique',icon:'🛬',order:50,async run(ctx,box){
  const a=ctx.arr,x=ctx.wxAtLeg(ctx.legPts.length-1,ctx.etaUtc);
  box.innerHTML=`<div><b>${esc(a.code)}</b> ${esc(a.name)} — ${esc(a.city||'')} (${esc(a.reg||'')})<br><span class="apm">Élévation ${a.elev} pi · ${PREPA.fmtT(ctx.etaUtc,a.lat,a.lon)} locale à l'arrivée</span></div>${rwyHtml(a,x)}
   <h3>Fréquences</h3><div id="d-fq"><span class="apm">Chargement…</span></div>
   <h3>Carburant et FBO</h3><div id="d-fbo"><button id="b-fbo" class="ghost">Chercher FBO / carburant (Google)</button><div class="apm">Pas de source ouverte fiable pour le carburant : vérifier le prix et la disponibilité par téléphone ou dans le Supplément de vol.</div></div>
   <div class="links"><a target="_blank" rel="noopener" href="https://skyvector.com/airport/${encodeURIComponent(a.code)}">SkyVector</a>${/^K/.test(a.code)?`<a target="_blank" rel="noopener" href="https://www.airnav.com/airport/${encodeURIComponent(a.code)}">AirNav (carburant, FBO)</a>`:''}<a target="_blank" rel="noopener" href="https://ourairports.com/airports/${encodeURIComponent(a.code)}/">OurAirports</a></div>`;
  box.querySelector('#b-fbo').onclick=async e=>{const d=box.querySelector('#d-fbo');d.innerHTML='Recherche…';
    try{const r=await fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':getGKey(),'X-Goog-FieldMask':'places.displayName,places.formattedAddress,places.googleMapsUri'},body:JSON.stringify({textQuery:'FBO aviation fuel '+a.name,maxResultCount:5,locationBias:{circle:{center:{latitude:a.lat,longitude:a.lon},radius:3000}}})});
      const j=await r.json();if(!r.ok)throw new Error(j.error?.message||r.status);const ps=j.places||[];
      d.innerHTML=ps.length?ps.map(p=>`<div class="flag info"><b>${esc(p.displayName?.text||'')}</b><br><span class="apm">${esc(p.formattedAddress||'')}</span><br><a target="_blank" rel="noopener" href="${esc(p.googleMapsUri||'#')}">Google Maps</a></div>`).join(''):'Aucun FBO trouvé par Google près de l\'aéroport.'}
    catch(err){d.innerHTML='<span class="err">Recherche impossible : '+esc(err.message)+'</span>'}};
  try{const f=(await freqs())[a.code]||[];box.querySelector('#d-fq').innerHTML=f.length?`<table class="t">${f.map(r=>`<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><b>${esc(r[2])}</b></td></tr>`).join('')}</table><span class="apm">Source OurAirports : à confirmer dans le Supplément de vol ou le CFS.</span>`:'<span class="apm">Aucune fréquence dans OurAirports.</span>'}
  catch(e){box.querySelector('#d-fq').innerHTML='<span class="apm">Fréquences indisponibles ('+esc(e.message)+').</span>'}
  return `${Math.max(0,...a.rws.filter(r=>!/WAT/i.test(r[3]||'')).map(r=>r[2]))} pi · élév. ${a.elev} pi`}})})();
