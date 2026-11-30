import { nodeCrypto } from '../crypto/node.js';
import type { CryptoProvider } from '../crypto/types.js';
import { persona as corePersona, type Persona } from './persona-core.js';

export type { Persona } from './persona-core.js';
export function persona(seed: string, crypto: CryptoProvider = nodeCrypto): Persona { return corePersona(seed, crypto); }
