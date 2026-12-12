// `pnpm dev`: rebuild ESM, CJS and declarations on change (three tsc watchers).
import { spawn } from 'node:child_process';

const configs = ['tsconfig.esm.json', 'tsconfig.cjs.json', 'tsconfig.types.json'];
const children = configs.map((config) =>
  spawn(`pnpm exec tsc -p ${config} --watch --preserveWatchOutput`, {
    stdio: 'inherit',
    shell: true,
  }),
);
const stop = () => children.forEach((child) => child.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
