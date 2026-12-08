import { useStore, update, audit } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, fmtDY } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { IMP_COLS, backup, doRestore, impRun, impTemplate, isBackup, readFile, validateImport } from '../../utils/dataImport.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { KvRow } from '../../components/common/misc.jsx';
import Modal from '../../components/common/Modal.jsx';

function RestoreConfirmModal({ b }) {
  return (
    <Modal title="Restore this backup?" sub="Everything currently in this browser is replaced by the backup." submit="Restore" danger onSubmit={() => doRestore(b)}>
      <div className="divide-y divide-line">{[['Employees', (b.emp || []).length], ['Leave requests', (b.leaves || []).length], ['Payroll months', (b.payruns || []).length], ['Audit entries', (b.audit || []).length]].map(([a, n]) => <KvRow key={a} label={a}>{String(n)}</KvRow>)}</div>
    </Modal>
  );
}

const accOk = i => { const n = update(db => { const u = db.users[i]; db.accessRev[u.name] = TODAY; audit(db, 'Access', `Confirmed access for ${u.name} (${u.role})`, u.name); return u.name; }); toast(`Access confirmed for ${n}`); };
const userToggle = i => { const [n, st] = update(db => { const u = db.users[i]; u.status = u.status === 'Deactivated' ? 'Active' : 'Deactivated'; if (u.status === 'Deactivated') db.sessions = db.sessions.filter(s => s.name !== u.name); audit(db, 'Access', `${u.status === 'Deactivated' ? 'Deactivated' : 'Activated'} the account of ${u.name}`, u.name); return [u.name, u.status]; }); toast(`${n} ${st === 'Deactivated' ? 'deactivated and signed out everywhere' : 'activated'}`); };
const anon = id => { update(db => { const e = db.emp.find(z => z.id === id); ['phone', 'pemail', 'addr', 'bank', 'ifsc', 'pan', 'uan', 'ec', 'ecPhone', 'dob', 'photo'].forEach(k => { e[k] = ''; }); e.anon = true; audit(db, 'Data', `Anonymised personal details of ${e.name} after the retention period`, id); }); toast('Personal details anonymised'); };
const setMfa = on => { update(db => { db.settings.mfa = on; audit(db, 'Access', `Two-step verification ${on ? 'turned on' : 'turned off'}`); }); toast(`Two-step verification ${on ? 'on' : 'off'}`); };
const setRetention = v => update(db => { db.settings.retention = +v; audit(db, 'Data', `Retention for exited employees set to ${v} years`); });
const setOtMin = v => { update(db => { db.settings.otMin = +v; }); toast(`Overtime now counts after ${v} minutes`); };
const onRestoreFile = ev => readFile(ev.target, (f, text) => { let b = null; try { b = JSON.parse(text); } catch (e) { b = null; } if (!isBackup(b)) { toast('That file is not a Buvvas One backup'); return; } openModal(<RestoreConfirmModal b={b} />); });

