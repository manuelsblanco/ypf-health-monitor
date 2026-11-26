import { postTeamsCard, workflowFailureCard } from './teams.js';

const jobs = JSON.parse(process.env.JOB_RESULTS || '{}');
const names = { monitor: 'monitor', deploy: 'publicación', notifications: 'notificaciones' };
const failedJobs = Object.entries(jobs).filter(([, job]) => job.result === 'failure').map(([name]) => names[name] || name);
if (!failedJobs.length) process.exit(0);
if (!process.env.TEAMS_WEBHOOK_URL) {
  console.warn('::warning::TEAMS_WEBHOOK_URL no está configurado; no se pudo avisar del fallo técnico.');
  process.exit(0);
}
const delivered = await postTeamsCard(workflowFailureCard(failedJobs, process.env.RUN_URL), process.env.TEAMS_WEBHOOK_URL);
if (!delivered) process.exitCode = 1;
