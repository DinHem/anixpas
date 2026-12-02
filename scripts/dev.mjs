/**
 * Dev-запуск: снимает старый экземпляр и стартует заново.
 *
 * Зачем: в main.js стоит requestSingleInstanceLock() — второй запуск не
 * открывает новое окно, а фокусирует старое. В итоге после правок вёрстки
 * на экране остаётся старый рендер, и кажется, будто ничего не изменилось.
 *
 * Запуск: npm run dev              — сборка + запуск
 *         npm run dev -- --no-build — без пересборки (только перезапуск)
 *         npm run dev -- --shot=catalog --shot-width=2560
 *                                      — аргументы уходят в electron как есть
 */

import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import electronPath from 'electron';

const args = process.argv.slice(2);
const root = process.cwd();
const noBuild = args.includes('--no-build');
const electronArgs = args.filter((arg) => arg !== '--no-build');

/** Снимает только наши процессы: чужие electron (Cherry Studio и т.п.) не трогаем. */
function killOurElectron() {
  if (process.platform === 'win32') {
    const script = [
      'Get-Process electron -ErrorAction SilentlyContinue',
      `| Where-Object { $_.Path -like '${root.replace(/'/g, "''")}\\*' }`,
      '| Stop-Process -Force',
    ].join(' ');

    try {
      execFileSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
    } catch {
      /* процессов не было — и хорошо */
    }

    return;
  }

  // На остальных платформах фильтруем по пути проекта, чтобы не убить чужие окна.
  try {
    execFileSync('pkill', ['-f', path.join(root, 'node_modules/electron')], { stdio: 'ignore' });
  } catch {
    /* ничего не запущено */
  }
}

function build() {
  // npm на Windows — это .cmd, а его без shell не запустить.
  execFileSync('npm', ['run', 'build:renderer'], {
    stdio: 'inherit',
    cwd: root,
    shell: process.platform === 'win32',
  });
}

/** Ждём, пока файлы отпустят закрывающиеся процессы. */
function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

if (!existsSync(electronPath)) {
  console.error('[dev] не найден electron, выполни npm install');
  process.exit(1);
}

killOurElectron();
pause(600);

if (!noBuild) {
  build();
}

console.log(`[dev] запуск ${electronArgs.join(' ') || 'обычный'}`);

const child = spawn(electronPath, ['.', ...electronArgs], { stdio: 'inherit', cwd: root });
child.on('exit', (code) => process.exit(code ?? 0));
