const descriptions = {
  image: 'Imagen que no carga',
  link: 'Enlace o página con error',
  availability: 'Página inaccesible desde el monitor',
  functional: 'Funcionalidad que no responde'
};

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function teamsAlertText(alert) {
  const evidence = alert.evidence?.[0] || {};
  const detail = evidence.error || (evidence.status ? `HTTP ${evidence.status}` : 'fallo confirmado');
  const resource = alert.resource && alert.resource !== alert.page ? ` (${alert.resource})` : '';
  return `En el sitio web ${alert.page} se encontró el error: ${descriptions[alert.category] || alert.category}${resource}: ${detail}`;
}

export function teamsCard(alert) {
  return {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.2',
        body: [
          { type: 'TextBlock', weight: 'Bolder', wrap: true, text: 'Error en YPF Health Monitor' },
          { type: 'TextBlock', wrap: true, text: teamsAlertText(alert) }
        ]
      }
    }]
  };
}

export function alertsForTeams(events, alerts) {
  const current = new Map(alerts.map(alert => [alert.key, alert]));
  return events.filter(event => ['created', 'reopened'].includes(event.action))
    .map(event => current.get(event.key)).filter(Boolean);
}

export function workflowFailureCard(failedJobs, runUrl) {
  return {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.2',
        body: [
          { type: 'TextBlock', weight: 'Bolder', wrap: true, text: 'Fallo técnico en YPF Health Monitor' },
          { type: 'TextBlock', wrap: true, text: `Fallaron los jobs: ${failedJobs.join(', ')}. Revisar la ejecución: ${runUrl}` }
        ]
      }
    }]
  };
}

export async function postTeamsCard(card, webhookUrl, send = fetch, sleep = wait) {
  if (!webhookUrl) return false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await send(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(card),
        signal: AbortSignal.timeout(10000)
      });
      if (response.ok) return true;
      if (response.status !== 429 && response.status < 500) {
        console.error(`Teams rechazó la tarjeta: HTTP ${response.status}`);
        return false;
      }
      if (attempt === 2) console.error(`Teams no aceptó la tarjeta tras 3 intentos: HTTP ${response.status}`);
    } catch (error) {
      if (attempt === 2) console.error(`No se pudo contactar con Teams tras 3 intentos: ${error.message}`);
    }
    if (attempt < 2) await sleep(1000 * 2 ** attempt);
  }
  return false;
}

export async function notifyTeams(alerts, webhookUrl, send = fetch, sleep = wait) {
  if (!alerts.length) return { sent: 0, failed: 0 };
  if (!webhookUrl) {
    console.warn('::warning::TEAMS_WEBHOOK_URL no está configurado; no se enviaron alertas a Teams.');
    return { sent: 0, failed: alerts.length };
  }
  let sent = 0;
  let failed = 0;
  for (const [index, alert] of alerts.entries()) {
    if (index) await sleep(300);
    if (await postTeamsCard(teamsCard(alert), webhookUrl, send, sleep)) sent++;
    else failed++;
  }
  return { sent, failed };
}
