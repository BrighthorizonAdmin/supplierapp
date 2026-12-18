/**
 * HR-113: "Returned asset clears the exit checklist item". When someone with an open exit (pending approval or serving
 * notice) no longer holds any asset – the last one returned, or recovered through the settlement – their exit's
 * "Company assets returned" item is ticked, with a history line. If they are given an asset again while the exit is open,
 * the item is reopened. Never throws: the asset action has already been saved.
 */
const EmployeeExit = require('../models/EmployeeExit');
const Asset = require('../models/Asset');
const ACTIVE = ['Pending approval', 'Serving notice'];
const ITEM = /assets returned/i;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const stamp = () => { const d = new Date(); return `${d.getDate()} ${MON[d.getMonth()]}`; };

async function sync(employeeId, why) {
  try {
    if (!employeeId) return null;
    const x = await EmployeeExit.findOne({ employee: employeeId, status: { $in: ACTIVE } });
    if (!x) return null;
    const i = (x.checklist || []).findIndex(c => ITEM.test(c.t)); if (i < 0) return null;
    const holds = await Asset.countDocuments({ holder: employeeId, status: 'Assigned' });
    const want = holds === 0;
    if (!!x.checklist[i].done === want) return null;
    x.checklist[i].done = want; x.markModified('checklist');
    x.hist.push(`${stamp()} · ${want ? 'Done' : 'Reopened'}: ${x.checklist[i].t} (${why})`);
    await x.save();
    return { exitId: x.exitId, done: want };
  } catch (e) { console.error('[assetExit]', e.message); return null; }
}
module.exports = { sync };
