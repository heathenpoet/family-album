// Every night: copy all the details, then clear anything no longer needed by the album or its backups.
import { backup, tidy, stamp } from '../lib/core.mjs';
export default async () => { await backup(stamp()); console.log('Backed up. Cleared:', JSON.stringify(await tidy())); };
export const config = { schedule: '20 3 * * *' };   // 3:20 UTC
