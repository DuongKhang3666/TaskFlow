// Prepares the e2e database (migrations + demo seed), then runs the built API in this process.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('../../api', import.meta.url));
const require = createRequire(join(apiDir, 'package.json'));

for (const file of ['dist/main.js', 'dist/prisma/seed.js']) {
  if (!existsSync(join(apiDir, file))) {
    throw new Error(`apps/api/${file} is missing: run "pnpm build" first.`);
  }
}

function run(args) {
  const result = spawnSync(process.execPath, args, { cwd: apiDir, stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run([require.resolve('prisma/build/index.js'), 'migrate', 'deploy']);
run(['dist/prisma/seed.js']);

process.chdir(apiDir);
require('./dist/main.js');
