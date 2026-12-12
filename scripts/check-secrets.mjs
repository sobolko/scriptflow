import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
let failed = false;
for (const file of new Set(files)) {
  if (!existsSync(file)) continue;
  if ((/(^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith('.env.example')) || /\bsk-[A-Za-z0-9_-]{16,}/.test(readFileSync(file, 'utf8'))) {
    console.error(`Возможный секрет в ${file}; значение скрыто.`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
else console.log('Проверка распространённого формата API-ключей и .env: OK');
