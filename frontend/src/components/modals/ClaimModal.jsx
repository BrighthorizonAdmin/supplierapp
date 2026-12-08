import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { TODAY } from '../../data/constants.js';
import { inr } from '../../utils/format.js';
import { toast, setUiKey } from '../../utils/ui.js';
import { claimLimits } from '../../utils/claims.js';
import { claimsApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';

export default function ClaimModal() {
  const L = claimLimits();
  const onSubmit = d => {
    const amt = +d.amt, lim = L[d.cat];
    // quick checks before uploading; the server checks all of them again
    if (d.date > TODAY) { toast('The expense date cannot be in the future'); return false; }
    if (lim && amt > lim) { toast(`Above the ${inr(lim)} limit for ${d.cat}. Raise a helpdesk request instead.`); return false; }
    if (!d.bill || !d.bill.size) { toast('Attach the bill'); return false; }
    const fd = new FormData();
    fd.append('category', d.cat); fd.append('date', d.date); fd.append('amount', d.amt); fd.append('description', d.desc); fd.append('file', d.bill);
    return submit(() => claimsApi.create(fd), { reload: ['claims'] }).then(msg => { setUiKey('cl-tab', 'mine'); return msg; });
  };
  return (
    <Modal title="New expense claim" sub="Goes to your manager, then Finance. Paid with your next salary." submit="Submit claim" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="cat" label="Category" type="select" options={Object.keys(L).map(k => [k, `${k} · up to ${inr(L[k])}`])} />
        <Field name="date" label="Expense date" type="date" req value={TODAY} />
        <Field name="amt" label="Amount (₹)" type="number" req min={1} step={0.01} />
        <Field name="desc" label="What was it for?" req ph="e.g. Cab to customer demo" />
        <Field name="bill" label="Bill or receipt (PDF, JPG or PNG)" type="file" req span />
      </FieldGrid>
    </Modal>
  );
}
