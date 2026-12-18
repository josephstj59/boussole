/* Boussole — point d’entrée du moteur de conversion.
   Charge le moteur spécialisé uniquement quand un outil en a besoin, valide
   le format réel du fichier, puis normalise les fichiers produits. */

import {
  ConversionError, prepareInput, extOf, mimeFor, output,
} from './core.js';
import { CONVERTER_SPEC_BY_ID } from './registry.js';

const ENGINES = {
  documents: async () => (await import('./documents.js')).convertDocuments,
  image: async () => (await import('./images.js')).convertImages,
  media: async () => (await import('./media.js')).convertMedia,
  archives: async () => (await import('./archives.js')).convertArchives,
  format: async () => (await import('./formats.js')).convertFormats,
};

const clamp01 = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/**
 * Convertit un fichier avec l’outil demandé.
 * @param {object|string} specOrId fiche du convertisseur ou identifiant
 * @param {File} file fichier choisi par l’utilisateur
 * @param {object} options options de conversion
 * @param {(value:number)=>void} onProgress progression locale 0..1
 */
export async function runConversion(specOrId, file, options = {}, onProgress = () => {}) {
  const spec = typeof specOrId === 'string' ? CONVERTER_SPEC_BY_ID[specOrId] : specOrId;
  if (!spec) throw new ConversionError('Convertisseur inconnu.');
  const engineLoader = ENGINES[spec.engine];
  if (!engineLoader) throw new ConversionError('Moteur de conversion indisponible pour cet outil.');
  if (options.keepMetadata === 'false' || options.keepMetadata === false || options.keepMetadata === '0') {
    options = { ...options, keepMetadata: false };
  } else {
    options = { ...options, keepMetadata: options.keepMetadata !== 'strip' };
  }
  const progress = (value) => { try { onProgress(clamp01(value)); } catch { /* ignore */ } };
  try {
    progress(0.01);
    const prepared = await prepareInput(spec, file);
    progress(0.04);
    const convert = await engineLoader();
    const result = await convert({
      spec, file, bytes: prepared.bytes, text: prepared.text, options, progress,
    });
    const rawOutputs = Array.isArray(result?.outputs) ? result.outputs : [];
    const outputs = rawOutputs
      .filter((item) => item && item.bytes)
      .map((item) => {
        const ext = item.ext || extOf(item.name) || spec.to || 'bin';
        return output(item.name || `resultat.${ext}`, item.bytes, ext);
      });
    if (!outputs.length) throw new ConversionError('La conversion n’a produit aucun fichier exploitable.');
    progress(1);
    return {
      outputs,
      warnings: Array.isArray(result?.warnings) ? result.warnings.filter(Boolean) : [],
    };
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    const message = String(error?.message || '').trim();
    if (/memory|out of bounds|allocat|too large/i.test(message)) {
      throw new ConversionError('Le fichier est trop lourd pour la mémoire disponible du navigateur. Essayez avec un fichier plus petit ou moins de pages.');
    }
    throw new ConversionError(message || 'La conversion a échoué. Vérifiez le fichier et réessayez.');
  }
}

export { CONVERTER_SPECS, CONVERTER_SPEC_BY_ID } from './registry.js';
export { mimeFor } from './core.js';
