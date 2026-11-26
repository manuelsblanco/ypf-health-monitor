import test from 'node:test';
import assert from 'node:assert/strict';
import { teamsAlertText, alertsForTeams, notifyTeams, postTeamsCard, teamsCard, workflowFailureCard } from '../src/teams.js';

const alerts = [
  { category: 'availability', page: 'https://www.ypf.com/', resource: 'https://www.ypf.com/', evidence: [{ status: 503, error: 'HTTP 503' }] },
  { category: 'image', page: 'https://www.ypf.com/', resource: 'https://www.ypf.com/foto.jpg', evidence: [{ error: 'HTTP 404' }] }
];

test('solo selecciona incidencias creadas o reabiertas', () => {
  const keyed = alerts.map((alert, index) => ({ ...alert, key: String(index) }));
  const events = [{ action: 'created', key: '0' }, { action: 'unchanged', key: '1' }, { action: 'reopened', key: '1' }];
  assert.deepEqual(alertsForTeams(events, keyed), keyed);
  assert.deepEqual(alertsForTeams([{ action: 'unchanged', key: '1' }], keyed), []);
});

test('envía una tarjeta por incidencia seleccionada con página y error', async () => {
  const calls = [];
  const result = await notifyTeams(alerts, 'https://webhook.example', async (url, options) => {
    calls.push({ url, options });
    return { ok: true };
  }, async () => {});
  assert.deepEqual(result, { sent: 2, failed: 0 });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.method, 'POST');
  const card = JSON.parse(calls[0].options.body);
  assert.match(card.attachments[0].content.body[1].text, /En el sitio web .*Página inaccesible.*HTTP 503/);
  assert.match(teamsAlertText(alerts[1]), /foto.jpg.*HTTP 404/);
});

test('reintenta 429 y errores de red antes de marcar fallo', async () => {
  let attempts = 0;
  const sleeps = [];
  const sent = await postTeamsCard(teamsCard(alerts[0]), 'https://webhook.example', async () => {
    attempts++;
    if (attempts === 1) return { ok: false, status: 429 };
    if (attempts === 2) throw new Error('red');
    return { ok: true };
  }, async ms => sleeps.push(ms));
  assert.equal(sent, true);
  assert.equal(attempts, 3);
  assert.deepEqual(sleeps, [1000, 2000]);
});

test('no reintenta un error permanente de Teams', async () => {
  let attempts = 0;
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(await postTeamsCard(teamsCard(alerts[0]), 'https://webhook.example', async () => {
      attempts++;
      return { ok: false, status: 400 };
    }, async () => {}), false);
  } finally {
    console.error = originalError;
  }
  assert.equal(attempts, 1);
});

test('la tarjeta de fallo técnico muestra los jobs afectados y la ejecución', () => {
  const card = workflowFailureCard(['monitor', 'publicación'], 'https://github.com/example/repo/actions/runs/1');
  assert.match(card.attachments[0].content.body[1].text, /monitor, publicación/);
  assert.match(card.attachments[0].content.body[1].text, /actions\/runs\/1/);
});
