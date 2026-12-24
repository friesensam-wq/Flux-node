// Every particle (POP) node, in the order they appear in the menu.
import { SYSTEM_EMIT_NODES } from './system-emit.js';
import { FORCE_NODES } from './forces.js';
import { SHADE_RENDER_NODES } from './shade-render.js';
import { BLOB_NODES } from './blobs.js';

export const POP_NODES = [...SYSTEM_EMIT_NODES, ...FORCE_NODES, ...SHADE_RENDER_NODES, ...BLOB_NODES];
