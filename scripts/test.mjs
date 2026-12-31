// Runs Vitest from the folder's real path. VS Code terminals on Windows can start
// in "c:\" rather than "C:\"; Vitest then loads itself twice, under both
// spellings, and every test file fails before it runs.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';

const cwd = realpathSync.native(process.cwd());
const vitest = join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const { status } = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(status ?? 1);
