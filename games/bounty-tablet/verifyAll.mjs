// Executor único de todas as 11 suítes offline (rode com: node games/bounty-tablet/verifyAll.mjs)
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dir, '../..');

const suites = [
  'games/bounty-tablet/engine/core/verifyStage1A.mjs',
  'games/bounty-tablet/engine/core/verifyStage1B.mjs',
  'games/bounty-tablet/engine/core/verifyStage1C.mjs',
  'games/bounty-tablet/engine/core/verifyStage1D.mjs',
  'games/bounty-tablet/engine/core/verifyArsenalPvP.mjs',
  'games/bounty-tablet/engine/adapters/verifyStage3.mjs',
  'lib/bounty/verifyStage4.mjs',
  'games/bounty-tablet/engine/adapters/verifyStage5.mjs',
  'games/bounty-tablet/engine/tutorial/verifyTutorial.mjs',
  'games/bounty-tablet/engine/core/verifyBotAndWttg.mjs',
  'lib/bounty/verifyHardening.mjs',
];

for (const suite of suites) {
  execFileSync(process.execPath, [resolve(root, suite)], { stdio: 'inherit' });
}

console.log('\n==============================================================');
console.log('TODAS AS 11 SUÍTES DO MERC-OS // BOUNTY TABLET PASSARAM 100%!');
console.log('==============================================================');
