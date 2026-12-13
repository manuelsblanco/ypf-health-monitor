import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crawl, normalizeUrl } from '../src/crawl.js';
const options = { enabled: true, strategy: 'bfs', allowedHosts: ['example.test'], maxPages: 20, maxDepth: 5,
  maxDurationMs: 30000, maxDiscoveredUrls: 100, queryParameters: ['page'], excludePatterns: ['/logout'], checkExternalLinks: false };
const config = crawlOptions => ({ crawl: { ...options, ...crawlOptions }, targets: [{ id: 'root', url: 'https://example.test/', viewports: ['desktop'] }] });
const graph = { '/': ['/a', '/b', '/a#dup'], '/a': ['/a/child', '/'], '/b': ['/b/child'], '/a/child': [], '/b/child': [] };
const fakeInspect = async (browser, target, viewport) => ({ status: 'healthy', url: target.url, viewport, data: { links: (graph[new URL(target.url).pathname] || []).map(x => new URL(x, target.url).href) } });
const run = cfg => crawl({ browser: {}, config: config(cfg), inspect: fakeInspect, outputDir: '/tmp' });
test('BFS visita primero las páginas vecinas y evita ciclos', async () => {
  const r = await run({}); assert.deepEqual(r.crawl.checkedUrls.map(x => new URL(x).pathname), ['/', '/a', '/b', '/a/child', '/b/child']); assert.equal(r.crawl.complete, true);
});
test('DFS sigue una rama antes de pasar a otra', async () => {
  const r = await run({ strategy: 'dfs' }); assert.deepEqual(r.crawl.checkedUrls.map(x => new URL(x).pathname), ['/', '/b', '/b/child', '/a', '/a/child']);
});
test('límite de páginas deja cobertura parcial explícita', async () => {
  const r = await run({ maxPages: 2 }); assert.equal(r.crawl.checkedPages, 2); assert.equal(r.crawl.complete, false); assert.equal(r.crawl.stopReason, 'page-limit'); assert.ok(r.crawl.unchecked.length);
});
test('límite de profundidad no afirma un recorrido completo', async () => { const r = await run({ maxDepth: 1 }); assert.equal(r.crawl.checkedPages, 3); assert.equal(r.crawl.stopReason, 'depth-limit'); });
test('normaliza fragmentos, tracking y query params; excluye descargas y logout', () => {
  const norm = url => normalizeUrl(url, 'https://example.test/', options);
  assert.equal(norm('/a?utm_source=x&page=2#anchor').url, 'https://example.test/a?page=2');
  assert.equal(norm('javascript:alert(1)').reason, 'protocol');
  assert.equal(norm('/file.pdf').reason, 'download'); assert.equal(norm('/logout').reason, 'excluded');
  assert.equal(norm('https://other.test/').reason, 'external');
});
test('límite de descubrimiento evita crecimiento infinito', async () => { const r = await run({ maxDiscoveredUrls: 2 }); assert.equal(r.crawl.stopReason, 'discovery-limit'); assert.equal(r.crawl.complete, false); });
test('incluye subdominios de YPF sin aceptar dominios parecidos', () => {
  const opts = { ...options, allowedHosts: ['ypf.com'], includeSubdomains: true };
  assert.equal(normalizeUrl('https://inversores.ypf.com/', 'https://www.ypf.com/', opts).reason, undefined);
  assert.equal(normalizeUrl('https://ypf.com.evil.test/', 'https://www.ypf.com/', opts).reason, 'external');
});

test('excluye LinkedIn de las comprobaciones externas configuradas', () => {
  const configured = JSON.parse(readFileSync(new URL('../config.json', import.meta.url))).crawl;
  const base = 'https://www.ypf.com/';
  assert.equal(normalizeUrl('https://www.linkedin.com/company/ypf-s-a-/', base, configured).reason, 'excluded');
  assert.equal(normalizeUrl('https://linkedin.com/company/ypf-s-a-/', base, configured).reason, 'excluded');
  assert.equal(normalizeUrl('https://www.linkedin.com.evil.test/', base, configured).reason, 'external');
  assert.equal(normalizeUrl('https://example.com/', base, configured).reason, 'external');
});

test('excluye los vídeos y el perfil de YouTube indicados', () => {
  const configured = JSON.parse(readFileSync(new URL('../config.json', import.meta.url))).crawl;
  const base = 'https://www.ypf.com/';
  assert.equal(normalizeUrl('https://www.youtube.com/embed/3jqrajofQkw', base, configured).reason, 'excluded');
  assert.equal(normalizeUrl('https://www.youtube.com/ypfoficial', base, configured).reason, 'excluded');
  assert.equal(normalizeUrl('https://www.youtube.com/watch?v=3jqrajofQkw', base, configured).reason, 'external');
});

test('conserva el id de Google Play sin conservar parámetros de seguimiento', () => {
  const configured = JSON.parse(readFileSync(new URL('../config.json', import.meta.url))).crawl;
  const result = normalizeUrl('https://play.google.com/store/apps/details?utm_source=ypf&id=com.ypf.app', 'https://www.ypf.com/', configured);
  assert.equal(result.reason, 'external');
  assert.equal(result.url, 'https://play.google.com/store/apps/details?id=com.ypf.app');
  assert.equal(normalizeUrl('https://www.ypf.com/?id=123', 'https://www.ypf.com/', configured).url, 'https://www.ypf.com/');
});

test('las páginas descubiertas no heredan requisitos específicos de la portada', async () => {
  const cfg = config({ maxPages: 2, discoveredPage: { requiredSelectors: ['body'], minimumLoadedStylesheets: 1 } });
  cfg.targets[0].requiredPresentSelectors = ['header'];
  cfg.targets[0].requiredSelectors = ['main'];
  cfg.targets[0].titlePattern = 'Portada exclusiva';
  const inspected = [];
  await crawl({ browser: {}, config: cfg, outputDir: '/tmp', inspect: async (...args) => { inspected.push(args[1]); return fakeInspect(...args); } });
  assert.deepEqual(inspected[0].requiredPresentSelectors, ['header']);
  assert.deepEqual(inspected[1].requiredPresentSelectors, []);
  assert.deepEqual(inspected[1].requiredSelectors, ['body']);
  assert.equal(inspected[1].titlePattern, undefined);
});
