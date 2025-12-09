const nodemailer = require('nodemailer');

function createTransportFromEnv() {
  const host = process.env.SMTP_HOST;
  if (!host) return null;
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const secure = (process.env.SMTP_SECURE || 'false') === 'true';
  const auth = process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined;
  return nodemailer.createTransport({ host, port, secure, auth });
}

module.exports = { createTransportFromEnv };
