import { useEffect, useRef, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { authApi } from '../../api/services.js';
import { closeModal, toast } from '../../utils/ui.js';

const fmtSecs = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const weakPw = pw => pw.length < 8 ? 'Use at least 8 characters.' : !/[a-z]/.test(pw) || !/[A-Z]/.test(pw) ? 'Use both upper-case and lower-case letters.' : !/\d/.test(pw) ? 'Include at least one number.' : !/[^A-Za-z0-9]/.test(pw) ? 'Include at least one symbol, such as @ # $ !' : '';
const ErrLine = ({ msg }) => (msg ? <p role="alert" aria-live="assertive" className="mt-3 text-[12.5px] font-medium x-bad">{msg}</p> : null);

// Six boxes for the 6-digit code: digits only, auto-advance, backspace, arrows and paste.
function OtpBoxes({ onComplete, disabled }) {
  const refs = useRef([]);
  const digits = () => refs.current.map(i => (i ? i.value : '')).join('');
  const fill = (text, from) => {
    const ds = String(text).replace(/\D/g, '').slice(0, 6 - from).split('');
    ds.forEach((ch, k) => { const n = refs.current[from + k]; if (n) n.value = ch; });
    const next = refs.current[Math.min(from + ds.length, 5)]; if (next) next.focus();
    if (digits().length === 6) onComplete(digits());
  };
  useEffect(() => { if (refs.current[0]) refs.current[0].focus(); }, []);
  return (
    <div className="flex justify-center gap-2" role="group" aria-label="6-digit code">
      {[0, 1, 2, 3, 4, 5].map(i => (
        <input key={i} ref={el => { refs.current[i] = el; }} data-otp={i} type="text" inputMode="numeric" pattern="[0-9]*" maxLength={1} disabled={disabled}
          autoComplete={i === 0 ? 'one-time-code' : 'off'} aria-label={`Digit ${i + 1}`} className="field !w-11 !h-12 !p-0 text-center text-[20px] font-semibold num"
          onChange={e => { const v = e.target.value.replace(/\D/g, ''); if (v.length > 1) { fill(v, i); return; } e.target.value = v; if (v) { const n = refs.current[i + 1]; if (n) n.focus(); else if (digits().length === 6) onComplete(digits()); } }}
          onKeyDown={e => {
            const go = k => { const n = refs.current[k]; if (n) { n.focus(); n.select(); } };
            if (e.key === 'Backspace' && !e.target.value) { e.preventDefault(); go(i - 1); }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
            else if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
            else if (e.key.length === 1 && !/\d/.test(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault();
          }}
          onPaste={e => { e.preventDefault(); fill(e.clipboardData.getData('text'), i); }} />
      ))}
    </div>
  );
}

// Forgot password, verified on the server at every step:
//   1. work email or registered mobile → POST /api/auth/password/forgot (6-digit code by email or SMS)
//   2. the code → POST /api/auth/password/verify (resend: /password/resend) → one-time reset token (kept in memory only)
//   3. a new password → POST /api/auth/password/reset (signs the user out on every device)
export function ForgotModal({ email = '' }) {
  const [step, setStep] = useState('ask');
  const [ch, setCh] = useState(null);           // { challengeId, destination, channel, expiresAt, resendAt }
  const [resetToken, setResetToken] = useState('');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [otpKey, setOtpKey] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => { if (step !== 'otp') return undefined; const t = setInterval(() => tick(x => x + 1), 500); return () => clearInterval(t); }, [step]);
  const start = d => { const now = Date.now(); setCh({ challengeId: d.challengeId, destination: d.destination, channel: d.channel, note: d.message, expiresAt: now + (d.expiresIn || 300) * 1000, resendAt: now + (d.resendIn || 30) * 1000 }); };

  if (step === 'ask') {
    const onSubmit = async d => {
      const id = String(d.identifier || '').trim();
      if (!id) { setErr('Enter your work email or registered mobile number.'); return false; }
      setErr('');
      try { const r = await authApi.forgot(id); start(r); setStep('otp'); } catch (ex) { setErr(ex.message); }
      return false;
    };
    return (
      <Modal title="Reset your password" sub="Enter your work email or registered mobile number. We send a 6-digit code to it." submit="Send code" onSubmit={onSubmit}>
        <FieldGrid><Field name="identifier" label="Work email or mobile number" req span ph="name@company.com or 98765 43210" value={email} /></FieldGrid>
        <ErrLine msg={err} />
      </Modal>
    );
  }

  if (step === 'otp') {
    const now = Date.now(), exp = Math.max(0, Math.round((ch.expiresAt - now) / 1000)), wait = Math.max(0, Math.ceil((ch.resendAt - now) / 1000));
    const verify = async code => {
      if (busy) return;
      if (!/^\d{6}$/.test(code)) { setErr(code.length ? `Enter all 6 digits (you entered ${code.length}).` : 'Enter the 6-digit code.'); return; }
      setBusy(true); setErr('');
      try { const r = await authApi.verify(ch.challengeId, code); setResetToken(r.resetToken); setStep('pw'); }
      catch (ex) { setErr(ex.message || 'Verification failed. Please try again.'); setOtpKey(k => k + 1); }
      finally { setBusy(false); }
    };
    const resend = async () => {
      if (busy || wait > 0) return;
      setBusy(true);
      try { const r = await authApi.resend(ch.challengeId); start(r); setErr(''); setOtpKey(k => k + 1); toast('New code sent'); }
      catch (ex) { setErr(ex.message || 'Could not send a new code.'); if (ex.data && ex.data.retryAfter) setCh(c => ({ ...c, resendAt: Date.now() + ex.data.retryAfter * 1000 })); }
      finally { setBusy(false); }
    };
    const onSubmit = () => { verify([...document.querySelectorAll('[data-otp]')].map(i => i.value).join('')); return false; };
    return (
      <Modal key="otp" title="Reset your password" sub={`Enter the 6-digit code sent to ${ch.destination}${ch.channel === 'sms' ? ' by SMS' : ''}.`} submit={busy ? 'Verifying…' : 'Verify code'} onSubmit={onSubmit}>
        {ch.note && !err ? <p className="text-[12px] text-muted mb-3">{ch.note}</p> : null}
        <OtpBoxes key={otpKey} onComplete={verify} disabled={busy} />
        <ErrLine msg={err} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
          <span>{exp ? `Code expires in ${fmtSecs(exp)}` : 'Code expired. Request a new one.'}</span>
          <button type="button" className="text-acc hover:underline disabled:no-underline disabled:text-muted disabled:cursor-default" disabled={wait > 0 || busy} onClick={resend}>{wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}</button>
        </div>
      </Modal>
    );
  }

  const onSubmit = async d => {
    const pw = d.pw || '', pw2 = d.pw2 || '', weak = weakPw(pw);
    if (weak) { setErr(weak); return false; }
    if (pw !== pw2) { setErr('The two passwords do not match.'); return false; }
    setErr('');
    try { const r = await authApi.reset(resetToken, pw, pw2); setResetToken(''); closeModal(); setTimeout(() => toast(r.message || 'Password updated. Sign in with your new password.'), 60); }
    catch (ex) { setErr(ex.message || 'Could not update the password.'); }
    return false;
  };
  return (
    <Modal key="pw" title="Set a new password" sub="Code verified. Choose a new password. You will be signed out on all devices." submit="Update password" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="pw" label="New password" type="password" req hint="At least 8 characters with upper- and lower-case letters, a number and a symbol" />
        <Field name="pw2" label="Confirm new password" type="password" req />
      </FieldGrid>
      <ErrLine msg={err} />
    </Modal>
  );
}
