const fs = require('node:fs');
const { allowedEvent, DIMENSIONS } = require('../greaz-metrics.js');

function summarize(snapshot) {
  if (snapshot.schema_version !== 1 || !['local', 'production'].includes(snapshot.environment)
    || !Number.isInteger(snapshot.dropped_events) || snapshot.dropped_events < 0 || !Array.isArray(snapshot.events)) {
    throw new Error('Invalid metrics snapshot');
  }
  if (Object.keys(snapshot).some(key => !['schema_version', 'environment', 'dropped_events', 'events'].includes(key))) throw new Error('Unexpected snapshot field');
  const flows = new Map();
  for (const row of snapshot.events) {
    if (Object.keys(row).sort().join(',') !== 'contact,device,elapsed_ms,entry,event,flow,group,status'
      || !Number.isInteger(row.flow) || row.flow < 1 || !allowedEvent(row.entry,row.event)
      || !['mobile', 'tablet', 'desktop'].includes(row.device) || !Number.isFinite(row.elapsed_ms) || row.elapsed_ms < 0 || row.elapsed_ms > 3600000
      || Object.keys(DIMENSIONS).some(key => !DIMENSIONS[key].includes(row[key]))) throw new Error('Invalid or unsafe metrics event');
    const key = `${row.entry}:${row.flow}`;
    if (!flows.has(key)) flows.set(key, { entry: row.entry, device: row.device, contact: 'unknown', rows: [] });
    const flow = flows.get(key);
    if (flow.device !== row.device) throw new Error('Device changed within a flow');
    if (row.contact !== 'unknown') flow.contact = row.contact;
    flow.rows.push(row);
  }
  const segments = new Map();
  for (const flow of flows.values()) {
    const key = `${flow.entry}/${flow.contact}/${flow.device}`;
    if (!segments.has(key)) segments.set(key, {
      entry: flow.entry, contact: flow.contact, device: flow.device,
      started: 0, submitted_flows: 0, submit_attempts: 0, saved_flows: 0,
      save_failure_events: 0, queued_events: 0, auth_created_flows: 0,
      signup_completed_flows: 0, signup_failure_events: 0, claim_confirmed_flows: 0, claim_failure_events: 0,
      saved_by_status: {}, validation_errors: {}
    });
    const segment = segments.get(key);
    segment.started += Number(flow.rows.some(row => row.event === 'flow_started'));
    segment.submitted_flows += Number(flow.rows.some(row => row.event === 'submit_attempted'));
    segment.submit_attempts += flow.rows.filter(row => row.event === 'submit_attempted').length;
    segment.saved_flows += Number(flow.rows.some(row => row.event === 'record_saved'));
    segment.auth_created_flows += Number(flow.rows.some(row => row.event === 'auth_created'));
    segment.signup_completed_flows += Number(flow.rows.some(row => row.event === 'signup_completed'));
    segment.signup_failure_events += flow.rows.filter(row => row.event === 'signup_failed').length;
    segment.claim_confirmed_flows += Number(flow.rows.some(row => row.event === 'claim_confirmed'));
    segment.claim_failure_events += flow.rows.filter(row => row.event === 'claim_failed').length;
    const saved = flow.rows.find(row => row.event === 'record_saved');
    if (saved) segment.saved_by_status[saved.status] = (segment.saved_by_status[saved.status] || 0) + 1;
    segment.save_failure_events += flow.rows.filter(row => row.event === 'record_failed').length;
    segment.queued_events += flow.rows.filter(row => row.event === 'record_queued').length;
    for (const row of flow.rows.filter(row => row.event === 'validation_failed')) {
      segment.validation_errors[row.group] = (segment.validation_errors[row.group] || 0) + 1;
    }
  }
  return {
    environment: snapshot.environment,
    production_events_present: snapshot.environment === 'production' && snapshot.events.length > 0,
    incomplete: snapshot.dropped_events > 0,
    dropped_events: snapshot.dropped_events,
    segments: [...segments.values()].map(segment => ({
      ...segment,
      saved_per_started: !['signup','claim'].includes(segment.entry) && segment.started ? segment.saved_flows / segment.started : null,
      signup_completed_per_started: segment.entry === 'signup' && segment.started ? segment.signup_completed_flows / segment.started : null,
      claim_confirmed_per_submitted: segment.entry === 'claim' && segment.submitted_flows ? segment.claim_confirmed_flows / segment.submitted_flows : null
    })),
    unavailable_backend_measures: ['request_linked_backend_cohort', 'appointment_confirmed', 'customer_reachable', 'follow_up_minutes', 'team_first_response_time']
  };
}
if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error('Usage: node scripts/metrics-report.cjs <snapshot.json>');
    console.log(JSON.stringify(summarize(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { summarize };
