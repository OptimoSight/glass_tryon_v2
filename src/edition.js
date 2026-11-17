// One codebase, three editions (set at build time: `vite build --mode v1|v2|v3`).
//  v1 — try-on engine + GLB catalogue + embeds      v2 — v1 + photo-to-GLB Frame Studio + browser library      v3 — v2 + CRM
export const EDITION = import.meta.env.VITE_EDITION || 'v2';
export const has = { studio: EDITION === 'v2' || EDITION === 'v3', crm: EDITION === 'v3' };
