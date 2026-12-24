const { format } = require('date-fns');

/**
 * CRM-only code generator (LD-202612-0023 etc). Same format as utils/autoCode, but the next number
 * comes from the highest code already used this month, not from a count, so a deleted record
 * can never make it hand out a number that is already taken.
 */
const generateCode = async (Model, prefix, field, dateFormat = 'yyyyMM') => {
  const datePart = format(new Date(), dateFormat);
  const head = `${prefix}-${datePart}-`;
  const docs = await Model.find({ [field]: new RegExp(`^${head}\\d+$`) }).select(field).lean();
  let max = 0;
  docs.forEach((d) => { const n = parseInt(String(d[field]).slice(head.length), 10); if (n > max) max = n; });
  return head + String(max + 1).padStart(4, '0');
};

const isDupCode = (err, field) => err && err.code === 11000 && JSON.stringify(err.keyPattern || err.keyValue || {}).includes(field);

module.exports = { generateCode, isDupCode };
