(function(){
  'use strict';
  const $ = id => document.getElementById(id);
  const menu = $('gp-menu'), resources = $('gp-resources');
  const paths = {
    phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M10 19h4',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    pin:'M12 22S4 14 4 10a8 8 0 1 1 16 0c0 4-8 12-8 12ZM9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
    pause:'M9 5v14m6-14v14',play:'M6 4v16l13-8z'
  };
  function icon(key){
    return paths[key] ? '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>' : GreazDashboard.icon(key);
  }
  document.querySelectorAll('[data-glyph]').forEach(el=>{el.innerHTML=icon(el.dataset.glyph);});
  $('gp-year').textContent = new Date().getFullYear();
  $('gp-price').textContent = GREAZ_PRICE;
  $('gp-toggle').onclick = ()=>menu.showModal();
  menu.onclick = event=>{
    if(event.target !== menu) return;
    const rect=menu.getBoundingClientRect();
    if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom) menu.close();
  };
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape' && resources.open){
      resources.open=false;
      resources.querySelector('summary').focus();
    }
  });
  document.addEventListener('click',event=>{
    const action = event.target.closest('a,button');
    if(!resources.contains(event.target) || action) resources.open=false;
    if(!action || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if(menu.contains(action)) menu.close();
    if(action.matches('.gp [data-greaz-route="mon-espace"]') && !clientUser && greazAuthReady && $('s-short-form')){
      renderAuth('login');
    }
    if(action.hasAttribute('data-signup')){
      openAccount();
      if(!clientUser && greazAuthReady) renderAuth('signup');
    }
    if(action.dataset.jump){
      event.preventDefault();
      if(greazRoute()!=='accueil') navigateGreaz('accueil',{jump:false});
      const section = $(action.dataset.jump);
      section.tabIndex = -1;
      section.focus({preventScroll:true});
      section.scrollIntoView({block:'start'});
    }
  },true);
  window.GreazPublic = {icon};
})();
