(function(root){
  'use strict';
  const number = (n,digits=0)=>n.toLocaleString('fr-CA',{minimumFractionDigits:digits,maximumFractionDigits:3});
  function rate(row){
    if(Number.isFinite(row.price) && row.price>=0 && ['L','kWh','min','h'].includes(row.unit)) return number(row.price,2)+' $/'+row.unit;
    return Number.isFinite(row.kw) && row.kw>0 ? number(row.kw)+' kW' : 'Prix indisponible';
  }
  function updated(value){
    const date = value?.toDate?.() || new Date(value || NaN);
    if(!Number.isFinite(+date)) return 'Date inconnue';
    const stamp = date.toLocaleString('fr-CA',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'America/Toronto'});
    return (Date.now()-date>86400000 ? 'À vérifier · ':'')+stamp;
  }
  function stations(rows,kind){
    const ev = kind==='ev';
    return rows.filter(s=>s && Number.isFinite(s.lat) && Number.isFinite(s.lng) && s.lat>=44.5 && s.lat<=63 && s.lng>=-80 && s.lng<=-56.5)
      .slice(0,8).map(s=>({
        lat:s.lat,lng:s.lng,station:ev ? s.name || s.operator : s.brand || s.name,
        title:ev?'Borne':'Station-service',unit:ev?'kWh':'L',price:ev?s.price_kwh:s.prices?.['Régulier'],
        kw:ev?s.max_power_kw:null,city:s.city,updated:s.updated_at,distance:s.distance_km,available:s.available
      }));
  }
  if(typeof module!=='undefined'){module.exports={rate,updated,stations};return;}
  const $ = id=>document.getElementById(id);
  const {icon} = GreazPublic;
  const box=$('gp-energy'), cards=$('gp-rates'),controls=$('gp-controls');
  const [prev,next,play]=controls.querySelectorAll('button');
  const dots=controls.querySelector('div');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let paused=reduced.matches, index=0, origin, timer, pairs=[], regional=[], nearby=[], loaded=0, loading;
  function draw(){
    const pair=pairs[index];
    if(!pair) return;
    const nodes=pair.map(row=>{
      const kind=row.unit==='L'?'gas':'ev';
      const link=document.createElement('a');
      link.href='#carte';
      link.dataset.energy=kind;
      link.innerHTML=icon(kind==='gas'?'fuel':'bolt')+'<div><b></b><strong></strong><small></small><small></small></div>';
      const [name,price,source,date]=link.querySelector('div').children;
      name.textContent=(row.title || (kind==='gas'?'Essence':'Recharge')).replace('Recharge électrique','Recharge').replace('Essence ordinaire','Essence').replace('Essence super','Super')+' · '+(row.city || 'QC');
      price.textContent=rate(row);
      const age=Date.now()-(row.updated?.toDate?.() || new Date(row.updated));
      const fresh=age>=0 && age<=86400000;
      source.textContent=(row.demo?'Démo · ':'')+(row.demo ? row.station.replace(' démo ',' ') : row.station || 'Référence Québec')+(fresh && typeof row.available==='boolean' ? row.available?' · Disponible':' · Indisponible':'');
      date.textContent=updated(row.updated);
      link.title=[name.textContent,source.textContent,date.textContent,'Ouvrir la carte'].join(' — ');
      link.setAttribute('aria-label',name.textContent+', '+price.textContent+', '+source.textContent+', '+date.textContent+'. Ouvrir la carte');
      link.onclick=e=>{
        if(e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        openMap(kind,row.demo ? '' : row.city || '',row);
      };
      return link;
    });
    cards.replaceChildren(...nodes);
    Array.from(dots.children).forEach((dot,i)=>dot.setAttribute('aria-pressed',String(i===index)));
  }
  function step(delta){
    if(pairs.length<2) return;
    index=(index+delta+pairs.length)%pairs.length;
    draw();
  }
  function schedule(){
    clearInterval(timer);
    play.setAttribute('aria-label',paused?'Lire':'Pause');
    play.innerHTML=icon(paused?'play':'pause');
    if(!paused && pairs.length>1) timer=setInterval(()=>{
      if(!document.hidden && box.offsetWidth && !box.matches(':focus-within') &&
        !(matchMedia('(hover:hover)').matches && box.matches(':hover'))) step(1);
    },6000);
  }
  function rebuild(){
    const rows=[...nearby,...regional];
    const gas=rows.filter(r=>r.unit==='L'), ev=rows.filter(r=>r.unit!=='L');
    pairs=[];
    if(ev.length && gas.length){
      for(let i=0;i<Math.max(gas.length,ev.length);i++) pairs.push([ev[i%ev.length],gas[i%gas.length]]);
    } else {
      for(const row of rows) pairs.push([row]);
    }
    index=0;
    controls.hidden=pairs.length<2;
    dots.replaceChildren(...pairs.map((_,i)=>{
      const dot=document.createElement('button');
      dot.setAttribute('aria-label','Prix '+(i+1)+' sur '+pairs.length);
      dot.onclick=()=>{index=i;draw();};
      return dot;
    }));
    if(!pairs.length) cards.innerHTML='<a href="#carte" data-greaz-route="carte">'+icon('pin')+'Prix indisponibles · Ouvrir la carte</a>';
    draw();
    schedule();
  }
  prev.onclick=()=>step(-1);
  next.onclick=()=>step(1);
  play.onclick=()=>{paused=!paused;schedule();};
  reduced.addEventListener?.('change',()=>{paused=reduced.matches;schedule();});
  box.addEventListener('touchstart',e=>{origin=e.touches[0];},{passive:true});
  box.addEventListener('touchend',e=>{
    if(!origin) return;
    const dx=e.changedTouches[0].clientX-origin.clientX;
    if(Math.abs(dx)>40 && Math.abs(dx)>Math.abs(e.changedTouches[0].clientY-origin.clientY)) step(dx<0?1:-1);
    origin=null;
  });
  async function load(){
    if(!box.offsetWidth || loading || Date.now()-loaded<300000) return;
    loading=true;
    try{
      const data=GreazEnvironment.local ? await fetch('/__test/public-energy').then(r=>r.json()) :
        (await db.collection('settings').doc('market_prices').get()).data();
      regional=GreazDashboard.energySlides(data || {}).map(row=>({...row,demo:GreazEnvironment.local}));
    }catch{regional=[];}
    loaded=Date.now();loading=false;
    rebuild();
  }
  new MutationObserver(load).observe(document.body,{attributes:true,attributeFilter:['class','data-space']});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) load();});
  setInterval(()=>{ if(!document.hidden) load(); },60000);
  load();

  const pickers=document.querySelectorAll('.gp-categories');
  const status=$('gp-station-status');
  let kind='garage', layer, generation=0, cached;
  function select(value){
    kind=value;
    for(const picker of pickers) for(const b of picker.children) b.setAttribute('aria-pressed',String(b.dataset.kind===kind));
  }
  function clear(){
    generation++;
    layer?.remove();
    layer=null;
    status.textContent='';
    $('gp-stations').replaceChildren();
  }
  function openMap(value,query,row){
    select(value);
    const point=row && !row.demo && stationDirectionsUrl(row.lat,row.lng) ? row : undefined;
    if(point) query='';
    ccRevealMap(query);
    const ready=switchView('map');
    if(!query) ready.then(()=>{
      if(greazRoute()!=='carte') return;
      if(point) leafletMap?.setView([row.lat,row.lng],13);
      refresh(point);
    });
  }
  async function refresh(point){
    clear();
    if(kind==='garage' || greazRoute()!=='carte' || clientUser) return;
    if(nearby.length){nearby=[];rebuild();}
    const center=point || _refPoint || leafletMap?.getCenter();
    if(!center){status.textContent='Choisis une ville pour voir les stations.';return;}
    const ticket=generation;
    const params=new URLSearchParams({lat:center.lat.toFixed(3),lng:center.lng.toFixed(3),limit:8,max_km:kind==='gas'?3:5});
    const key=kind+'?'+params;
    status.textContent='Recherche de stations…';
    try{
      if(cached?.key!==key || Date.now()-cached.at>300000){
        const url=kind==='gas'?SUPABASE_GAS_PRICES_URL:SUPABASE_EV_CHARGING_URL;
        const pending=fetch(url+'?'+params,{headers:GreazEnvironment.local?{}:{Authorization:'Bearer '+SUPABASE_ANON_KEY},signal:AbortSignal.timeout(12000)})
          .then(async r=>{
            if(!r.ok) throw Error();
            const data=await r.json();
            if(!data.ok || !Array.isArray(data.stations)) throw Error();
            return data.stations;
          });
        cached={key,at:Date.now(),pending};
      }
      const results=await cached.pending;
      if(ticket!==generation || greazRoute()!=='carte' || clientUser) return;
      nearby=stations(results,kind);
      rebuild();
      if(leafletMap) layer=L.layerGroup().addTo(leafletMap);
      for(const row of nearby){
        const title=[row.station || row.title,rate(row),Number.isFinite(row.distance)?number(row.distance)+' km':'',updated(row.updated)].filter(Boolean).join(' · ');
        const link=document.createElement('a');
        link.textContent=title;
        link.href=stationDirectionsUrl(row.lat,row.lng);
        link.target='_blank';link.rel='noopener noreferrer';
        $('gp-stations').append(link);
        if(layer) L.marker([row.lat,row.lng],{title,icon:L.divIcon({className:'gp-marker '+kind,html:icon(kind==='gas'?'fuel':'bolt'),iconSize:[36,36]})})
          .bindPopup(link.cloneNode(true)).addTo(layer);
      }
      status.textContent=nearby.length ? 'En plus des garages · '+nearby.length+' résultat(s) à proximité' : 'Aucune station avec coordonnées dans ce secteur. Essaie une autre ville.';
    }catch{
      if(ticket!==generation) return;
      cached=null;
      status.textContent='Stations indisponibles pour le moment. Réessaie ou consulte les garages.';
    }
  }
  for(const picker of pickers) picker.onclick=e=>{
    const button=e.target.closest('button');
    if(!button) return;
    select(button.dataset.kind);
    if(greazRoute()==='carte') refresh();
  };
  $('gp-location').onsubmit=e=>{e.preventDefault();openMap(kind,$('gp-location').querySelector('input').value.trim());};
  $('gp-gps').onclick=()=>{
    const msg=$('gp-location-status');
    if(!navigator.geolocation){msg.textContent='Localisation indisponible. Saisis une ville.';return;}
    msg.textContent='Localisation en cours…';
    navigator.geolocation.getCurrentPosition(({coords})=>{
      msg.textContent='';
      if(greazRoute()!=='accueil' || clientUser) return;
      ccRevealMap('');
      switchView('map').then(ok=>{
        if(greazRoute()!=='carte') return;
        if(ok) leafletMap.fire('locationfound',{latlng:L.latLng(coords.latitude,coords.longitude)});
        else status.textContent='Carte indisponible. Essaie une recherche par ville.';
      });
    },()=>{msg.textContent='Position indisponible. Saisis ta ville pour continuer.';},{timeout:8000,maximumAge:300000});
  };
  root.GreazEnergy={refresh,leave(){clear();select('garage');},reset(){
    clear();select('garage');cached=null;nearby=[];$('gp-location').reset();rebuild();
  }};
})(globalThis);
