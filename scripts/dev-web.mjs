import { spawn } from 'node:child_process';

const includeApi = process.argv.includes('--with-api');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const services = [
  ...(includeApi ? [{ name: 'api', script: 'dev:api', color: '\x1b[32m' }] : []),
  { name: 'web', script: 'dev:platform', color: '\x1b[36m' },
];

const reset = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefixLines(label, color, chunk, target) {
  const lines = chunk.toString().split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === lines.length - 1 && line === '') continue;
    target.write(`${color}[${label}]${reset} ${line}\n`);
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) {
    if (!child.pid) continue;
    if (isWin) {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      child.kill('SIGTERM');
    }
  }

  setTimeout(() => process.exit(exitCode), 250);
}

console.log(
  `\x1b[1mStarting unified web portal on http://localhost:3000 (single port)\x1b[0m` +
    ` — Admin at /, School Portal at /school` +
    (includeApi ? ` + API at http://localhost:4000` : '')
);

for (const svc of services) {
  const child = spawn(npmCmd, ['run', svc.script], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });

  children.push(child);

  child.stdout?.on('data', (chunk) =>
    prefixLines(svc.name, svc.color, chunk, process.stdout)
  );
  child.stderr?.on('data', (chunk) =>
    prefixLines(svc.name, svc.color, chunk, process.stderr)
  );

  child.on('exit', (code) => {
    if (!shuttingDown && code && code !== 0) {
      console.error(`${svc.color}[${svc.name}]${reset} exited with code ${code}`);
      shutdown(code);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
