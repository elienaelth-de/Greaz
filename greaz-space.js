(function(){
  'use strict';
  const $ = id => document.getElementById(id);
  const D = GreazDashboard;
  const icon = D.icon;
  const esc = value => escHtml(String(value ?? ''));
  const number = n => n.toLocaleString('fr-CA');
  const money = cents => (cents/100).toLocaleString('fr-CA',{ style:'currency',currency:'CAD',minimumFractionDigits:cents%100 ? 2 : 0 });
  const link = (route,label) => `<a href="#${route}" data-greaz-route="${route}">${label}</a>`;
  const sheet = $('space-sheet');
  const alerts = $('space-alerts');
  const limit = $('space-limit');
  const sidebar = $('account-page-links');
  const primary = [['mon-espace','Accueil','home'],['mes-rendez-vous','Rendez-vous','calendar'],['entretien','Entretien','tool'],['messages','Messages','chat']];
  const extra = [['mes-vehicules','Mon véhicule','car'],['mes-rendez-vous','Mes rendez-vous','calendar'],['entretien','Entretien et suivi','tool'],['recompenses','Mes points','coins'],['abonnement','Mon abonnement','crown'],['factures','Paiements','wallet'],['historique','Historique','history'],['parametres','Paramètres','settings'],['consultation','Aide et contact','help']];
  const promo = '<div class="space-promo"><div class="promo-auto" aria-hidden="true"></div><div><b>Gérer plus d’une auto ?</b><p>Découvre les options pour ajouter un véhicule.</p>'+link('abonnement','Découvrir les plans '+icon('arrow'))+'</div></div>';
  const navLink = ([route,label,symbol]) => link(route,icon(symbol)+label+(route === 'messages' ? '<span class="chat-count" data-chat-count hidden></span>' : ''));
  $('space-tabs').innerHTML = primary.map(navLink).join('')+'<button aria-haspopup="dialog">'+icon('user')+'Mon espace</button>';
  $('space-tabs').querySelector('button').onclick = () => {
    const profile = clientData;
    if(!profile) return;
    const car = profile.vehicles?.[0];
    const subtitles = [car ? GreazVehicles.label(car) : 'Ajoute ton auto', 'À venir et historique','Calendrier selon le kilométrage',
      number(Number(profile.points || 0))+' pts (réservations confirmées)',(profile.vehicle_plan?.name || 'Greaz')+' · '+(profile.vehicles?.length || 0)+' véhicule(s)',
      'Factures, reçus et dépenses','Services et entretiens','Préférences, notifications, sécurité','Questions, support et suggestions'];
    sheet.innerHTML = '<form method="dialog"><button aria-label="Fermer">×</button></form><h2>Mon espace</h2>'
      +extra.map(([route,label,symbol],i) => link(route,icon(symbol)+'<span><b>'+label+'</b><small>'+esc(subtitles[i])+'</small></span>'+(i===4 && isMember() ? '<em>Actif</em>' : icon('chevron')))).join('')
      +(GreazVehicles.vehicleLimit(profile)===1 ? promo : '')+link('mes-demandes','Mes demandes')+link('soumission','Demander une soumission')+link('decouvrir','Découvrir')
      +(GreazInstall.installed ? '<p>Greaz est installé.</p>' : '<button id="space-install">Installer Greaz</button>')+'<button id="space-logout">Se déconnecter</button>';
    if($('space-install')) $('space-install').onclick = () => { sheet.close(); installPwa(); };
    $('space-logout').onclick = () => { sheet.close(); clientLogout(); };
    sheet.showModal();
  };
  for(const modal of [sheet,limit,alerts]){
    modal.addEventListener('click',e => {
      if(e.target.closest('a')) modal.close();
      if(e.target === modal && e.clientY < modal.getBoundingClientRect().top) modal.close();
    });
  }
  $('space-replace').onclick = () => {
    limit.close();
    if(clientData.vehicles.length === 1) removeVehicle(clientData.vehicles[0].vehicle_id,true);
    else navigateGreaz('mes-vehicules');
  };
  const symbols = Object.fromEntries([...primary,...extra].map(([r,,s]) => [r,s]));
  symbols['mes-vehicules'] = 'tool';
  for(const item of sidebar.querySelectorAll('a')){
    const label = item.textContent.trim();
    item.title = label;
    item.setAttribute('aria-label',label);
    item.querySelector('.account-tab-icon')?.remove();
    item.insertAdjacentHTML('afterbegin',icon(symbols[item.dataset.greazRoute] || 'document'));
  }
  const collapse = $('space-collapse');
  collapse.insertAdjacentHTML('beforebegin',promo);
  function compact(on){
    document.body.classList.toggle('space-small',on);
    collapse.title = on ? 'Déployer le menu' : 'Réduire le menu';
    collapse.setAttribute('aria-expanded',String(!on));
    collapse.innerHTML = icon('menu');
    collapse.setAttribute('aria-label',collapse.title);
  }
  const tablet = matchMedia('(min-width:901px) and (max-width:1150px)');
  compact(tablet.matches);
  tablet.addEventListener('change',event => compact(event.matches));
  collapse.onclick = () => compact(!document.body.classList.contains('space-small'));
  const routes = [...extra,...primary.filter(([r]) => !extra.some(([id]) => id === r)),['mes-demandes','Mes demandes'],['soumission','Demander une soumission'],['decouvrir','Découvrir'],['carte','Carte des garages'],['prix','Vérifier un prix'],['mon-profil','Mon profil'],['evaluation','Demander une évaluation'],['assurance','Assurance']];
  $('space-tools').innerHTML = '<div>'+icon('search')+'<input type="search" placeholder="Rechercher un service, un conseil, un garage…" aria-label="Rechercher une page ou un service"><div hidden></div></div>'
    +link('prix-carburant',icon('fuel')+'<span>Énergie</span>')+link('notifications',icon('bell'));
  const [energy,bell] = $('space-tools').querySelectorAll('a');
  energy.setAttribute('aria-label','Prix de l’énergie');
  function notify(total){
    bell.setAttribute('aria-label',total ? 'Notifications · '+total : 'Notifications');
    bell.classList.toggle('has-alerts',total > 0);
    bell.dataset.count = String(total);
  }
  notify(0);
  bell.setAttribute('aria-haspopup','dialog');
  bell.onclick = event => {
    event.preventDefault();
    const { unread, estimated } = D.chatStatus(clientChatData);
    const replies = unread ? (estimated ? 'Réponses non lues' : unread+' réponse(s) non lue(s)') : 'Messages';
    const confirmed = Object.values(_seenRdvStatus).filter(s => s === 'confirme').length;
    alerts.innerHTML = '<form method="dialog"><button aria-label="Fermer">×</button></form><h2>Notifications</h2>'
      +link('messages',icon('chat')+replies)
      +link('mes-rendez-vous',icon('calendar')+(confirmed ? confirmed+' rendez-vous confirmé(s) à venir' : 'Mes rendez-vous'))
      +link('historique',icon('document')+'Historique des services')
      +link('notifications',icon('menu')+'Régler mes notifications');
    alerts.showModal();
    clearClientNotifBadge();
  };
  const search = $('space-tools').querySelector('input');
  const results = search.nextElementSibling;
  const normalize = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  search.oninput = search.onfocus = () => {
    const matches = routes.filter(([,label]) => normalize(label).includes(normalize(search.value.trim())));
    results.innerHTML = matches.map(([route,label]) => link(route,label)).join('') || 'Aucun résultat';
    results.hidden = false;
  };
  search.onkeydown = e => {
    if(e.key === 'Escape') results.hidden = true;
    if(e.key === 'Enter') results.querySelector('a')?.click();
  };
  search.parentElement.onfocusout = e => { if(!search.parentElement.contains(e.relatedTarget)) results.hidden = true; };
  // The dashboard and vehicle page reuse the same DOM. Keep a single form
  // so answers survive switching between the dialog and the inline card.
  function syncCheckin(name){
    const garage = document.querySelector('#account-body .dashboard-garage');
    if(!garage) return;
    const dialog = $('checkin-dialog');
    const card = $('chk-card');
    if(name !== 'mon-espace' || !clientUser || !isCheckinDue()){
      if(dialog){
        dialog.close();
        if(card) garage.append(card);
        dialog.remove();
      }
      if(!clientUser || !isCheckinDue()) card?.remove();
      return;
    }
    if(dialog) return;
    const modal = document.createElement('dialog');
    modal.id = 'checkin-dialog';
    modal.setAttribute('aria-labelledby','chk-title');
    modal.innerHTML = '<button type="button" aria-label="Fermer" class="checkin-close">×</button>';
    modal.firstChild.onclick = () => modal.close();
    if(card) modal.append(card);
    else modal.insertAdjacentHTML('beforeend',renderCheckinCard());
    garage.after(modal);
    modal.showModal();
  }
  function route(name){
    results.hidden = true;
    document.body.dataset.space = name;
    syncCheckin(name);
    for(const item of $('space-tabs').children){
      const active = item.dataset.greazRoute === name || (!item.dataset.greazRoute && !primary.some(([r]) => r === name));
      if(active) item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    }
    if(!clientUser){ sheet.replaceChildren(); sheet.close(); limit.close(); alerts.close(); alerts.replaceChildren(); search.value = ''; }
  }

  function content(id,html){
    const box = $('space-'+id)?.querySelector('.space-content');
    if(box){ box.innerHTML = html; box.removeAttribute('aria-busy'); }
    return box;
  }
  function car(profile,v){
    if(!v) return content('car','<p>Ajoute ton auto pour commencer.</p><button onclick="openVehicleForm()">Ajouter une auto</button>');
    const photo = vehiclePhotoSource(v.photo_url);
    const km = GreazVehicles.mileageValue(v.km);
    const stale = Date.parse(GreazCivilDate.today())-Date.parse(v.km_recorded_on) > 180*86400000;
    const fallback = '<svg viewBox="0 0 240 110" aria-hidden="true"><path fill="#dce6ff" d="M12 79l6-26 22-5 28-29h79l36 28 36 8 9 24-8 8H21Z"/><path fill="#7295d8" d="M52 46l21-21h32v21zm60 0V25h32l28 21Z"/><path fill="none" stroke="#3659d9" stroke-width="4" d="M9 81h217M17 59h17m161 2h22"/><g fill="#263e72" stroke="#fff" stroke-width="5"><circle cx="53" cy="83" r="19"/><circle cx="181" cy="83" r="19"/></g></svg>';
    const ev = /lectri/i.test(v.fuel);
    const stock = GreazEnvironment.local && profile.dashboard_demo && v.year === '2021' &&
      ((v.make === 'Ford' && v.model === 'Mustang Mach-E') || (v.make === 'Toyota' && v.model === 'RAV4'));
    const visual = photo ? '<img alt="" src="'+esc(photo)+'">' : stock ? '<div class="studio '+(v.make === 'Ford' ? 'ford' : 'toyota')+'" role="img" aria-label="Illustration du modèle"></div>' : fallback;
    const box = content('car',`<div class="space-auto"><div class="space-photo">${visual}</div><div class="car-info">
      <div class="space-row"><strong><span class="mobile-year">${esc(v.year)} </span>${esc([v.make,v.model].join(' '))}</strong><button id="space-edit" aria-label="Modifier le véhicule">${icon('edit')}</button></div>
      <div class="car-spec"><b>${icon(ev?'bolt':'fuel')}<span class="car-year">${esc(v.year)} · </span>${esc(v.fuel || 'À préciser')}</b>
      <button id="space-km" aria-label="Mettre à jour le kilométrage" title="Mettre à jour le kilométrage">${icon('speed')}${km == null ? 'Ajouter les km' : number(km)+' km'}</button>
      ${v.plate ? '<span class="car-plate">'+esc(v.plate)+'</span>' : ''}</div>
      <div class="car-meta"><small>${v.color ? esc(v.color)+' · ' : ''}${v.km_recorded_on ? (stale ? 'À actualiser · ' : 'Relevé du ')+esc(fmtExpDate(v.km_recorded_on)) : 'Date du relevé inconnue'}</small>
      <button onclick="openVehicleForm()" aria-label="Ajouter une auto" title="Ajouter une auto">${icon('plus')}</button></div></div></div>`);
    const img = box.querySelector('img');
    if(img) img.onerror = () => { img.outerHTML = fallback; };
    $('space-km').onclick = () => { navigateGreaz('mes-vehicules'); openVehicleMileage(v.vehicle_id); };
    $('space-edit').onclick = () => openVehicleForm(v.vehicle_id);
  }
  function service(v,records,historyUnavailable = false){
    if(!v || !v.fuel || !v.make || !v.model || !v.year){
      content('maintenance','<p>Tes prochaines recommandations apparaîtront ici. Complète la fiche de ton auto.</p>'+link('mes-vehicules','Mes véhicules'));
      return content('condition','Non renseigné');
    }
    const plan = D.maintenance(v,records,GreazCivilDate.today());
    const distance = plan.remaining == null ? (plan.due == null ? 'Échéance à préciser' : 'Kilométrage à préciser') : (plan.remaining < 0 ? 'Dépassé de ' : 'Dans ')+number(Math.abs(plan.remaining))+' km';
    content('maintenance',`<strong class="distance">${distance}</strong>
      ${plan.remaining == null ? '' : '<div class="space-row"><b>'+number(Number(v.km))+' km</b><b>'+number(plan.due)+' km</b></div><progress aria-label="Progression vers l’entretien" max="'+plan.interval+'" value="'+Math.min(plan.interval,Math.max(0,plan.interval-plan.remaining))+'"></progress>'}
      <div class="service-tasks"><b>${plan.status}</b><ul>${plan.tasks.map(t => '<li>'+esc(t)+'</li>').join('')}</ul>${icon('calendar')}</div>
      <small title="${esc(plan.source || 'Vérifie le manuel de ton auto.')}">${plan.estimated ? 'Estimation selon le kilométrage' : 'Repère indicatif'}${plan.date ? ' · '+esc(fmtExpDate(plan.date))+' ('+plan.days+' jours)' : ''}</small>
      ${historyUnavailable ? '<small>Historique temporairement indisponible.</small>' : ''}
      ${link('carte',icon('calendar')+'Prendre rendez-vous')}`);
    const items = [['Batterie','battery'],['Freins','brake'],['Pneus','wheel'],[/lectri/i.test(v.fuel) ? 'Systèmes électriques' : 'Moteur','chip']];
    content('condition','<div class="space-checks">'+items.map(([name,symbol]) => {
      const row = plan.history.find(r => r.inspections?.[name]);
      return '<div>'+icon(symbol)+'<b>'+esc(name.replace(' électriques',''))+'</b><small>'+(row ? esc(row.inspections[name])+' · '+esc(fmtExpDate(row.date)) : 'À vérifier')+'</small></div>';
    }).join('')+'</div>');
  }
  function variation(delta,base){
    if(!base || delta == null) return '';
    return '<em class="'+(delta<0 ? 'down' : 'up')+'">'+(delta>0 ? '+' : '')+number(Math.round(delta/base*1000)/10)+' %</em>';
  }
  function value(v,months=12){
    const { current,points,delta } = D.valuation(v?.valuations,months);
    if(!current) return content('value','<p>On n’a pas encore assez de données pour afficher un historique.</p>'+link('evaluation-vehicule','Voir les comparables')+' · '+link('evaluation','Demander une évaluation'));
    const low = Math.min(...points.map(p => p.cents)), high = Math.max(...points.map(p => p.cents));
    const start = Date.parse(points[0].date), span = Date.parse(current.date)-start;
    const coords = points.map(p => [8+384*(Date.parse(p.date)-start)/(span || 1),92-80*(p.cents-low)/(high-low || 1)]);
    const expanded = $('space-value').querySelector('details')?.open;
    const box = content('value',`<div class="space-row"><strong>${money(current.cents)}</strong>${variation(delta,points[0].cents)}<select aria-label="Période de valorisation">${[3,6,12].map(n => '<option value="'+n+'" '+(n === months ? 'selected' : '')+'>'+n+' mois</option>').join('')}</select></div>
      <details class="valuation-more"><summary>Voir l’évolution détaillée ${icon('arrow')}</summary>
      <small>${esc(current.source || 'Estimation enregistrée')} · Estimation indicative</small>
      ${points.map(p => '<p>'+esc(fmtExpDate(p.date))+' · '+money(p.cents)+'</p>').join('')}</details>
      <div class="chart-wrap"><svg class="space-chart" viewBox="0 0 400 106" role="img" aria-label="Valeurs du véhicule, détails dans l’historique">
      <defs><linearGradient id="value-fill" x2="0" y2="1"><stop stop-color="#5687ff" stop-opacity=".5"/><stop offset="1" stop-color="#5687ff" stop-opacity=".05"/></linearGradient></defs>
      <polygon points="8,106 ${coords.join(' ')} ${coords.at(-1)[0]},106" fill="url(#value-fill)"/>
      <polyline points="${coords.join(' ')}" stroke="currentColor" fill="none" stroke-width="2.6"/>${coords.map(([x,y]) => '<circle cx="'+x+'" cy="'+y+'" r="5" fill="white" stroke="currentColor" stroke-width="2.5"/>').join('')}</svg>
      <div class="axis">${points.map(p => '<span>'+esc(new Date(p.date+'T12:00:00').toLocaleDateString('fr-CA',{month:'short'}))+'</span>').join('')}</div>
      <small>${delta == null ? 'Variation indisponible' : (delta>0 ? '+' : '')+money(delta)+' depuis le '+esc(fmtExpDate(points[0].date))} · Valeur indicative</small></div>`);
    if(expanded) box.querySelector('details').open = true;
    box.querySelector('select').onchange = e => { value(v,Number(e.target.value)); box.querySelector('select').focus(); };
  }
  function energyArt(charge){
    const artwork = charge
      ? '<path fill="#aabbd0" d="M28 7h25q8 0 8 9v80H20V16q0-9 8-9"/><rect x="17" y="7" width="36" height="92" rx="7" fill="#edf5ff"/><rect x="21" y="11" width="28" height="81" rx="6" fill="#142332"/><circle cx="35" cy="30" r="12" fill="#14563e"/><path d="M37 18 27 32h7l-2 10 11-15h-8Z" fill="#45f676"/><path d="M34 60v10C34 96 4 92 7 63Q8 54 21 55" fill="none" stroke="#09141b" stroke-width="5"/><rect x="28" y="48" width="14" height="17" rx="4" fill="#3de483"/><rect x="30" y="50" width="10" height="13" rx="3" fill="#172533"/>'
      : '<path d="M7 43Q12 26 34 26" stroke="#b9c6d3" stroke-width="7" fill="none"/><path d="M8 41Q12 28 34 25" stroke="white" stroke-width="2" fill="none"/><path d="M54 54Q72 62 63 100" fill="none" stroke="#0d131e" stroke-width="7"/><path d="M28 19 43 19 64 43 54 56 32 39 22 34Z" fill="#c91222"/><path d="M26 23 41 22 55 38 50 43 29 34Z" fill="#ff3940"/><path d="M36 40 50 54 43 60 26 44 29 37" stroke="#1b2330" stroke-width="5" fill="none"/><path d="M8 46Q-3 62 8 63Q18 62 8 46" fill="#ffb224"/>'
    return '<svg aria-hidden="true" class="energy-art" viewBox="0 0 72 100">'+artwork+'</svg>';
  }
  function stationMapLink(station, demo){
    const directions = stationDirectionsUrl(station.lat, station.lng);
    const search = new URL('https://www.google.com/maps/search/');
    const kind = station.unit !== 'L' ? 'borne de recharge électrique' :
      /diesel/i.test(station.title) ? 'station-service diesel' : 'station-service';
    const location = demo ? '' : [station.station,station.address,station.city].filter(Boolean).join(' ');
    search.searchParams.set('api','1');
    search.searchParams.set('query',location ? kind+' '+location : kind+' à proximité');
    return 'href="'+esc(directions || search.href)+'" target="_blank" rel="noopener noreferrer"';
  }
  let timer;
  function carousel(slides,demo){
    clearInterval(timer);
    if(!slides.length) return content('energy','<p>Les prix ne sont pas disponibles pour le moment.</p>'
      +'<a '+stationMapLink({unit:'L'})+'>Stations-service</a> · <a '+stationMapLink({unit:'kWh'})+'>Bornes de recharge</a>');
    $('space-energy').classList.add('has-prices');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let index = 0, paused = false, touch;
    const box = content('energy','<div class="space-slide"></div><div class="space-controls"><button aria-label="Précédent">‹</button><span></span><button aria-label="Suivant">›</button><button>Pause</button></div>');
    box.setAttribute('aria-label',demo ? 'Prix de démonstration' : 'Prix de l’énergie');
    const [prev,next,play] = box.querySelectorAll('button');
    const controls = box.querySelector('.space-controls');
    controls.hidden = slides.length === 1;
    function draw(step){
      index = (index+step+slides.length)%slides.length;
      const first = slides[index];
      const other = slides.find(s => (s.unit === 'L') !== (first.unit === 'L')) || slides[(index+1)%slides.length];
      box.firstChild.innerHTML = (slides.length > 1 ? [first,other] : [first]).map(s => {
        const charge = s.unit !== 'L';
        const date = s.updated?.toDate?.() || new Date(s.updated || NaN);
        const stale = Date.now()-date > 86400000;
        const info = [s.station,s.city,Number.isFinite(s.distance) && number(s.distance)+' km',charge && Number.isFinite(s.kw) && s.kw+' kW',
          charge && s.station && (s.available == null ? 'Disponibilité inconnue' : s.available ? 'Disponible' : 'Indisponible')].filter(Boolean);
        const time = Number.isFinite(+date) ? (stale ? 'À vérifier · ' : '')+date.toLocaleString('fr-CA',{dateStyle:'short',timeStyle:'short'}) : 'Date inconnue';
        const name = s.title === 'Essence ordinaire' ? 'Essence' : s.title === 'Essence super' ? 'Super' : charge ? 'Recharge' : s.title;
        const price = s.price.toLocaleString('fr-CA',{minimumFractionDigits:2})+' $/'+s.unit;
        return '<a '+stationMapLink(s,demo)+' class="'+(charge?'charge':'petrol')+'" title="Google Maps · '+esc([...info,time].join(' · '))+'">'
          +icon(charge?'bolt':'fuel')+'<div><b>'+esc(name)+' (QC)</b><strong>'+price+'</strong>'
          +'<small>'+esc(info.slice(0,1).join('') || 'Prix de référence')+(Number.isFinite(s.distance) ? ' · '+number(s.distance)+' km' : '')+'</small>'
          +'<small class="'+(stale ? 'outdated' : '')+'">'+(stale ? 'À vérifier' : charge && s.kw ? esc(s.kw)+' kW · '+esc(info.at(-1)) : esc(time))+'</small></div>'+energyArt(charge)+icon('chevron')+'</a>';
      }).join('');
      controls.querySelector('span').innerHTML = slides.map((_,i) => '<i class="'+(i === index ? 'selected' : '')+'"></i>').join('');
      controls.querySelector('span').setAttribute('aria-label',(index+1)+' sur '+slides.length);
    }
    prev.onclick = () => draw(-1);
    next.onclick = () => draw(1);
    function playback(){
      play.setAttribute('aria-label',paused ? 'Lire' : 'Pause');
      play.textContent = paused ? '▶' : 'Ⅱ';
    }
    playback();
    play.onclick = () => { paused = !paused; playback(); };
    box.ontouchstart = e => { touch = e.touches[0].clientX; };
    box.ontouchend = e => { const dx = e.changedTouches[0].clientX-touch; if(Math.abs(dx)>45) draw(dx<0 ? 1 : -1); };
    draw(0);
    play.hidden = motion.matches;
    if(slides.length > 1) timer = setInterval(() => {
      if(!box.isConnected) return clearInterval(timer);
      play.hidden = motion.matches;
      if(!paused && !motion.matches && !document.hidden && box.offsetWidth && !box.matches(':focus-within') && !(matchMedia('(hover:hover)').matches && box.matches(':hover'))) draw(1);
    },6000);
  }
  function invoices(records,year){
    const box = content('expenses',`<select aria-label="Période des dépenses"><option>${year}</option><option>${year-1}</option><option value="custom">Dates personnalisées</option></select>
      <div hidden><input type="date" aria-label="Du" value="${year}-01-01"><input type="date" aria-label="Au" value="${year}-12-31"></div><div></div>`);
    const select = box.querySelector('select'), dates = select.nextElementSibling;
    const [start,end] = dates.children;
    const session = captureClientSession();
    let version = 0;
    async function update(){
      const request = ++version;
      dates.hidden = select.value !== 'custom';
      const from = dates.hidden ? select.value+'-01-01' : start.value;
      const to = dates.hidden ? select.value+'-12-31' : end.value;
      const summary = box.lastElementChild;
      const heading = $('space-breakdown').querySelector('h2');
      heading.innerHTML = icon('calendar')+'Dépenses par catégorie'+(dates.hidden ? ' ('+esc(select.value)+')' : '');
      if(!from || !to || from > to){ summary.textContent = 'Choisis une période valide.'; content('breakdown','Période invalide.'); content('recent','Période invalide.'); return; }
      let selected = records;
      if(from < (year-1)+'-01-01'){
        const active = () => request === version && box.isConnected && isClientSession(session);
        summary.textContent = 'Calcul en cours…';
        content('recent','Chargement…');
        try {
          selected = await readFirestorePages(db.collection('expenses').where('client_uid','==',session.user.uid)
            .where('date','>=',from).where('date','<=',to).orderBy('date','desc'),active);
          if(!active()) return;
        } catch {
          if(active()){ summary.textContent = 'Période indisponible.'; content('recent',link('factures','Voir mes factures')); }
          return;
        }
      }
      const {total,rows,categories} = D.expenses(selected,from,to);
      const previous = D.expenses(records,(year-1)+'-01-01',(year-1)+'-12-31');
      const compare = Number(select.value) === year && previous.total && rows.length ? variation(total-previous.total,previous.total)+' vs '+(year-1) : '';
      summary.innerHTML = '<div class="space-row"><strong>'+money(total)+'</strong><span>'+rows.length+' facture'+(rows.length>1?'s':'')+'</span><span>'+compare+'</span></div>';
      const colors = ['#1956ff','#9270ff','#81bcff','#19a384','#e59621','#426482','#ac477e','#4d9ecc','#785829'];
      let offset = 0;
      const legend = [], stops = [];
      for(const [key,cents] of categories){
        const pct = total ? cents/total*100 : 0;
        const color = colors[legend.length%colors.length];
        stops.push(color+' '+offset+'% '+(offset+pct)+'%');
        offset += pct;
        legend.push('<li><i style="background:'+color+'"></i>'+esc(expenseCategoryInfo(key).label)+'<small>'+money(cents)+'</small><b>'+number(Math.round(pct*10)/10)+' %</b></li>');
      }
      content('breakdown',total ? '<div class="donut" aria-hidden="true" style="background:conic-gradient('+stops.join(',')+')"><div><b>'+money(total)+'</b>Total</div></div><ul>'+legend.join('')+'</ul>' : 'Aucune dépense pour cette période.');
      const recent = content('recent',rows.slice(0,3).map(r => {
        const url = safeWebUrl(r.facture_url);
        return '<details><summary>'+icon(r.category === 'pneus' ? 'wheel' : 'tool')+'<span>'+esc(r.description || expenseCategoryInfo(r.category).label)+'<small>'+esc(fmtExpDate(r.date))+'</small></span><b>'+fmtMoney(r.total)+'</b>'
          +(r.payment_status ? '<em class="'+(r.payment_status === 'Payée' ? 'up' : '')+'">'+esc(r.payment_status)+'</em>' : '')+'</summary><p>'+esc(r.merchant || 'Fournisseur inconnu')+' · '+esc(r.payment_status || 'Paiement non renseigné')+'</p>'
          +(url ? '<a target="_blank" rel="noopener" href="'+esc(url)+'">Voir la facture</a>' : '')+'</details>';
      }).join('') || '<p>Aucune facture pour cette période.</p>');
      recent.insertAdjacentHTML('beforeend',`<div class="space-actions">${link('factures','Voir tout →')}<button onclick="openReceiptCapture('expenses')" aria-label="Ajouter une facture" title="Ajouter une facture">${icon('plus')}</button></div>`);
    }
    $('space-expenses').updateRecords = rows => { records = rows; update(); };
    box.onchange = update;
    update();
  }
  async function ledger(session){
    const box = $('space-ledger');
    if(!box || !session.user) return;
    try {
      const rows = await readFirestorePages(db.collection('reward_entries').where('uid','==',session.user.uid),() => box.isConnected && isClientSession(session));
      if(!box.isConnected || !isClientSession(session)) return;
      box.innerHTML = '<h3>Historique des points</h3>'+ (rows.sort((a,b) => b.created_at.localeCompare(a.created_at)).map(r => '<p>'+esc(fmtExpDate(r.created_at.slice(0,10)))+' · '+(r.kind === 'reversal' ? 'Annulation' : r.kind === 'profile' ? 'Profil' : 'Demande ou rendez-vous')+' · '+esc(r.points)+' pts</p>').join('') || 'Aucune transaction.');
    } catch { box.textContent = 'Historique des points indisponible.'; }
  }
  function refreshVehicle(profile){
    const v = profile.vehicles?.[0];
    const box = $('space-car');
    if(!box) return;
    car(profile,v);
    value(v,Number($('space-value')?.querySelector('select')?.value) || 12);
    const session = captureClientSession();
    const active = () => box.isConnected && isClientSession(session) && profile.vehicles?.[0] === v;
    if(!v || !GreazVehicles.hasId(v)) return service(null,[]);
    const query = db.collection('service_history').where('client_uid','==',session.user.uid).where('vehicle_id','==',v.vehicle_id);
    readFirestorePages(query,active).then(rows => { if(active()) service(v,rows); }).catch(() => {
      if(active()) service(v,[],true);
    });
  }
  function subscription(profile){
    const plan = profile.vehicle_plan?.expires_ms > Date.now() ? profile.vehicle_plan : null;
    const status = isMember() ? 'Actif' : localMembershipLabels[profile.membership?.state] || 'Inactif';
    content('plan',link('abonnement','<span>'+esc(plan?.name || (isMember() ? 'Greaz Collection' : 'Standard'))+'</span><em class="'+(isMember()?'up':'')+'">'+esc(status)+'</em>')
      +'<small>'+(profile.vehicles?.length || 0)+' / '+GreazVehicles.vehicleLimit(profile)+' véhicule(s)</small>'
      +(GreazVehicles.vehicleLimit(profile) === 1 ? '<div class="plan-offer"><b>Un véhicule par compte</b><small>Besoin de gérer plus d’une auto ?</small>'+link('abonnement','Voir les plans')+'</div>' : ''));
  }
  let expenseVersion = 0;
  function refreshExpenses(){
    const panel = $('space-expenses');
    const session = captureClientSession();
    if(!panel || !session.user) return;
    const version = ++expenseVersion;
    const active = () => panel.isConnected && version === expenseVersion && isClientSession(session);
    const year = Number(GreazCivilDate.today().slice(0,4));
    const query = db.collection('expenses').where('client_uid','==',session.user.uid).where('date','>=',(year-1)+'-01-01').orderBy('date','desc');
    readFirestorePages(query,active).then(rows => { if(!active()) return;
      if(panel.updateRecords) panel.updateRecords(rows);
      else invoices(rows,year); }).catch(() => {
      if(active() && !panel.updateRecords){ content('breakdown','Répartition indisponible.'); content('expenses','Dépenses indisponibles. '+link('factures','Réessayer')); content('recent',link('factures','Ouvrir mes factures')); }
    });
  }
  function mount(profile){
    syncCheckin(greazRoute());
    const session = captureClientSession();
    const grid = $('space-car').closest('.space-grid');
    const intro = document.createElement('div');
    intro.className = 'space-intro';
    grid.before(intro);
    intro.append($('dashboard-next-booking'));
    const active = () => grid.isConnected && isClientSession(session);
    const demo = GreazEnvironment.local && profile.dashboard_demo === true;
    sidebar.querySelector('.space-promo').hidden = GreazVehicles.vehicleLimit(profile)>1;
    $('dashboard-next-booking').insertAdjacentHTML('beforebegin','<div class="space-greeting"><h2>Bonjour '+esc(profile.prenom)+' 👋</h2>Voici l’état de ton véhicule et les prochaines étapes.'+(demo ? '<span class="demo-label">Démo</span>' : '')+'</div>');
    refreshVehicle(profile);
    subscription(profile);
    refreshExpenses();
    $('space-expenses').querySelector('h2').insertAdjacentHTML('beforeend',link('factures','Voir tout '+icon('chevron')));
    const provider = demo ? async () => profile.demo_energy : async () => (await db.collection('settings').doc('market_prices').get()).data();
    provider().then(data => { if(active()) carousel(D.energySlides(data || {},profile.vehicles?.[0]?.fuel),demo); })
      .catch(() => { if(active()) carousel([],false); });
  }
  // The local project has no Storage emulator. Split demo files into private,
  // bounded documents and resolve them only within an authenticated session.
  async function uploadLocal(file,key,session){
    if(!GreazEnvironment.local || !isClientSession(session) || !file.size || file.size > 8*1024*1024 ||
      !/^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/.test(file.type)) throw new Error('Fichier non pris en charge');
    const ref = db.collection('clients').doc(session.user.uid).collection('demo_receipts').doc(key);
    const batch = db.batch();
    const size = 512*1024;
    const chunks = Math.ceil(file.size/size);
    batch.set(ref,{ name:file.name,type:file.type,chunks });
    for(let i=0;i<chunks;i++){
      const data = new Uint8Array(await file.slice(i*size,(i+1)*size).arrayBuffer());
      batch.set(ref.collection('chunks').doc(String(i)),{ data:firebase.firestore.Blob.fromUint8Array(data) });
    }
    if(!isClientSession(session)) throw new Error('Session terminée');
    await batch.commit();
    return { name:file.name,url:location.origin+'/__test/receipt/'+key };
  }
  if(GreazEnvironment.local) document.addEventListener('click',async event => {
    const anchor = event.target.closest('a[href]');
    if(!anchor || anchor.origin !== location.origin) return;
    const key = /^\/__test\/receipt\/([a-f0-9-]{36})$/.exec(anchor.pathname)?.[1];
    if(!key) return;
    event.preventDefault();
    const session = captureClientSession();
    if(!session.user || !isClientSession(session)) return;
    try {
      const ref = db.collection('clients').doc(session.user.uid).collection('demo_receipts').doc(key);
      const meta = (await ref.get()).data();
      if(!Number.isInteger(meta?.chunks) || meta.chunks < 1 || meta.chunks > 16) throw new Error('Pièce jointe invalide');
      const parts = await Promise.all(Array.from({length:meta.chunks},async (_,i) =>
        (await ref.collection('chunks').doc(String(i)).get()).data().data.toUint8Array()));
      if(!isClientSession(session)) return;
      const download = document.createElement('a');
      download.download = meta.name;
      download.href = URL.createObjectURL(new Blob(parts,{type:'application/octet-stream'}));
      download.click();
      setTimeout(() => URL.revokeObjectURL(download.href),60000);
    } catch { if(isClientSession(session)) toast('Pièce jointe indisponible.','err'); }
  });

  window.GreazSpace = { notify, subscription, uploadLocal, mount, refreshVehicle, refreshExpenses, ledger, route };
  route(greazRoute());
})();
