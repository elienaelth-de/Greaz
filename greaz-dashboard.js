(function(root){
  'use strict';
  const services = {
    consultation: { kind:'consultation', title:'Demander une consultation',
      prompt:'Ex. J’aimerais parler à quelqu’un avant d’acheter un véhicule d’occasion.' },
    evaluation: { kind:'purchase_support', title:'Demander une évaluation',
      prompt:'Ex. Je veux estimer la valeur de mon véhicule avant de le vendre.' },
    assurance: { kind:'insurance_support', title:'Demander de l’aide pour l’assurance',
      prompt:'Ex. Je cherche de l’aide pour comparer mes options d’assurance auto.' }
  };
  const paths = {
    clipboard:'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 12h.1M11 12h5M8 17h.1M11 17h5',
    engine:'M7 3h8m-4 0v4M2 10v7m0-3h3M5 9h3l1-2h6l2 3h2v3l3-2v8l-3-2v2H9l-3-3H5z',
    snow:'M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-1-1-4M17 19l-1-4 4-1M4 14l4 1-1 4M17 5l-1 4 4 1',
    check:'M12 2a10 10 0 1 0 .01 0M7.5 12l3 3 6-6',
    clock:'M12 2a10 10 0 1 0 .01 0M12 6v6l4 2',
    home:'M2 11 12 2l10 9M5 9v12h5v-7h4v7h5V9',
    history:'M3 4v6h6M3 10a9 9 0 1 1 1 7m8-10v5l4 2',
    user:'M12 3a4 4 0 1 0 .01 0M4 21a8 7 0 0 1 16 0',
    crown:'M3 6l5 5 4-8 4 8 5-5-2 13H5zM6 22h12',
    coins:'M9 5a6 3 0 1 0 12 0 6 3 0 1 0-12 0v4m12-4v11q-1 3-7 3M21 10q-2 3-7 3M2 14a6 3 0 1 0 12 0 6 3 0 1 0-12 0v5a6 3 0 0 0 12 0v-5',
    help:'M12 2a10 10 0 1 0 .01 0M9 9a3 3 0 1 1 4 3l-1 2m0 3h.01',
    settings:'M10 2h4l1 3 3 1 3-1 2 4-3 2v3l2 2-2 4-3-1-2 1-1 3h-4l-1-3-3-1-2 1-2-4 2-2v-3L1 9l2-4 3 1 3-1zM12 8a4 4 0 1 0 .01 0',
    wallet:'M2 7q0-3 3-3h14q3 0 3 3v11q0 2-3 2H5q-3 0-3-2zM2 10h20M6 15h4',
    edit:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
    speed:'M3 18a10 10 0 1 1 18 0M12 15l5-6M5 12h1m6-7v2m6 5h1M10 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    battery:'M2 6h20v14H2zM6 3v3m12-3v3M5 13h4m6 0h4m-2-2v4',
    brake:'M12 2a10 10 0 1 0 .01 0M12 8a4 4 0 1 0 .01 0M16 3v5l5 3M4 14h2m5 4h2',
    wheel:'M10 2h4a8 10 0 0 1 0 20h-4a8 10 0 0 1 0-20M15 2a7 10 0 1 0 0 20M16 6a4 6 0 1 0 .01 0M5 6l4 1M3 11h5m-4 5 5-1',
    chip:'M5 5h14v14H5zM8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3M19 8h3m-3 4h3m-3 4h3',
    bolt:'M14 2 4 14h7l-1 8 10-13h-7z',
    bars:'M3 21v-7h4v7zm7 0V8h4v13zm7 0V3h4v18z',
    search:'M10 3a7 7 0 1 0 .01 0m5 12 6 6',
    menu:'M4 6h16M4 12h16M4 18h16',
    bell:'M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20q2 2 4 0',
    document:'M6 3h9l3 3v15H6zM9 11h6m-6 4h6',
    calendar:'M4 6h16v14H4zM8 3v6m8-6v6M4 11h16',
    car:'M5 11l2-5h10l2 5M4 11h16v7H4zM7 18v2m10-2v2M7 14h2m6 0h2',
    star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z',
    shield:'M12 22s7-4 7-10V5l-7-3-7 3v7c0 6 7 10 7 10zm-3-10 2 2 4-4',
    map:'m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',
    fuel:'M4 21V4h11v17M2 21h15M4 11h11m0 4h2v3a2 2 0 0 0 4 0v-7l-3-3',
    compass:'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm3.5 5.5-2 5-5 2 2-5z',
    trend:'M3 3v18h18M7 16l5-5 4 3 5-6',
    tool:'M14 6a5 5 0 0 0-6 6L3 17l4 4 5-5a5 5 0 0 0 6-6l-3 3-4-4z',
    chat:'M4 16a10 8 0 1 1 5 3l-5 2zM8 11h.1m4 0h.1m4 0h.1',
    plus:'M12 5v14M5 12h14',
    chevron:'m9 6 6 6-6 6',
    invoice:'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6m-6 4h6',
    arrow:'M5 12h14m-6-6 6 6-6 6'
  };

  function icon(name){
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
  }
  const chatIllustration = `<svg aria-hidden="true" viewBox="0 0 84 66">
    <defs>
      <linearGradient id="chat-back" x2=".6" y2="1"><stop stop-color="#b8c5ff"/><stop offset="1" stop-color="#7793ff"/></linearGradient>
      <linearGradient id="chat-front" x2=".35" y2="1"><stop stop-color="#789bff"/><stop offset="1" stop-color="#305aff"/></linearGradient>
    </defs>
    <path fill="url(#chat-back)" d="M12 21h29a10 10 0 0 1 10 10v16a10 10 0 0 1-10 10H23l-10 8q-1 1-1-1v-7A10 10 0 0 1 2 47V31a10 10 0 0 1 10-10Z"/>
    <g fill="white"><circle cx="16" cy="39" r="3"/><circle cx="26" cy="39" r="3"/><circle cx="36" cy="39" r="3"/></g>
    <path fill="url(#chat-front)" d="M45 2h26a11 11 0 0 1 11 11v15a10 10 0 0 1-10 10v8q0 2-2 1l-10-9H45a10 10 0 0 1-10-10V12A10 10 0 0 1 45 2Z"/>
    <path stroke="white" stroke-width="3.5" stroke-linecap="round" d="M47 15h23M47 24h15"/>
  </svg>`;
  function render(profile){
    const card = (id,title,symbol) => '<section class="space-card" id="space-'+id+'"><h2>'+icon(symbol)+title+'</h2><div class="space-content" aria-busy="true">Chargement…</div></section>';
    return '<div class="dashboard-overview space-grid">'
      +'<div class="space-feature">'+card('car','Mon auto','car')+card('energy','Prix de l’énergie','fuel')+'</div>'
      +'<section class="space-card space-rental" aria-labelledby="space-rental-title">'
      +'<div class="space-rental-copy"><span class="space-rental-icon">'+icon('car')+'</span>'
      +'<div><h2 id="space-rental-title">Proposer mon auto à la location</h2><p>Ton auto est payée comptant ? Propose-la à Greaz. Notre équipe vérifie son admissibilité et te contacte pour la suite.</p></div></div>'
      +'<div class="space-rental-photo" aria-hidden="true"></div>'
      +'<a id="dashboard-rental" href="#location-auto" data-greaz-route="location-auto">Vérifier l’admissibilité '+icon('arrow')+'</a></section>'
      +card('maintenance','Prochain entretien','tool')+card('value','Valeur estimée','bars')
      +card('condition','État de ton auto','car')
      +'<div class="space-side"><a class="space-card" id="space-points" href="#recompenses" data-greaz-route="recompenses"><h2>'+icon('coins')+'Mes points</h2><strong id="dashboard-points">'+Number(profile.points || 0).toLocaleString('fr-CA')+'</strong> pts<small>Réservations confirmées</small></a>'
      +card('plan','Mon abonnement','crown')+card('expenses','Factures et dépenses','wallet')+card('breakdown','Dépenses par catégorie','calendar')+'</div>'
      +card('recent','Dernières factures','document')
      +'<section class="space-card space-help">'+chatIllustration+'<div><h2>Besoin d’aide pour votre auto ?</h2><p>Un bruit, un voyant ou une question sur l’entretien ? Discutez avec Greaz, on est là pour vous.</p></div>'
      +'<a id="dashboard-chat" href="#messages" data-greaz-route="messages">'+icon('chat')+'Discuter maintenant <span class="chat-count" data-chat-count hidden></span>'+icon('arrow')+'</a></section></div>';
  }

  function expenses(records, from, to){
    const seen = new Set(), categories = new Map(), rows = [];
    let total = 0;
    for(const row of records){
      const cents = Math.round(Number(row.total)*100);
      if(!row.date || row.date < from || row.date > to || !Number.isSafeInteger(cents) || row.total == null) continue;
      const keys = [row.id && 'id:'+row.id, row.submission_id && 'submission:'+row.submission_id,
        row.receipt_id && 'receipt:'+row.receipt_id,
        row.invoice_number && row.merchant && JSON.stringify([String(row.merchant).trim().toLowerCase(),row.invoice_number,row.vehicle_id])].filter(Boolean);
      if(keys.some(key => seen.has(key))) continue;
      keys.forEach(key => seen.add(key));
      const category = row.category || 'autres';
      categories.set(category,(categories.get(category)||0)+cents);
      total += cents;
      rows.push(row);
    }
    return { total, categories, rows:rows.sort((a,b) => b.date.localeCompare(a.date)) };
  }

  function valuation(history, months){
    const all = (Array.isArray(history) ? history : []).filter(p => /^\d{4}-\d\d-\d\d$/.test(p?.date) && Number.isSafeInteger(p.cents) && p.cents > 0)
      .sort((a,b) => a.date.localeCompare(b.date));
    const current = all.at(-1);
    if(!current) return { points:[] };
    const month = p => Number(p.date.slice(0,4))*12 + Number(p.date.slice(5,7));
    const points = all.filter(p => month(current)-month(p) <= months);
    return { current, points, delta:points.length > 1 ? current.cents-points[0].cents : null };
  }

  function maintenance(vehicle, records, today){
    const electric = /lectri/i.test(vehicle.fuel);
    const history = records.filter(row => row.vehicle_id === vehicle.vehicle_id && row.date <= today)
      .sort((a,b) => b.date.localeCompare(a.date));
    const last = history.find(row => row.next_due_date || row.next_due_km || row.scheduled_service);
    const schedule = vehicle.schedule;
    const matched = schedule && [vehicle.make,vehicle.model,vehicle.year,vehicle.fuel].join('|') === schedule.vehicle;
    const interval = matched && Number.isInteger(schedule.interval) && schedule.interval > 0 ? schedule.interval : 10000;
    // Crossing an odometer milestone does not establish that service took place.
    const reading = value => /^\d+$/.test(String(value ?? '').trim()) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
    const km = reading(vehicle.km);
    const base = reading(last?.km) ?? reading(vehicle.last_service_km);
    const recordedDue = reading(last?.next_due_km) || (base === null ? null : base+interval);
    const estimated = recordedDue === null && km !== null;
    const due = estimated ? (Math.floor(km/interval)+1)*interval : recordedDue;
    const remaining = km !== null && due !== null ? due-km : null;
    const lastDate = last?.date || vehicle.last_service_date;
    const months = matched && Number.isInteger(schedule.months) ? schedule.months : 12;
    const anniversary = new Date(lastDate+'T12:00:00Z');
    anniversary.setUTCMonth(anniversary.getUTCMonth()+months);
    const date = last?.next_due_date || (Number.isFinite(+anniversary) ? anniversary.toISOString().slice(0,10) : null);
    const days = date ? Math.round((Date.parse(date)-Date.parse(today))/86400000) : null;
    const tasks = matched && Array.isArray(schedule.tasks) ? [...schedule.tasks] : ['Inspection des freins','Vérification des pneus','Filtre d’habitacle'];
    if(!matched && electric) tasks.push('Inspection des systèmes électriques');
    if(!matched && /essence|diesel|hybride/i.test(vehicle.fuel)) tasks.push('Vérification de l’huile moteur');
    if(vehicle.tires === 'separate' && [3,4,10,11].includes(Number(today.slice(5,7))) &&
      !history.some(r => r.date.slice(0,7) === today.slice(0,7) && /pneus/i.test(r.title))) tasks.push('Vérifier le changement de pneus saisonnier');
    const status = last?.completed && last.date === today ? 'Terminé' : last?.planned ? 'Planifié' : remaining < 0 || days < 0 ? 'En retard'
      : (days != null && days <= 30) || (remaining != null && remaining <= 2500) ? 'Bientôt nécessaire'
      : (remaining == null || estimated) && days == null ? 'À vérifier' : remaining > interval*0.75 ? 'À jour' : 'À prévoir';
    return { due, remaining, date, days, status, interval, history, estimated, source:matched && schedule.source,
      tasks:tasks.filter(t => typeof t === 'string' && !(electric && /huile|vidange|combustion/i.test(t))) };
  }

  function energySlides(data, fuel = ''){
    const fields = [['fuel_regular','Essence ordinaire'],['fuel_premium','Essence super'],['diesel','Diesel'],['ev_kwh','Recharge électrique']];
    const slides = fields.flatMap(([key,title]) => Number.isFinite(data[key]) ? [{
      title, price:data[key], unit:key === 'ev_kwh' ? 'kWh' : 'L', updated:data.updated_at, previous:data[key+'_prev']
    }] : []);
    const stations = Array.isArray(data.stations) ? data.stations : [];
    const score = s => /lectri/i.test(fuel) ? Number(s.unit === 'L') : /diesel/i.test(fuel) ? Number(!/diesel/i.test(s.title))
      : /rechargeable/i.test(fuel) ? Number(s.unit === 'L' && !/ordinaire/i.test(s.title)) : Number(s.unit !== 'L');
    return [...stations,...slides].filter(s => s && Number.isFinite(s.price) && s.price >= 0 && ['L','kWh','min','h'].includes(s.unit))
      .sort((a,b) => score(a)-score(b));
  }

  function bookingSummary(record, linked = false){
    return linked ? { state:record.appointment_state, date:record.appointment_details?.date || record.appointment_preference?.date,
      name:record.appointment_details?.garage || record.appointment_preference?.professional_name, time:record.appointment_details?.time }
      : { state:record.status, date:record.date, name:record.mechanic_name, slot:record.time_slot };
  }
  function isUpcomingBooking(item,today){
    return ['en_attente','assigne','confirme','requested','pending','confirmed'].includes(item.state)
      && typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && item.date >= today;
  }
  function upcomingBookings(legacy, linked, today){
    return [...legacy.map(record => bookingSummary(record)), ...linked.map(record => bookingSummary(record,true))]
      .filter(item => isUpcomingBooking(item,today))
      .sort((a,b) => a.date.localeCompare(b.date));
  }
  function chatStatus(record = {}){
    const replies = Array.isArray(record.messages) ? record.messages.filter(message => message?.from === 'admin').length : 0;
    if(!replies || !record.unread_by_client) return { replies, unread:0, estimated:false };
    if(!Number.isSafeInteger(record.client_read_reply_count) || record.client_read_reply_count < 0){
      return { replies, unread:1, estimated:true };
    }
    return { replies, unread:Math.max(0, replies - record.client_read_reply_count), estimated:false };
  }

  function profileSector(profile = {}){
    const address = String(profile.address || '');
    const postal = [profile.postal_code, address].map(value => String(value || '').match(
      /\b([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTVWXYZ])\s*(\d[ABCEGHJ-NPRSTVWXYZ]\d)\b/i
    )).find(Boolean);
    if(postal) return (postal[1]+' '+postal[2]).toUpperCase();
    if(typeof profile.city === 'string' && profile.city.trim()) return profile.city.trim();
    const cities = address.split(',').slice(1).map(part => part.trim()).filter(part =>
      /^[\p{L}][\p{L} .’'-]*$/u.test(part) &&
      !/^(?:qc|pq|canada|app\.?|apt\.?|appartement|suite|rue|avenue|av\.?|boulevard|boul\.?|chemin|route|rang)(?:\s|$)/i.test(part)
    );
    if(cities.length > 1 && /^qu[ée]bec$/i.test(cities.at(-1))) return cities.at(-2);
    return cities.at(-1) || '';
  }

  function requestDefaultAddress(profile){
    const clean = value => typeof value === 'string' ? value.trim() : '';
    return clean(profile?.last_service_address) || clean(profile?.address);
  }

  function membershipDetails(membership){
    if(membership?.active === true){
      return { label:'Adhésion active', detail:'Tes droits membre Greaz sont actifs.', tone:'active' };
    }
    const state = membership?.state;
    if(state === 'open' || state === 'pending'){
      return {
        label:state === 'open' ? 'Paiement ouvert' : 'Paiement en attente de vérification',
        detail:'Tes droits membre s’activent après la vérification du paiement.',
        action:'Voir le paiement', tone:'pending'
      };
    }
    if(state === 'cancelled' || state === 'expired' || state === 'abandoned'){
      const labels = { cancelled:'Adhésion annulée', expired:'Adhésion expirée', abandoned:'Paiement abandonné' };
      return { label:labels[state], detail:'Tes droits membre sont inactifs.', action:'Reprendre l’adhésion' };
    }
    if(state === 'inactive'){
      return { label:'Adhésion inactive', detail:'Aucun droit membre actif au dossier.', action:'Voir l’offre Greaz' };
    }
    if(state === 'unverified'){
      return { label:'Aucune adhésion active confirmée', detail:'Si tu as déjà payé, communique avec Greaz pour vérifier ton paiement.', action:'Voir l’offre Greaz' };
    }
    return { label:'Statut indisponible', detail:'Actualise le statut ou communique avec Greaz.' };
  }

  root.GreazDashboard = { services, render, expenses, valuation, maintenance, energySlides, icon, bookingSummary, isUpcomingBooking, upcomingBookings, chatStatus, profileSector, requestDefaultAddress, membershipDetails };
  if(typeof module === 'object' && module.exports) module.exports = root.GreazDashboard;
})(globalThis);
