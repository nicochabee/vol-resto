// Destination : lieux d'intérêt et restos (bases construites sur GitHub, lues depuis GitHub Pages).
(()=>{const LOCAL=/^(localhost|127\.)/.test(location.hostname),BASE=LOCAL?'../':'https://nicochabee.github.io/vol-resto/';
const walk=d=>Math.round(d*DETOUR/(WALK_KMH*1000/60));
async function get(u){const r=await fetch(u);if(r.status===404)return null;if(!r.ok)throw new Error(r.status);return r.json()}
PREPA.register({id:'tourisme',title:'Destination : sur place',icon:'📍',order:60,async run(ctx,box){
  const a=ctx.arr,l=localParts(ctx.etaUtc,a.lat,a.lon);
  const [li,re]=await Promise.all([get(`${BASE}lieux/data/${a.code}.json`).catch(()=>undefined),get(`${BASE}data/restos/${a.code}.json`).catch(()=>undefined)]);
  const st=o=>{if(!o)return'';const x=openAt(parseOH(o),l.day,l.min);return x===true?' <span class="b-ok">ouvert</span>':x===false?' <span class="b-bad">fermé à l\'arrivée</span>':''};
  const item=(n,d,air,extra,oh,web)=>`<div class="r" style="cursor:default"><span>${air?'⭐ ':''}${web?`<a target="_blank" rel="noopener" href="${esc(web)}">${esc(n)}</a>`:esc(n)}${extra?' <span class="chip">'+esc(extra)+'</span>':''}${st(oh)}</span><span class="apm">${d<=50?'sur l\'aéroport':walk(d)+' min à pied'}</span></div>`;
  let html='';
  const P=li&&li.p||[],R=re&&re.p||[];
  if(li===undefined||re===undefined)html+='<div class="flag info">Bases de lieux ou de restos temporairement inaccessibles.</div>';
  if(P.length){const top=P.slice().sort((x,y)=>(y[11]||0)-(x[11]||0)||x[6]-y[6]).slice(0,6);html+='<h3>Lieux d\'intérêt</h3>'+top.map(p=>item(p[1],p[6],p[7],p[2],p[8],p[9])).join('')}
  else if(li!==undefined)html+='<h3>Lieux d\'intérêt</h3><span class="apm">Aucun lieu répertorié près de '+esc(a.code)+'.</span>';
  if(R.length){const o=x=>openAt(parseOH(x[8]),l.day,l.min)===true?1:0;const top=R.slice().sort((x,y)=>(o(y)-o(x))||x[5]-y[5]).slice(0,6);html+='<h3>Restos, cafés, bars</h3>'+top.map(p=>item(p[1],p[5],p[6],p[2],p[8],p[9])).join('')}
  else if(re!==undefined)html+='<h3>Restos, cafés, bars</h3><span class="apm">Aucun resto répertorié près de '+esc(a.code)+'.</span>';
  html+=`<div class="links"><a href="../vol-lieux/">Vol-Lieux</a><a href="../vol-resto/">Vol-Resto</a></div><p class="apm">Données OpenStreetMap : les horaires sont indicatifs, appeler avant de décider.</p>`;
  box.innerHTML=html;return `${P.length} lieux · ${R.length} restos`}})})();
