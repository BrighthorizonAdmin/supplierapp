import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getRole, getUser, update, audit } from '../../store/store.js';
import { TODAY } from '../../data/constants.js';
import { fmtD, inr } from '../../utils/format.js';
import { toast, setUiKey } from '../../utils/ui.js';
import { CLAIM_CATS, CLAIMFILES } from '../../utils/claims.js';

export default function ClaimModal() {
  const onSubmit = d => {
    const amt = +d.amt, lim = CLAIM_CATS[d.cat], me = getUser().name;
    if (d.date > TODAY) { toast('The expense date cannot be in the future'); return false; }
    if (amt > lim) { toast(`Above the ${inr(lim)} limit for ${d.cat}. Raise a helpdesk request instead.`); return false; }
    if (!d.bill || !d.bill.size) { toast('Attach the bill'); return false; }
    const id = update(db => {
      const id = 'EXP-' + (++db.seq.claim); CLAIMFILES[id] = { url: URL.createObjectURL(d.bill), name: d.bill.name };
      db.claims.unshift({ id, name: me, cat: d.cat, date: d.date, amt, desc: d.desc, bill: d.bill.name, status: getRole() === 'admin' ? 'Finance approval' : 'Manager approval', hist: [`${fmtD(TODAY)} · Submitted by ${me}`] });
      audit(db, 'Reimbursements', `Submitted ${id} for ${inr(amt)} (${d.cat})`, id); return id;
    });
    setUiKey('cl-tab', 'mine');
    return `${id} submitted`;
  };
  return (
    <Modal title="New expense claim" sub="Goes to your manager, then Finance. Paid with your next salary." submit="Submit claim" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="cat" label="Category" type="select" options={Object.keys(CLAIM_CATS).map(k => [k, `${k} · up to ${inr(CLAIM_CATS[k])}`])} />
        <Field name="date" label="Expense date" type="date" req value={TODAY} />
        <Field name="amt" label="Amount (₹)" type="number" req min={1} />
        <Field name="desc" label="What was it for?" req ph="e.g. Cab to customer demo" />
        <Field name="bill" label="Bill or receipt" type="file" req span />
      </FieldGrid>
    </Modal>
  );
}
