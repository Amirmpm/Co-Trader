/* ممیزی موقت ۲: برای هر ارجاعِ آویزان، خط مربوطه و گاردِ اطرافش را چاپ می‌کند */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const ids = ['chartActions', 'chartBtnLong', 'chartBtnShort', 'chartBuyPrice', 'chartSellPrice',
  'btnPickSL', 'slSrcClear', 'slSrcChip', 'slSrcText', 'btnResetWallet', 'btnHelp', 'ocToggle', 'gSL',
  'tradeList', 'stPnl', 'eqCurve', 'jPnl', 'brkBox', 'brkSel', 'deepBox', 'mistakesBox', 'rDist',
  'rDistLbl', 'streakBox', 'coachCard', 'programBox', 'propPanel', 'skillsBox', 'aiOut', 'chatMsgs',
  'chatInput', 'chatSend', 'btnAIanalyze', 'btnAISettings', 'lessonList', 'mentorCard', 'lessonChip',
  'btnMentor', 'btnDrillCall', 'btnDrillPattern', 'btnDrillLevel', 'btnGradeLevels', 'btnScenario',
  'lastReviewBox', 'btnPlan', 'drillStats', 'plMinRR', 'btnDayPlan', 'btnBtStart', 'btnBtFinish',
  'rpSess', 'rpSessInfo', 'btScope'];
const files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
for (const f of files) {
  const lines = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8').split(/\r?\n/);
  lines.forEach((ln, i) => {
    for (const id of ids) {
      if (!new RegExp(`['"]#?${id}['"]`).test(ln)) continue;
      const win = lines.slice(Math.max(0, i - 2), i + 3).map((l, k) =>
        `${i - 2 + k + 1}| ${l.trim().slice(0, 110)}`).join('\n');
      console.log(`\n### ${f}:${i + 1} → ${id}\n${win}`);
    }
  });
}