import nodemailer from "nodemailer";

export async function sendAccountMail(email: string, subject: string, path: string) {
  const { APP_ORIGIN, SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!APP_ORIGIN || !SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    throw new Error("Missing account email configuration.");
  }
  const link = new URL(path, APP_ORIGIN);
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: SMTP_PORT === "465",
    auth: SMTP_USER && SMTP_PASSWORD ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
  });
  await transport.sendMail({ from: SMTP_FROM, to: email, subject, text: link.href });
}
