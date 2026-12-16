const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { saveReceipt, deleteReceiptExpense } = require('../greaz-delivery-ui.js');
const vehicles = require('../greaz-vehicles.js');

function database() {
  const records = new Map([['clients/owner', { vehicles: [{ vehicle_id:'civic' }] }]]);
  let nextFailure;
  function reference(path) {
    return {
      path,
      get: async () => ({ data:() => records.get(path) }),
      delete: async () => { records.delete(path); }
    };
  }
  return {
    records,
    failNext(when) { nextFailure = when; },
    collection: name => ({ doc: id => reference(name + '/' + id) }),
    async runTransaction(write) {
      const staged = new Map();
      await write({
        get: ref => ref.get(),
        set: (ref, data) => staged.set(ref.path, data),
        delete: ref => staged.set(ref.path, null)
      });
      const fail = nextFailure;
      nextFailure = null;
      if (fail === 'before' || [...staged].some(([path, data]) => data && records.has(path))) throw new Error('Write refused');
      for (const [path, data] of staged) {
        if (data) records.set(path, data);
        else records.delete(path);
      }
      if (fail === 'after') throw new Error('Lost acknowledgement');
    }
  };
}

const file = { facture_url:'https://example.test/invoice.pdf', facture_name:'invoice.pdf' };
const common = { vehicle_id:'civic', date:'2026-12-03', ...file };
const expense = { ...common, category:'entretien', total:90.25 };
const history = { ...common, title:'Vidange', cost:expense.total };
const submission = { uid:'owner', id:'receipt', expense, history, vehicles };

test('one receipt shares a file and identifier across the expense and maintenance history', async () => {
  const db = database();
  db.failNext('before');
  await assert.rejects(saveReceipt(db,submission), /Write refused/);
  assert.equal(db.records.has('expenses/receipt'), false);
  assert.equal(db.records.has('service_history/receipt'), false);

  db.failNext('after');
  await saveReceipt(db,submission);
  await saveReceipt(db,submission);
  assert.deepEqual(db.records.get('expenses/receipt'), {
    ...expense, client_uid:'owner', receipt_id:'receipt', submission_id:'receipt', history_id:'receipt'
  });
  assert.deepEqual(db.records.get('service_history/receipt'), {
    ...history, client_uid:'owner', receipt_id:'receipt', submission_id:'receipt', expense_id:'receipt'
  });
  await assert.rejects(saveReceipt(db,{ ...submission, expense:{ ...expense, total:1 } }), /Write refused/);
  assert.equal(db.records.get('expenses/receipt').total,90.25);
  await deleteReceiptExpense(db,'owner','receipt',true);
  assert.equal(db.records.has('expenses/receipt'), false);
  assert.equal(db.records.has('service_history/receipt'), false);
});

test('fuel stays an expense and a service without an amount can remain in history alone', async () => {
  const db = database();
  await assert.rejects(saveReceipt(db,{
    ...submission, expense:{ ...expense, category:'carburant' }
  }), /destination/);
  await saveReceipt(db,{
    ...submission, id:'fuel', expense:{ ...expense, category:'carburant' }, history:null
  });
  assert.equal(db.records.has('service_history/fuel'),false);
  await saveReceipt(db,{ ...submission, id:'history', expense:null, history:{ ...history, cost:0 } });
  assert.equal(db.records.has('expenses/history'),false);
  assert.equal(db.records.get('service_history/history').cost,0);
  await assert.rejects(saveReceipt(db,{
    ...submission, id:'removed', expense:{ ...expense, vehicle_id:'removed' }, history:null
  }), /retiré/);
});

test('OCR keeps a fuel receipt in fuel even when the merchant name mentions a garage', () => {
  const html = readFileSync(require.resolve('../index.html'), 'utf8');
  const parse = runInNewContext(html.slice(html.indexOf('function parseReceiptText('),
    html.indexOf('/* ── Rapport de dépenses imprimable')) + 'parseReceiptText');
  assert.equal(parse('Garage ABC\nCarburant 40 L\nTotal 65.25').category,'carburant');
  assert.equal(parse('Garage ABC\nVidange et filtre\nTotal 100.00').category,'entretien');
  assert.equal(parse('Reçu #12345\nTotal 25.00').category,'autres');
});
