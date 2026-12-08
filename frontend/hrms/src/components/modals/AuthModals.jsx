import { useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { toast } from '../../utils/ui.js';
import { navigate } from '../../utils/nav.js';

// Forgot password: step 1 asks for the email, step 2 for the code and the new password
export function ForgotModal({ email = '' }) {
  const [step, setStep] = useState(1), [to, setTo] = useState('');
  if (step === 1) return (
    <Modal title="Reset your password" sub="We email a one-time code to your work address." submit="Send code" onSubmit={d => { setTo(d.email); setStep(2); return false; }}>
      <FieldGrid><Field name="email" label="Work email" type="email" req span value={email} /></FieldGrid>
    </Modal>
  );
  const onSubmit = d => {
    if (!/^\d{6}$/.test(d.otp.trim())) { toast('Enter the 6-digit code'); return false; }
    if (d.pw.length < 8 || !/[A-Za-z]/.test(d.pw) || !/\d/.test(d.pw)) { toast('Use at least 8 characters with a letter and a number'); return false; }
    if (d.pw !== d.pw2) { toast('The passwords do not match'); return false; }
    return 'Password updated. Sign in with the new password.';
  };
  return (
    <Modal key="s2" title="Set a new password" sub={`Enter the 6-digit code sent to ${to}. It expires in 15 minutes.`} submit="Update password" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="otp" label="6-digit code" req span ph="e.g. 482913" hint="In this mockup any 6 digits work" />
        <Field name="pw" label="New password" type="password" req hint="At least 8 characters with a letter and a number" />
        <Field name="pw2" label="Confirm password" type="password" req />
      </FieldGrid>
    </Modal>
  );
}

// Two-step verification after the password, when it is turned on under Data and security
export function MfaModal() {
  const onSubmit = d => { if (!/^\d{6}$/.test(d.code.trim())) { toast('Enter the 6-digit code'); return false; } setTimeout(() => navigate('/select'), 0); return 'Signed in with two-step verification'; };
  return (
    <Modal title="Two-step verification" sub="Enter the 6-digit code from your authenticator app or the SMS sent to your mobile." submit="Verify and sign in" onSubmit={onSubmit}>
      <FieldGrid><Field name="code" label="Code" req span ph="6 digits" hint="In this mockup any 6 digits work" /></FieldGrid>
    </Modal>
  );
}
