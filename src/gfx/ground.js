import { BRIDGE_X } from '../sim/data.js';
/** Height of the walkable surface at (x,z): 0 on grass, a gentle hump on the two bridges. */
export function groundY(x, z) { const a = Math.abs(Math.abs(x) - BRIDGE_X), b = Math.abs(z); if (a > 1.7 || b > 2) return 0; const t = 1 - b / 2; return 0.3 * t * t * (3 - 2 * t); }