export default function DataSecurityPage() {
  const { db, role } = useStore();
  const [imp, setImp] = useUiKey('imp', null);
  const admin = role === 'admin', rv = n => db.accessRev[n], due = n => !rv(n) || daysBetween(rv(n), TODAY) > 90;
  const exited = db.emp.filter(e => e.st === 'Resigned').map(e => { const x = db.exits.find(z => z.name === e.name && z.status === 'Completed'); const lwd = x ? x.lwd : ''; const keep = lwd ? +lwd.slice(0, 4) + db.settings.retention : null; return { e, lwd, keep }; });
  const exports = db.audit.filter(a => a.area === 'Export').slice(0, 8);
  const res = imp && imp.res, okN = res && res.rows ? res.rows.filter(r => !r.err.length).length : 0;
  const onImpFile = ev => readFile(ev.target, (f, text) => setImp({ file: f.name, res: validateImport(text) }));
  return (
    <>
      <PageHead title="Data and security" sub="Backups, data import, access reviews, sign-in security and record retention. Every action here is audit-logged." />
      <div className="grid lg:grid-cols-2 gap-3">
        <Card title="Backup and restore">
          <p className="text-[12.5px] text-muted">A full copy of the data as JSON. Keep it somewhere safe; it contains personal and salary data.</p>
          <div className="flex flex-wrap gap-2 mt-3"><Button kind="p" icon="download" onClick={backup}>Download backup</Button>{admin ? <label className="btn btn-s cursor-pointer"><Icon name="upload" />Restore from backup<input type="file" accept=".json,application/json" className="sr-only" onChange={onRestoreFile} /></label> : null}</div>
          <p className="text-[11.5px] text-muted mt-3">{`Last backup: ${db.settings.lastBackup ? db.settings.lastBackup : 'never'}${admin ? '' : ' · only Admin can restore'}`}</p>
        </Card>
        <Card title="Import employees (CSV)" sub={'Columns: ' + IMP_COLS.join(', ')}>
          <div className="flex flex-wrap gap-2 mb-3"><label className="btn btn-s cursor-pointer"><Icon name="file-up" />Choose CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={onImpFile} /></label><Button icon="download" onClick={impTemplate}>Template</Button></div>
          {!res ? <p className="text-[12.5px] text-muted">Choose a CSV file. Rows are checked before anything is saved.</p>
            : res.error ? <div className="rounded-[10px] t-bad p-3 text-[12.5px]">{res.error}</div>
            : <>
              <div className="text-[12.5px] mb-2"><b className="font-semibold">{imp.file}</b>{` · ${okN} ready, ${res.rows.length - okN} with problems`}</div>
              <Table cols={['Row', 'Name', 'Department', 'Location', 'Check']}>{res.rows.map((r, i) => <tr key={i}><Td className="num text-muted">{i + 2}</Td><Td>{r.d.name || '—'}</Td><Td>{r.d.dep}</Td><Td>{r.d.loc}</Td><Td>{r.err.length ? <span className="x-bad text-[11.5px]">{r.err.join('; ')}</span> : <Pill tone="good">Ready</Pill>}</Td></tr>)}</Table>
              <div className="flex gap-2 mt-3">{okN ? <Button kind="p" icon="upload" onClick={() => impRun(imp)}>{`Import ${okN} employees`}</Button> : null}<Button icon="x" onClick={() => setImp(null)}>Clear</Button></div>
            </>}
        </Card>
      </div>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Access review" flush sub={`Each account’s access is confirmed every 90 days · ${db.users.filter(u => due(u.name)).length} due`}>
          <Table cols={['User', 'Role and access', 'Status', 'Last reviewed', '']}>
            {db.users.map((u, i) => <tr key={u.name + i}>
              <Td><PersonCell name={u.name} /></Td><Td>{u.role}<div className="text-[11px] text-muted">{u.access}</div></Td>
              <Td><Pill tone={u.status === 'Active' ? 'good' : u.status === 'Invited' ? 'warn' : 'neu'}>{u.status}</Pill></Td>
              <Td className={`num whitespace-nowrap ${due(u.name) ? 'x-warn font-semibold' : 'text-muted'}`}>{rv(u.name) ? fmtDY(rv(u.name)) : 'Never'}</Td>
              <Td>{admin ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => accOk(i)}>Confirm</Button>{i ? <IconButton icon={u.status === 'Deactivated' ? 'user-check' : 'user-x'} label={u.status === 'Deactivated' ? 'Activate' : 'Deactivate'} onClick={() => userToggle(i)} /> : null}</div> : null}</Td>
            </tr>)}
          </Table>
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Sign-in and data settings">
            <label className="flex items-start gap-3 text-[12.5px]"><input type="checkbox" className="w-4 h-4 mt-0.5 accent-[rgb(var(--acc))]" checked={!!db.settings.mfa} disabled={!admin} onChange={ev => setMfa(ev.target.checked)} /><span><b className="font-semibold">Two-step verification</b><span className="block text-muted text-[11.5px]">A 6-digit code is required after the password at sign-in</span></span></label>
            <div className="grid grid-cols-2 gap-3 mt-4">
              <label className="text-[12px]"><span className="block font-medium mb-1">Keep exited employee records</span><select className="field !h-8 text-[12.5px]" value={+db.settings.retention} disabled={!admin} onChange={ev => setRetention(ev.target.value)}>{[3, 5, 7, 8, 10].map(y => <option key={y} value={y}>{`${y} years`}</option>)}</select></label>
              <label className="text-[12px]"><span className="block font-medium mb-1">Overtime starts after</span><select className="field !h-8 text-[12.5px]" value={+db.settings.otMin} disabled={!isHR()} onChange={ev => setOtMin(ev.target.value)}>{[15, 30, 60].map(m => <option key={m} value={m}>{`${m} minutes`}</option>)}</select></label>
            </div>
          </Card>
          <Card title="Record retention" sub={`Personal details of people who left are anonymised after ${db.settings.retention} years`}>
            {exited.length ? <ul className="divide-y divide-line -my-1">{exited.map(({ e, lwd, keep }) => <li key={e.id} className="flex items-center gap-3 py-2"><PersonCell name={e.name} /><span className="flex-1 text-[11.5px] text-muted">{e.anon ? 'Anonymised' : lwd ? `Left ${fmtDY(lwd)} · keep until ${keep}` : 'Exit date not recorded'}</span>{!e.anon && admin ? (keep && keep <= 2026 ? <Button kind="s !h-7" icon="eraser" onClick={() => anon(e.id)}>Anonymise</Button> : <span className="text-[11px] text-muted">Within retention</span>) : null}</li>)}</ul> : <div className="text-[12.5px] text-muted">No exited employees.</div>}
          </Card>
          <Card title="Recent exports" sub="Every CSV and backup download is logged">
            {exports.length ? <ul className="flex flex-col gap-1.5 text-[12px]">{exports.map((a, i) => <li key={i} className="flex justify-between gap-3"><span>{`${a.who} · ${a.act.replace('Downloaded ', '')}`}</span><span className="text-muted whitespace-nowrap">{a.when}</span></li>)}</ul> : <div className="text-[12.5px] text-muted">No exports yet.</div>}
          </Card>
        </div>
      </div>
    </>
  );
}
