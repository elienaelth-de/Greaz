(function(root){
  'use strict';
  const config = Object.freeze({
    functionsUrl: 'https://cvgdrhxkevneswowtxrt.supabase.co/functions/v1/',
    anonKey: 'sb_publishable_q0SPPhiweAWf3WNULK-7qQ_n2O_9IgG'
  });
  if(typeof module === 'object' && module.exports) module.exports = config;
  else root.GreazSupabase = config;
})(globalThis);
