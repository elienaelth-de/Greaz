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
    chat:'M4 4h16v12H9l-5 4zM8 9h8m-8 3h5',
    plus:'M12 5v14M5 12h14',
    chevron:'m9 6 6 6-6 6',
    invoice:'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6m-6 4h6',
    arrow:'M5 12h14m-6-6 6 6-6 6'
  };

  function icon(name){
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
  }
  function render(profile, level){
    const stats = [
      ['document','Demandes','mes-demandes','—','dashboard-requests'],
      ['calendar','Rendez-vous à venir','mes-rendez-vous','—','dashboard-bookings'],
      ['car','Véhicules','mes-vehicules',profile.vehicles?.length || 0],
      ['invoice','Factures au dossier','historique','—','dashboard-invoices'],
      ['star','Points · '+level,'recompenses',Number(profile.points || 0).toLocaleString('fr-CA'),'dashboard-points'],
      ['shield','Assurance déclarée','mon-profil',profile.insurer ? 'Renseignée' : 'À renseigner']
    ];
    const actions = [
      ['document','Demander une soumission','soumission','quote','Décris ton besoin pour obtenir des options.'],
      ['calendar','Demander un rendez-vous','carte','booking','Choisis un garage sur la carte.'],
      ['plus','Ajouter un véhicule','ajouter-vehicule','green'],
      ['chat','Demander une consultation','consultation','purple'],
      ['map','Carte des garages','carte','green'],
      ['compass','Découvrir','decouvrir','gold','Prix du carburant, recharge et location.'],
      ['trend','Évaluation du véhicule','evaluation-vehicule','gold'],
      ['shield','Demander de l’aide pour l’assurance','assurance','purple'],
      ['tool','Prochain entretien','entretien','green'],
      ['invoice','Vérifier un prix','prix','gold']
    ];
    const cards = stats.map(([symbol,label,route,value,id]) =>
      '<a id="dashboard-stat-'+route+'" class="dashboard-stat" data-greaz-route="'+route+'" href="#'+route+'">'
      +'<span class="dashboard-stat-icon">'+icon(symbol)+'</span>'
      +'<span class="dashboard-stat-label">'+label+'</span><strong'+(id ? ' id="'+id+'"' : '')+'>'+value+'</strong>'
      +'<span class="dashboard-stat-arrow">'+icon('chevron')+'</span></a>').join('');
    const items = actions.map(([symbol,label,route,tone,description]) =>
      '<a id="dashboard-action-'+symbol+'-'+route+'" class="dashboard-action '+tone+'" data-greaz-route="'+route+'" href="#'+route+'">'
        +'<span class="dashboard-action-icon">'+icon(symbol)+'</span>'
        +'<span class="dashboard-action-copy"><strong>'+label+'</strong>'
        +(description ? '<span>'+description+'</span>' : '')+'</span>'
        +'<span class="dashboard-action-arrow">'+icon('arrow')+'</span></a>');
    return '<div class="dashboard-overview">'
      +'<a id="dashboard-chat" class="chat-cta" data-greaz-route="messages" data-chat-label="Discute avec Greaz" href="#messages">'
      +'<span class="chat-cta-ic" aria-hidden="true">💬</span>'
      +'<span class="chat-cta-copy"><strong>Discute avec Greaz</strong>'
      +'<span class="chat-cta-live">Clavardage en temps réel</span>'
      +'<span class="chat-cta-description">Une question sur ton char ? Écris-nous ici.</span></span>'
      +'<span class="chat-count" data-chat-count hidden aria-hidden="true"></span>'
      +'<span class="chat-cta-arrow">'+icon('arrow')+'</span></a>'
      +'<section aria-labelledby="dashboard-overview-title">'
      +'<h2 id="dashboard-overview-title">Vue d’ensemble</h2><div class="dashboard-stats">'+cards+'</div>'
      +'</section><section aria-labelledby="dashboard-actions-title"><h2 id="dashboard-actions-title">Actions rapides</h2>'
      +'<div class="dashboard-featured">'+items.slice(0,2).join('')+'</div>'
      +'<div class="dashboard-actions">'+items.slice(2).join('')+'</div></section></div>';
  }

  function bookingSummary(record, linked = false){
    return linked ? { state:record.appointment_state, date:record.appointment_details?.date || record.appointment_preference?.date,
      name:record.appointment_details?.garage || record.appointment_preference?.professional_name }
      : { state:record.status, date:record.date, name:record.mechanic_name };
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

  root.GreazDashboard = { services, render, icon, bookingSummary, isUpcomingBooking, upcomingBookings, chatStatus, profileSector, requestDefaultAddress, membershipDetails };
  if(typeof module === 'object' && module.exports) module.exports = root.GreazDashboard;
})(globalThis);
