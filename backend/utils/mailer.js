const nodemailer = require('nodemailer');
const axios = require('axios');
const transporter = nodemailer.createTransport({
  host: "smtp.office365.com",
  port: 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const generateRandomPassword = () => {
  const upper = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$!';
  const all = upper + lower + digits + special;

  // Guarantee at least one of each required character type
  let password =
    upper[Math.floor(Math.random() * upper.length)] +
    lower[Math.floor(Math.random() * lower.length)] +
    digits[Math.floor(Math.random() * digits.length)] +
    special[Math.floor(Math.random() * special.length)];

  for (let i = 4; i < 12; i++) {
    password += all[Math.floor(Math.random() * all.length)];
  }

  // Shuffle to avoid predictable prefix pattern
  return password.split('').sort(() => Math.random() - 0.5).join('');
};

const sendDealerApprovalEmail = async ({ to, businessName, password }) => {
  const fromName = process.env.SMTP_FROM_NAME || 'BrightHorizon Supplier';
  const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;

  await transporter.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: 'Your Dealer Account Has Been Approved – Login Credentials',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:8px">
        <h2 style="color:#16a34a">Congratulations! Your Dealer Account is Approved</h2>
        <p>Dear <strong>${businessName}</strong>,</p>
        <p>Your dealership application has been reviewed and <strong>approved</strong>. You can now log in using the credentials below.</p>
        <div style="background:#f9fafb;padding:16px;border-radius:6px;margin:16px 0">
          <p style="margin:4px 0"><strong>Email:</strong> ${to}</p>
          <p style="margin:4px 0"><strong>Temporary Password:</strong> <code style="font-size:16px;letter-spacing:1px">${password}</code></p>
        </div>
        <p style="color:#dc2626"><strong>Important:</strong> Please change your password immediately after your first login.</p>
        <hr style="margin-top:24px;border:none;border-top:1px solid #e5e7eb"/>
        <p style="font-size:12px;color:#6b7280">If you did not apply for a dealership, please ignore this email or contact support.</p>
      </div>
    `,
  });
};

const sendDealerApprovalSMS = async ({ phone, businessName, password }) => {
  if (!phone) {
    console.warn('[SMS] Skipped: dealer has no phone number registered');
    return;
  }

  const authKey    = process.env.MSG91_AUTH_KEY?.trim();
  const sender     = (process.env.MSG91_SENDER_ID?.trim()).substring(0, 6).toUpperCase();
  const templateId = process.env.MSG91_TEMPLATE_ID?.trim();

  if (!authKey) {
    console.warn('[SMS] Skipped: MSG91_AUTH_KEY not configured in .env');
    return;
  }

  if (!templateId) {
    console.warn('[SMS] Skipped: MSG91_TEMPLATE_ID not configured in .env');
    return;
  }

  const digits = phone.replace(/\D/g, '').slice(-10);
  const mobile = `91${digits}`;

  const payload = {
    flow_id:  templateId,
    sender,
    mobiles:  mobile,
    name:     String(businessName || ''),
    pwd:      String(password     || ''),
  };
  console.log('[SMS] MSG91 payload:', JSON.stringify(payload));
  const response = await axios.post(
    'https://api.msg91.com/api/v5/flow/',
    payload,
    { headers: { authkey: authKey, 'Content-Type': 'application/json' } }
  );

  const result = response.data;
  if (result?.type === 'error') {
    console.error(`[SMS] MSG91 error for ${mobile}:`, result?.message || result);
    throw new Error(`MSG91 error: ${result?.message || JSON.stringify(result)}`);
  }
  console.log(`[SMS] MSG91 sent to ${mobile}:`, result);
};

// General-purpose email (used for website visitor notifications).
const sendEmail = async ({ to, subject, html }) => {
  const fromName = process.env.SMTP_FROM_NAME || 'BUVVAS';
  const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
  return transporter.sendMail({ from: `"${fromName}" <${fromEmail}>`, to, subject, html });
};

module.exports = { generateRandomPassword, sendDealerApprovalEmail, sendDealerApprovalSMS, sendEmail };
