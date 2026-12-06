import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const backend = spawn(npmCommand, ['--prefix', 'frontend/backend', 'run', 'dev'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32'
});

const frontend = spawn(npmCommand, ['--prefix', 'frontend', 'run', 'dev:frontend'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32'
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  backend.kill();
  frontend.kill();
  process.exitCode = code;
}

backend.on('exit', (code) => {
  if (!stopping && code !== null && code !== 0) stop(code);
});
frontend.on('exit', (code) => {
  if (!stopping && code !== null && code !== 0) stop(code);
});

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
