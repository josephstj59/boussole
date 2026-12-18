import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFile(path.join(root, rel), 'utf8');

/* Garde-fous de la politique d’économie IA :
   - seuls les outils IA dédiés (fichiers ia-*.js et les trois outils
     historiques de langues.js) peuvent importer le client IA ou appeler /api/ai ;
   - les outils historiques démarrent en mode local, sans appel IA ;
   - le statut serveur ne lance aucun test de génération automatique ;
   - le client IA met en cache les textes et déduplique les requêtes. */

test('politique IA : seuls les outils IA dédiés appellent le relais IA', async () => {
  const dir = path.join(root, 'src/tools');
  const files = (await readdir(dir)).filter((name) => name.endsWith('.js'));
  const offenders = [];
  for (const name of files) {
    const source = await read(`src/tools/${name}`);
    // Détecte aussi les appels indirects via les composants IA partagés
    // (ai-ui.js, ia-shared.js) et les appels directs à /api/ai.
    const usesRelay = /\/api\/ai\b/.test(source)
      || /from\s+['"][^'"]*\/(?:ai|ai-ui|ia-shared)\.js['"]/.test(source)
      || /callAI\s*\(/.test(source);
    const allowed = name === 'langues.js' || name.startsWith('ia-');
    if (usesRelay && !allowed) offenders.push(name);
  }
  assert.deepEqual(offenders, [], 'un outil classique ne doit pas appeler l’IA');
});

test('politique IA : les trois outils historiques démarrent en mode local, sans appel IA', async () => {
  const source = await read('src/tools/langues.js');
  const autoLocal = source.match(/if \(state && !state\.touched && state\.engine === 'local'\) execute\(\);/g) || [];
  assert.equal(autoLocal.length, 3, 'reformulateur, résumeur et générateur de texte exécutent le mode local');
});

test('politique IA : le statut ne lance aucun test de génération automatique', async () => {
  const providers = await read('ai/providers.js');
  const relay = await read('ai/relay.js');
  assert.ok(!/probeCapabilities/.test(providers), 'aucune sonde de capacités dans le statut');
  assert.ok(!/probeCapabilities/.test(relay), 'aucune sonde avant une demande réelle');
  assert.ok(/getCachedCapabilities/.test(providers));
  assert.ok(/getCachedCapabilities/.test(relay));
  assert.ok(/noteCapabilityFailure/.test(relay));
});

test('politique IA : le client met en cache les résultats texte et déduplique les requêtes', async () => {
  const source = await read('src/lib/ai.js');
  assert.ok(/RESULT_CACHE_TTL_MS = 15 \* 60 \* 1000/.test(source));
  assert.ok(/const inflight = new Map\(\)/.test(source));
  assert.ok(/const NO_CACHE_TASKS = new Set\(\['image', 'tts', 'audio', 'vision'\]\)/.test(source));
});
