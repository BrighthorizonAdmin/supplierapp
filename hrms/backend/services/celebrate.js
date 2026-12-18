/**
 * HR-107: birthdays and work anniversaries fall on a month-day. Someone born (or who joined) on 29 February is
 * remembered on 28 February in years without a 29th.
 */
const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** Does month-day `md` ("02-29") fall on date `iso` ("2027-02-28")? */
const onDay = (md, iso) => md === iso.slice(5, 10) || (md === '02-29' && iso.slice(5, 10) === '02-28' && !leap(+iso.slice(0, 4)));
/** The next date on or after `today` on which month-day `md` falls. */
function nextOn(md, today) {
  for (let y = +today.slice(0, 4); y <= +today.slice(0, 4) + 1; y++) {
    const d = md === '02-29' && !leap(y) ? `${y}-02-28` : `${y}-${md}`;
    if (d >= today) return d;
  }
  return '';
}
module.exports = { leap, onDay, nextOn };
