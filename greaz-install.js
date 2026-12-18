(function(root){
  'use strict';
  function device(nav){
    const ua = nav.userAgent || '';
    if(/iphone|ipad|ipod/i.test(ua) || (/Macintosh|MacIntel/.test(ua+' '+nav.platform) && nav.maxTouchPoints > 1)) return 'iphone';
    if(/android/i.test(ua)) return 'android';
    if(/Mobile|Tablet|SmartTV|Windows Phone/i.test(ua)) return null;
    return /Windows NT|Macintosh|X11|Linux|CrOS/i.test(ua) ? 'desktop' : null;
  }
  function create(win,update,instructions){
    const recommended = device(win.navigator);
    const mode = win.matchMedia?.('(display-mode: standalone)');
    let installed = Boolean(mode?.matches || win.navigator.standalone);
    let prompt = null, busy = false;
    function complete(){
      installed = true;
      prompt = null;
      update(true);
    }
    mode?.addEventListener?.('change',e=>{ if(e.matches) complete(); });
    win.addEventListener('appinstalled',()=>{complete();win.trackGreazInstallation?.();});
    win.addEventListener('beforeinstallprompt',event=>{
      event.preventDefault();
      if(!installed) prompt = event;
    });
    async function install(target = recommended){
      if(installed || busy) return;
      if(!prompt || target === 'iphone' || (recommended && target !== recommended)) return instructions(target);
      const current = prompt;
      prompt = null;
      busy = true;
      try {
        const result = await current.prompt();
        const choice = await current.userChoice || result;
        if(!installed) update(false,choice?.outcome === 'accepted' ? 'Installation demandée.' : 'Installation reportée.');
      } catch {
        if(!installed) instructions(target);
      } finally { busy = false; }
    }
    return {recommended,install,get installed(){return installed;}};
  }
  if(typeof module !== 'undefined'){ module.exports = {device,create}; return; }
  const steps = {
    iphone:['Ouvre Greaz dans Safari sur ton iPhone ou ton iPad.', 'Appuie sur Partager dans la barre d’outils ou dans le menu.', 'Choisis « Sur l’écran d’accueil ».','Active « Ouvrir comme app web » si proposé, puis appuie sur Ajouter.'],
    android:['Ouvre Greaz dans Chrome sur ton appareil Android.', 'Appuie sur le menu à trois points.', 'Choisis « Ajouter à l’écran d’accueil » ou « Installer l’application », puis confirme.'],
    desktop:['Dans Chrome, ouvre le menu, puis « Caster, enregistrer et partager » et « Installer la page en tant qu’application », si disponible.', 'Dans Edge, ouvre le menu Applications et choisis d’installer ce site.', 'Dans Safari sur Mac compatible, ouvre le menu Fichier et choisis « Ajouter au Dock ».']
  };
  function guide(target){
    const titles = {iphone:'iPhone ou iPad',android:'Android',desktop:'Ordinateur'};
    const items = target ? [target] : Object.keys(steps);
    document.getElementById('install-body').innerHTML = items.map(key=>
      '<h3>'+titles[key]+'</h3><'+(key==='desktop'?'ul':'ol')+' class="install-guide">'+steps[key].map(line=>'<li>'+line+'</li>').join('')+'</'+(key==='desktop'?'ul':'ol')+'>').join('');
    GreazAccess.open('overlay-install',root.closeInstallOverlay);
  }
  root.closeInstallOverlay = ()=>GreazAccess.close('overlay-install');
  function render(installed,message){
    const status = document.getElementById('install-state');
    if(!status) return;
    status.textContent = installed ? 'Greaz est installé.' : message || '';
    document.querySelector('#dl-app .dl-grid').hidden = installed;
    if(installed){
      document.querySelectorAll('.gp-install,.gp-shortcuts [data-jump="dl-app"],.gp-footer [data-jump="dl-app"]').forEach(link=>{
        const label = link.querySelector('span') || link;
        label.textContent = 'Greaz est installé';
      });
      document.querySelector('#dl-app h2').textContent = 'Greaz sur ton appareil';
      document.querySelector('#dl-app h2 + p').hidden = true;
    }
    document.querySelectorAll('#space-install,#pwa-install-btn').forEach(el=>{
      if(installed){ el.textContent = 'Greaz est installé'; el.disabled = true; }
    });
    if(message && !status.offsetWidth) ccToast(message);
  }
  const service = root.GreazInstall = create(root,render,guide);
  root.installPwa = ()=>service.install();
  document.addEventListener('DOMContentLoaded',()=>{
    for(const card of document.querySelectorAll('[data-device]')){
      const recommended = card.dataset.device === service.recommended;
      card.classList.toggle('recommended',recommended);
      card.querySelector('.dl-badge').hidden = !recommended;
      card.onclick = ()=>service.install(card.dataset.device);
    }
    render(service.installed);
  });
})(globalThis);
