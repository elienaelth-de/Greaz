const test = require('node:test');
const assert = require('node:assert/strict');
const { bindComposer,bindAttachment } = require('../greaz-delivery-ui.js');
const GreazDrafts = require('../greaz-drafts.js');
const { addRecord } = require('../greaz-vehicles.js');

function element() {
  const listeners = {};
  return { value:'', textContent:'', files:[], addEventListener(type,listener) { listeners[type] = listener; },
    emit(type) { return listeners[type](); } };
}

test('a chat failure restores the draft and retries with the same message identifier after reopening', async t => {
  const items = new Map();
  const storage = { getItem:key => items.get(key), setItem:(key,value) => items.set(key,value), removeItem:key => items.delete(key) };
  global.GreazDrafts = { openDraft:(kind,scope) => GreazDrafts.openDraft(kind,scope,{ storage }) };
  t.after(() => { delete global.GreazDrafts; });
  const attempts = [];
  function mount(scope) {
    const input = element(), button = Object.assign(element(),{ textContent:'Envoyer' }), feedback = element();
    const submit = bindComposer({ input,button,feedback,scope,send:async value => {
      attempts.push(value);
      if (attempts.length === 1) throw new Error('réponse perdue');
    } });
    return { input,button,feedback,submit };
  }
  const first = mount('client:a');
  first.input.value = '  Mon message de test  ';
  first.input.emit('input');
  await first.submit();
  assert.equal(first.button.textContent,'Réessayer');
  assert.match(first.feedback.textContent,/conservé/);
  const reopened = mount('client:a');
  assert.equal(reopened.input.value,'Mon message de test');
  assert.equal(mount('client:b').input.value,'');
  await reopened.submit();
  assert.deepEqual(attempts[0],attempts[1]);
  assert.equal(reopened.input.value,'');
  assert.equal(mount('client:a').input.value,'');
});

test('a failed attachment blocks saving until retry succeeds or omission is explicit', async () => {
  const fields = Object.fromEntries(['status','actions','retry','omit'].map(part => ['#file-' + part,element()]));
  const input = element(), button = element(), file = { name:'recu.pdf' };
  const keys = [];
  const upload = async (given,key) => {
    assert.equal(given,file);
    keys.push(key);
    if (keys.length !== 3) throw new Error('upload unavailable');
    return { url:'https://test.example/recu.pdf', name:file.name };
  };
  const attachment = bindAttachment({ container:{ querySelector:selector => fields[selector] }, prefix:'file',input,button,file,upload });
  assert.equal(button.disabled,true);
  await Promise.resolve();
  assert.equal(attachment.canSave(),false);
  assert.equal(attachment.value,null);
  assert.equal(fields['#file-actions'].hidden,false);
  await fields['#file-retry'].onclick();
  assert.equal(attachment.canSave(),false);
  fields['#file-omit'].onclick();
  assert.equal(attachment.canSave(),true);
  assert.match(fields['#file-status'].textContent,/sans pièce jointe/);
  assert.equal(attachment.value,null);
  input.files = [file];
  input.emit('change');
  await Promise.resolve();
  assert.deepEqual(attachment.value, { url:'https://test.example/recu.pdf',name:file.name });
  assert.equal(attachment.canSave(),true);
  assert.equal(keys[0],keys[1]);
  assert.notEqual(keys[1],keys[2]);
});

test('an invoice saved before its acknowledgement is recovered by its original identifier', async () => {
  const records = new Map();
  let confirmed = false;
  let writes = 0;
  const database = { collection:() => ({
    doc:id => ({
      get:async () => { if (!confirmed) throw new Error('connection lost'); return { data:() => records.get(id) }; },
      set:async value => { ++writes; records.set(id,value); throw new Error('acknowledgement lost'); }
    })
  }) };
  const record = { client_uid:'client-a',title:'Oil change' };
  const options = { id:'invoice-test' };
  await assert.rejects(addRecord(database,'service_history',record,options),/acknowledgement lost/);
  confirmed = true;
  await addRecord(database,'service_history',record,options);
  assert.equal(records.size,1);
  assert.equal(writes,1);
});
