'use strict';
const { createHmac } = require('node:crypto');
const { rewardPath, rewardAmounts } = require('../server/reward-ledger.cjs');
const { loadLocalSecret } = require('../server/local-request-api.cjs');
const { createLocalStore } = require('../server/local-store.cjs');

function fixture(electric){
  const [prenom,nom,city,make,model,fuel,km,plate] = electric
    ? ['Elie','Nael','Laval','Ford','Mustang Mach-E','Électrique','126413','DEMO02']
    : ['Didi','Baka','Lévis','Toyota','RAV4','Essence','84250','DEMO01'];
  const type = electric ? 'electric' : 'gasoline';
  const vehicle_id = 'demo-'+type;
  const year = '2021';
  const tasks = electric ? ['Inspection des freins','Rotation des pneus','Inspection du filtre d’habitacle','Inspection des systèmes électriques']
    : ['Vidange d’huile et filtre','Inspection des freins','Inspection des pneus','Inspection du filtre à air'];
  const values = electric ? [[1,28995],[3,27850],[6,26900],[9,24100],[11,24080],[12,24585]]
    : [[1,29500],[3,28900],[6,28100],[9,27400],[12,26800]];
  const vehicle = { vehicle_id, year,make,model,fuel,km,plate,color:'Gris',tires:'separate',km_recorded_on:'2026-12-12',
    schedule:{ vehicle:[make,model,year,fuel].join('|'),tasks,interval:10000,source:'Calendrier indicatif de démonstration' },
    valuations:values.map(([month,price]) => ({ date:'2026-'+String(month).padStart(2,'0')+'-01',cents:price*100,source:'Données de démonstration' })) };
  const receipts = electric ? [['2025-08-02','Inspection','inspection',145,112000],['2026-08-28','Pose et équilibrage des pneus','pneus',80,120000],['2026-11-06','Pose et équilibrage des pneus','pneus',100,125000]]
    : [['2025-12-05','Inspection','inspection',340,70500],['2026-01-15','Vidange et filtre','entretien',95,72000],['2026-04-18','Pose des pneus','pneus',120,75000],['2026-07-10','Entretien des freins','entretien',450,80000],['2026-11-05','Pose des pneus d’hiver','pneus',120,83300]];
  const stations = (electric ? [[0.42,50,0.6,true],[0.35,100,2.4,false],[0.49,150,4.1,null]]
    : [[1.56,null,0.8,null],[1.79,null,1.7,null],[1.68,null,3.2,null]]).map(([price,kw,distance,available],i) => ({
      title:electric ? 'Recharge électrique' : ['Essence ordinaire','Essence super','Diesel'][i],
      station:(electric ? 'Borne' : 'Station')+' démo '+['A','B','C'][i],price,kw,distance,available,city,
      unit:electric ? 'kWh' : 'L',updated:['2026-12-17T14:00:00Z','2026-12-17T12:30:00Z','2026-11-02T09:00:00Z'][i]
    }));
  return { type,receipts,profile:{ prenom,nom,email:'demo.'+type+'@greaz.example',city,address:city+', Québec',membre:true,
    dashboard_demo:true,vehicle_plan:{ name:'Standard',limit:1,expires_ms:Date.parse('2099-01-01') },
    vehicles:[vehicle],demo_energy:{ stations, updated_at:'2026-12-17T14:00:00Z', ...(electric ? {fuel_regular:1.56} : {ev_kwh:0.42}) },points:rewardAmounts.request*2 } };
}

async function seedDashboard(password = process.env.GREAZ_DEMO_PASSWORD){
  if(!password || password.length < 12) throw new Error('Set GREAZ_DEMO_PASSWORD (12+ characters).');
  const { db, auth } = createLocalStore();
  try {
    for(const electric of [false,true]){
      const { type,profile,receipts } = fixture(electric);
      const uid = 'greaz-demo-'+type;
      const user = await auth.getUser(uid).catch(e => { if(e.code !== 'auth/user-not-found') throw e; });
      if(user && user.email !== profile.email) throw new Error('Unexpected local demo identity');
      if(user) await auth.updateUser(uid,{ password });
      else await auth.createUser({ uid,email:profile.email,password,emailVerified:true });
      const batch = db.batch();
      const set = (path,data) => batch.set(db.doc(path),data);
      const key = createHmac('sha256',loadLocalSecret()).update('uid:'+uid).digest('hex');
      set('clients/'+uid,profile);
      set('request_entitlements/'+key,{ verified:true,active:true,active_until:'2099-01-01T00:00:00.000Z' });
      const vehicle = profile.vehicles[0];
      const common = { client_uid:uid,vehicle_id:vehicle.vehicle_id,vehicle_label:[vehicle.year,vehicle.make,vehicle.model].join(' ') };
      for(const [date,title,category,total,km] of receipts){
        const id = uid+'-'+date;
        const merchant = 'Garage démo '+profile.city;
        const details = { ...common,date,created_at:new Date(date+'T17:00:00Z'),source:'client' };
        set('expenses/'+id,{ ...details,merchant,total,category,description:title,invoice_number:id,payment_status:'Payée' });
        set('service_history/'+id,{ ...details,title,cost:total,mechanic_name:merchant,km,next_due_date:'',
          ...(km%10000 === 0 ? { scheduled_service:true,next_due_km:km+10000 } : {}) });
      }
      set('reward_opening_balances/'+uid,{ opening_points:0,created_at:'2025-01-01T12:00:00Z' });
      for(const [status,date] of [['confirme','2026-12-28'],['en_attente','2027-01-10'],['termine','2026-11-06'],['annule','2026-09-06']]){
        const id = uid+'-'+status;
        set('appointments/'+id,{ ...common,date,status,mechanic_name:'Garage démo '+profile.city,time_slot:'matin',description:'Inspection',created_at:new Date(date) });
        if(status === 'en_attente') continue;
        for(const kind of status === 'annule' ? ['request','reversal'] : ['request']){
          const event = { kind,source:'appointment:'+id };
          set(rewardPath(uid,event),{ ...event,uid,points:rewardAmounts.request*(kind === 'request' ? 1 : -1),
            created_at:(status === 'confirme' ? '2026-12-12' : date)+(kind === 'request' ? 'T12:00:00Z' : 'T14:00:00Z') });
        }
      }
      set('chats/'+uid,{ unread_by_client:true,client_read_reply_count:1,messages:[
        { from:'admin',text:'Bienvenue chez Greaz !',at:Date.parse('2026-12-10') },
        { from:'client',text:'Mon rendez-vous est-il confirmé ?',at:Date.parse('2026-12-11') },
        { from:'admin',text:'Oui, on t’attend le 28 décembre.',at:Date.parse('2026-12-12') }
      ] });
      await batch.commit();
      console.log('Démo locale prête',profile.email);
    }
  } finally { await db.terminate(); }
}
module.exports = { fixture, seedDashboard };
if(require.main === module) seedDashboard().catch(error => { console.error(error.message); process.exitCode = 1; });
