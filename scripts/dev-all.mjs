import { spawn } from 'node:child_process';
import readline from 'node:readline';

const isWindows = process.platform === 'win32';
const npmCmd = isWindows ? 'npm.cmd' : 'npm';

const services = [
  { name: 'portfolio', args: ['run', 'dev'], color: '\x1b[36m' },
  { name: 'jogos', args: ['--prefix', 'jogos', 'run', 'dev'], color: '\x1b[33m' },
];

const reset = '\x1b[0m';
const children = [];
let shuttingDown = false;

function pipePrefixed(stream, prefix, color, target) {
  if (!stream) return;
  const rl = readline.createInterface({ input: stream });
  rl.on('line', (line) => {
    target.write(`${color}[${prefix}]${reset} ${line}\n`);
  });
}

function stopChild(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  if (isWindows && child.pid) {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
  } else {
    child.kill('SIGTERM');
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    stopChild(child);
  }
  setTimeout(() => process.exit(exitCode), 250);
}

console.log('Iniciando servidores locais:');
console.log('  Portfólio + Ferramentas -> http://localhost:5173');
console.log('  Área de Jogos (Arcade)  -> http://localhost:5174\n');

for (const svc of services) {
  const child = spawn(npmCmd, svc.args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWindows,
  });
  children.push(child);

  pipePrefixed(child.stdout, svc.name, svc.color, process.stdout);
  pipePrefixed(child.stderr, svc.name, svc.color, process.stderr);

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.log(`${svc.color}[${svc.name}]${reset} encerrou (código ${code ?? 0}).`);
      shutdown(code ?? 0);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
