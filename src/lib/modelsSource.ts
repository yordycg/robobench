import embedded from './models-embedded.json';
import type { ModelsPayload } from './types';

/**
 * La plataforma usa los modelos embebidos: el HTML único funciona bajo file://
 * sin fetch ni servidor. `scripts/embed_models.py` genera este JSON.
 */
export function loadModels(): ModelsPayload {
  return embedded as unknown as ModelsPayload;
}
