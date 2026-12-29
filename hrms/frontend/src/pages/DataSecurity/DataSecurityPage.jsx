import { useCallback, useEffect, useState } from 'react';
import { useStore, setData, getDB } from '../../store/store.js';
import { fmtDY } from '../../utils/format.js';
import { openModal, closeModal, toast, useUiKey } from '../../utils/ui.js';
import { IMP_COLS, impTemplate } from '../../utils/dataImport.js';
import { securityApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { reload } from '../../store/sync.js';
import { saveResponse } from '../../utils/docs.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button from '../../components/common/Button.jsx';
import { KvRow } from '../../components/common/misc.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';

// Scheduled jobs (Admin): run time, on/off, escalation days, last runs, run now
function JobsCard() {
  const [jobs, setJobs] = useState(null), [err, setErr] = useState('');
  const SURE = 'This removes personal details of exited employees past the retention period. A copy of each record is kept on the server, but it cannot be undone in the app. Continue?';
  const load = useCallback(() => securityApi.jobs().then(r => setJobs(r.items)).catch(e => setErr(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const save = (name, body) => act(() => securityApi.saveJob(name, body)).then(load);
  const run = name => act(() => securityApi.runJob(name)).then(load);
  return (
    <Card title="Scheduled jobs" sub="Run automatically every day at the time shown (server time). Every run is logged.">
      {err ? <p className="text-[12.5px] x-bad">{err}</p> : !jobs ? <p className="text-[12.5px] text-muted">Loading…</p> : <ul className="divide-y divide-line -my-1">{jobs.map(j => (
        <li key={j.name} className="py-2.5 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 font-semibold flex-1 min-w-[180px]"><input type="checkbox" checked={j.enabled} onChange={ev => (!(j.name === 'retention' && ev.target.checked) || window.confirm(SURE)) && save(j.name, { enabled: ev.target.checked })} />{j.label}</label>
            <input type="time" className="field !h-8 !w-[110px]" defaultValue={j.time} aria-label={`${j.label} time`} onBlur={ev => ev.target.value && ev.target.value !== j.time && save(j.name, { time: ev.target.value })} />
            {j.name === 'approval-escalation' ? <label className="inline-flex items-center gap-1.5 text-[12px]">after<input type="number" min={1} max={30} className="field !h-8 !w-[64px]" defaultValue={j.params.afterDays} onBlur={ev => +ev.target.value !== j.params.afterDays && save(j.name, { params: { afterDays: +ev.target.value } })} />days</label> : null}
            {j.name === 'backup' ? <label className="inline-flex items-center gap-1.5 text-[12px]">keep<input type="number" min={1} max={90} className="field !h-8 !w-[64px]" aria-label="Scheduled backups to keep" defaultValue={j.params.keep} onBlur={ev => +ev.target.value !== j.params.keep && save(j.name, { params: { keep: +ev.target.value } })} />latest</label> : null}
            <Button kind="s !h-8" icon="play" onClick={() => (j.name !== 'retention' || window.confirm(SURE)) && run(j.name)}>Run now</Button>
          </div>
          {j.name === 'retention' ? <div className="text-[11.5px] x-warn mt-1">Removes personal details of people who left more than the retention period ago (Retention setting). A copy of each record is kept on the server first. It cannot be undone in the app.</div> : null}
          {j.name === 'backup' ? <div className="text-[11.5px] text-muted mt-1">Saved in the server's backup folder (never downloadable from the web), and copied to the second backup folder when one is set. Only scheduled copies are removed; manual and pre-restore copies are kept.</div> : null}
          <div className="text-[11.5px] text-muted mt-1">{`Next: ${j.nextRunAt ? new Date(j.nextRunAt).toLocaleString() : '—'} · Last: ${j.lastRunAt ? `${new Date(j.lastRunAt).toLocaleString()} · ${j.lastStatus}${j.lastStatus === 'Failed' ? ' · ' + j.lastError : j.lastResult ? ' · ' + j.lastResult : ''}` : 'never'}`}</div>
        </li>))}</ul>}
    </Card>
  );
}

// Restore: the server has checked the file; nothing changes until RESTORE is typed. It backs up the current data first.
function RestoreConfirmModal({ p, onDone }) {
  const onSubmit = d => submit(() => securityApi.restoreCommit(p.restoreId, String(d.confirm || '').trim())).then(async m => { await reload(); onDone(); return m; });
  const shown = p.collections.filter(c => c.inBackup || c.now);
  return (
    <Modal title="Restore this backup?" sub={`Made ${fmtDY(String(p.backup.createdAt).slice(0, 10))} by ${p.backup.createdBy}. The current HR data is replaced; users, sessions and the audit log are not touched. A backup of the current data is saved on the server first.${p.allOrNothing ? '' : ' If the restore fails part-way, that data is put back automatically.'}`} submit="Restore" danger onSubmit={onSubmit}>
      <div className="max-h-56 overflow-y-auto scroll-thin divide-y divide-line mb-3">{shown.map(c => <KvRow key={c.collection} label={c.collection}>{`${c.now} now → ${c.inBackup}`}</KvRow>)}</div>
      <FieldGrid><Field name="confirm" label="Type RESTORE to confirm" req span ph="RESTORE" /></FieldGrid>
    </Modal>
  );
}

// Two-step verification: a real email code must be delivered and checked before it can be turned on
function MfaModal({ s, onDone }) {
  const [ch, setCh] = useState(null), [passed, setPassed] = useState(false), [busy, setBusy] = useState(false);
  const run = async fn => { if (busy) return; setBusy(true); try { await fn(); } catch (err) { toast(errorText(err)); } finally { setBusy(false); } };
  const send = () => run(async () => { const r = await securityApi.mfaTest(); setCh(r.challenge); toast(r.message); });
  const onSubmit = d => {
    if (passed) return submit(() => securityApi.saveSettings({ mfaEnabled: true })).then(m => { onDone(); return 'Two-step verification is on'; });
    if (!ch) { toast('Send a test code first'); return false; }
    return securityApi.mfaTestVerify(ch.challengeId, String(d.code || '').trim()).then(r => { setPassed(true); toast(r.message); return false; });
  };
  return (
    <Modal title="Turn on two-step verification" sub="A 6-digit code from email is asked after the password: from everyone at first, then you can choose the roles. To avoid locking people out, it can be turned on only after a test code reaches you and is checked." submit={passed ? 'Turn on now' : 'Check the code'} onSubmit={onSubmit}>
      {!s.mfa.emailConfigured ? <p className="text-[12.5px] x-bad">Codes go from the official HR mailbox, which is not set up on the server yet, so they cannot be delivered. Two-step verification stays off until Microsoft 365 (or SMTP from the official address) is configured.</p> : <>
        <p className="text-[12.5px] mb-3">1. <button type="button" className="text-acc hover:underline" disabled={busy} onClick={send}>{ch ? 'Send another test code' : 'Send me a test code'}</button>{ch ? <span className="text-muted"> · sent to {ch.destination}</span> : null}</p>
        {passed ? <p className="text-[12.5px] x-good">2. Test passed. Turn it on within 15 minutes.</p> : <FieldGrid><Field name="code" label="2. The code from the email" span ph="6 digits" /></FieldGrid>}
      </>}
    </Modal>
  );
}

function AnonymiseModal({ r, onDone }) {
  const onSubmit = d => submit(() => securityApi.anonymise(r.employeeId, String(d.confirm || '').trim())).then(m => { onDone(); return m; });
  return (
    <Modal title={`Anonymise ${r.name}?`} sub={`Left ${fmtDY(r.lastWorkingDay)}; kept until ${fmtDY(r.keepUntil)}. Contact, personal, bank and statutory details are removed. Name, employee ID and employment history stay. A copy of the record is kept on the server first.`} submit="Anonymise" danger onSubmit={onSubmit}>
      <FieldGrid><Field name="confirm" label="Type ANONYMISE to confirm" req span ph="ANONYMISE" /></FieldGrid>
    </Modal>
  );
}

export default function DataSecurityPage() {
  const { role } = useStore();
  const admin = role === 'admin';
  const [imp, setImp] = useUiKey('imp', null);
  const [d, setD] = useState({ loading: true });
  const load = useCallback(async () => {
    try {
      const [s, ar, rt, ex] = await Promise.all([securityApi.settings(), admin ? securityApi.accessReview() : null, admin ? securityApi.retention() : null, admin ? securityApi.exports() : null]);
      setData({ settings: { ...getDB().settings, otMin: s.item.overtimeMinutes } });
      setD({ s: s.item, users: ar ? ar.items : [], ret: rt || { items: [] }, exports: ex ? ex.items : [] });
    } catch (err) { setD({ error: errorText(err) }); }
  }, [admin]);
  useEffect(() => { load(); }, [load]);
  if (d.loading) return <><PageHead title="Data and security" /><div className="panel"><EmptyRow>Loading…</EmptyRow></div></>;
  if (d.error) return <><PageHead title="Data and security" /><div className="panel"><EmptyRow><span className="x-bad">{d.error}</span></EmptyRow></div></>;
  const s = d.s, res = imp && imp.res, okN = res && res.rows ? res.ready : 0;
  const pick = (accept, fn) => ev => { const f = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (f) fn(f); };
  const onImpFile = f => { const fd = new FormData(); fd.append('file', f); securityApi.importPreview(fd).then(r => setImp({ file: f.name, res: r })).catch(err => setImp({ file: f.name, res: { error: errorText(err) } })); };
  const impRun = () => act(() => securityApi.importCommit(imp.res.importId), { reload: ['core'] }).then(r => { if (r) setImp(null); });
  const onRestoreFile = f => { const fd = new FormData(); fd.append('file', f); securityApi.restorePreview(fd).then(p => openModal(<RestoreConfirmModal p={p} onDone={load} />)).catch(err => toast(errorText(err))); };
  const backup = () => securityApi.backup().then(r => saveResponse(r)).then(n => { toast(`${n} downloaded. Keep it somewhere safe: it contains personal and salary data.`); load(); }).catch(err => toast(errorText(err)));
  const save = body => act(() => securityApi.saveSettings(body)).then(r => { if (r) load(); });
  const mfaToggle = on => (on ? openModal(<MfaModal s={s} onDone={load} />) : save({ mfaEnabled: false }));
  const due = u => u.due;
  return (
    <>
      <PageHead title="Data and security" sub={admin ? 'Backups, data import, access reviews, sign-in security and record retention. Every action here is audit-logged.' : 'Employee import and the overtime setting. Everything else here is for Admin.'} />
      <div className="grid lg:grid-cols-2 gap-3">
        {admin ? <Card title="Backup and restore">
          <p className="text-[12.5px] text-muted">A full copy of the HR data as JSON (encrypted fields stay encrypted; no passwords, sessions or sign-in codes). Keep it somewhere safe: it contains personal and salary data.</p>
          <div className="flex flex-wrap gap-2 mt-3"><Button kind="p" icon="download" onClick={backup}>Download backup</Button><label className="btn btn-s cursor-pointer"><Icon name="upload" />Restore from backup<input type="file" accept=".json,application/json" className="sr-only" onChange={pick('json', onRestoreFile)} /></label></div>
          <p className="text-[11.5px] text-muted mt-3">{`Last backup: ${s.lastBackupAt ? `${fmtDY(String(s.lastBackupAt).slice(0, 10))} by ${s.lastBackupBy}` : 'never'} · a restore saves a backup of the current data on the server first`}</p>
          {s.backupCopy ? <p className="text-[11.5px] text-muted mt-1">Nightly and pre-restore backups are also copied to a second backup folder, off this server.</p> : <p className="text-[11.5px] x-warn mt-1">No second backup folder is set: nightly backups are kept only on this server. Ask whoever runs the server to set BACKUP_COPY_DIR.</p>}
        </Card> : null}
        <Card title="Import employees (CSV)" sub={'Columns: ' + IMP_COLS.join(', ')}>
          <div className="flex flex-wrap gap-2 mb-3"><label className="btn btn-s cursor-pointer"><Icon name="file-up" />Choose CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={pick('csv', onImpFile)} /></label><Button icon="download" onClick={impTemplate}>Template</Button></div>
          {!res ? <p className="text-[12.5px] text-muted">Choose a CSV file. The server checks every row with the same rules as Add employee before anything is saved. People still within their probation period (6 months; interns none) come in on Probation, the rest Active. No logins are created.</p>
            : res.error ? <div className="rounded-[10px] t-bad p-3 text-[12.5px]">{res.error}</div>
            : <>
              <div className="text-[12.5px] mb-2"><b className="font-semibold">{imp.file}</b>{` · ${okN} ready, ${res.withProblems} with problems`}</div>
              <Table cols={['Row', 'Name', 'Department', 'Location', 'Status', 'Check']}>{res.rows.map(r => <tr key={r.row}><Td className="num text-muted">{r.row}</Td><Td>{r.d.name || '—'}</Td><Td>{r.d.dep}</Td><Td>{r.d.loc}</Td><Td className="text-[11.5px]">{r.d.st || '—'}</Td><Td>{r.err.length ? <span className="x-bad text-[11.5px]">{r.err.join('; ')}</span> : <Pill tone="good">Ready</Pill>}</Td></tr>)}</Table>
              <div className="flex gap-2 mt-3">{okN ? <Button kind="p" icon="upload" onClick={impRun}>{`Import ${okN} employees`}</Button> : null}<Button icon="x" onClick={() => setImp(null)}>Clear</Button></div>
            </>}
        </Card>
        {!admin ? <Card title="Attendance">
          <label className="text-[12px] block max-w-xs"><span className="block font-medium mb-1">Overtime starts after</span><select className="field !h-8 text-[12.5px]" value={+s.overtimeMinutes} onChange={ev => save({ overtimeMinutes: +ev.target.value })}>{[15, 30, 60].map(m => <option key={m} value={m}>{`${m} minutes`}</option>)}</select></label>
          <label className="flex items-start gap-3 text-[12.5px] mt-3" data-req-loc=""><input type="checkbox" className="w-4 h-4 mt-0.5 accent-[rgb(var(--acc))]" checked={s.requireLocation !== false} onChange={ev => save({ requireLocation: ev.target.checked })} /><span><b className="font-semibold">Location required at check-in and check-out</b><span className="block text-muted text-[11.5px]">A punch without the device's location is refused. Turn off only if staff cannot share a location.</span></span></label>
        </Card> : null}
      </div>
      {admin ? <div className="grid lg:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Access review" flush sub={`Each login's access is confirmed every 90 days · ${d.users.filter(due).length} due`}>
          <Table cols={['User', 'Role and access', 'Status', 'Last reviewed', '']}>
            {d.users.map(u => <tr key={u.id}>
              <Td><PersonCell name={u.name} /></Td><Td>{u.roles.join(', ')}<div className="text-[11px] text-muted">{u.email}{u.employeeId ? ` · ${u.employeeId}` : ''}</div></Td>
              <Td><Pill tone={u.isActive ? 'good' : 'neu'}>{u.isActive ? 'Active' : 'Deactivated'}</Pill></Td>
              <Td className={`num whitespace-nowrap ${due(u) ? 'x-warn font-semibold' : 'text-muted'}`}>{u.lastReviewedAt ? fmtDY(String(u.lastReviewedAt).slice(0, 10)) : 'Never'}</Td>
              <Td><div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => act(() => securityApi.confirmAccess(u.id)).then(load)}>Confirm</Button>{u.me ? null : <button type="button" className="icon-btn" aria-label={u.isActive ? `Deactivate ${u.name}` : `Activate ${u.name}`} title={u.isActive ? 'Deactivate (signs them out everywhere)' : 'Activate'} onClick={() => act(() => securityApi.setActive(u.id, !u.isActive)).then(load)}><Icon name={u.isActive ? 'user-x' : 'user-check'} /></button>}</div></Td>
            </tr>)}
          </Table>
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Sign-in and data settings">
            <label className="flex items-start gap-3 text-[12.5px]"><input type="checkbox" className="w-4 h-4 mt-0.5 accent-[rgb(var(--acc))]" checked={!!s.mfa.enabled} onChange={ev => mfaToggle(ev.target.checked)} /><span><b className="font-semibold">Two-step verification</b><span className="block text-muted text-[11.5px]">A 6-digit code from email is required after the password at sign-in.{s.mfa.emailConfigured ? '' : ' The official HR mailbox is not set up on the server yet, so it cannot be turned on.'}{s.mfa.emergencyOff ? ' The emergency switch SECURITY_MFA_OFF is set on the server: codes are not asked.' : ''}</span></span></label>
            {s.mfa.enabled && s.mfa.roles ? <div className="mt-2 ml-7 text-[12px]" data-mfa-roles=""><span className="block text-muted mb-1">Ask for the code from</span><div className="flex flex-wrap gap-3">{[['ADMIN', 'Admin'], ['HR', 'HR'], ['MANAGER', 'Managers'], ['EMPLOYEE', 'Employees']].map(([r, l]) => <label key={r} className="inline-flex items-center gap-1.5"><input type="checkbox" aria-label={`Two-step for ${l}`} checked={s.mfa.roles.includes(r)} onChange={ev => save({ mfaRoles: ev.target.checked ? [...s.mfa.roles, r] : s.mfa.roles.filter(x => x !== r) })} />{l}</label>)}</div></div> : null}
            <div className="grid grid-cols-2 gap-3 mt-4">
              <label className="text-[12px]"><span className="block font-medium mb-1">Keep exited employee records</span><select className="field !h-8 text-[12.5px]" value={+s.retentionYears} onChange={ev => save({ retentionYears: +ev.target.value })}>{[3, 5, 7, 8, 10].map(y => <option key={y} value={y}>{`${y} years`}</option>)}</select></label>
              <label className="text-[12px]"><span className="block font-medium mb-1">Overtime starts after</span><select className="field !h-8 text-[12.5px]" value={+s.overtimeMinutes} onChange={ev => save({ overtimeMinutes: +ev.target.value })}>{[15, 30, 60].map(m => <option key={m} value={m}>{`${m} minutes`}</option>)}</select></label>
            </div>
            <label className="flex items-start gap-3 text-[12.5px] mt-3" data-req-loc=""><input type="checkbox" className="w-4 h-4 mt-0.5 accent-[rgb(var(--acc))]" checked={s.requireLocation !== false} onChange={ev => save({ requireLocation: ev.target.checked })} /><span><b className="font-semibold">Location required at check-in and check-out</b><span className="block text-muted text-[11.5px]">A punch without the device's location is refused. Turn off only if staff cannot share a location.</span></span></label>
          </Card>
          <Card title="Record retention" sub={`Personal details of people who left are anonymised after ${s.retentionYears} years`}>
            {d.ret.items.length ? <ul className="divide-y divide-line -my-1">{d.ret.items.map(r => <li key={r.employeeId} className="flex items-center gap-3 py-2"><PersonCell name={r.name} /><span className="flex-1 text-[11.5px] text-muted">{r.anonymised ? 'Anonymised' : r.lastWorkingDay ? `Left ${fmtDY(r.lastWorkingDay)} · keep until ${fmtDY(r.keepUntil)}` : 'Exit date not recorded'}</span>{r.eligible ? <Button kind="s !h-7" icon="eraser" onClick={() => openModal(<AnonymiseModal r={r} onDone={load} />)}>Anonymise</Button> : null}</li>)}</ul> : <div className="text-[12.5px] text-muted">Nobody has left yet.</div>}
          </Card>
          <JobsCard />
          <Card title="Recent exports" sub="Every backup, bank file, register and restore is logged">
            {d.exports.length ? <ul className="flex flex-col gap-1.5 text-[12px]">{d.exports.slice(0, 10).map((a, i) => <li key={i} className="flex justify-between gap-3"><span>{`${a.who} · ${a.action}`}</span><span className="text-muted whitespace-nowrap">{fmtDY(String(a.when).slice(0, 10))}</span></li>)}</ul> : <div className="text-[12.5px] text-muted">No exports yet.</div>}
          </Card>
        </div>
      </div> : null}
    </>
  );
}
