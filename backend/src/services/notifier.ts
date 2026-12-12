import { randomBytes } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import type { Config } from "../config/index.js";
import type { Store } from "../storage/store.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export type MailSender = (mail: Mail) => Promise<void>;

/** Real SMTP when SMTP_URL is set; otherwise prints to the backend console (local demo). */
export function createMailSender(config: Config): MailSender {
  let transport: Transporter | undefined;
  if (config.SMTP_URL) transport = nodemailer.createTransport(config.SMTP_URL);
  return async (mail) => {
    if (transport) {
      await transport.sendMail({ from: config.MAIL_FROM, ...mail });
      return;
    }
    console.log(
      `\n[email → ${mail.to}] ${mail.subject}\n${mail.text}\n`,
    );
  };
}

/** In-app notifications plus best-effort email. Email failures never fail the workflow. */
export class Notifier {
  constructor(
    private config: Config,
    private store: Store,
    private send: MailSender = createMailSender(config),
  ) {}

  async notify(
    recipient: string,
    subject: string,
    body: string,
    requestKey?: string,
  ) {
    await this.store.insert("notifications", {
      key: "0x" + randomBytes(32).toString("hex"),
      deploymentId: this.config.manifest.deploymentId,
      recipient,
      subject,
      body,
      ...(requestKey ? { requestKey } : {}),
      read: false,
      createdAt: new Date(),
    });
    try {
      await this.send({ to: recipient, subject, text: body });
    } catch {
      console.error("EMAIL_DELIVERY_FAILED");
    }
  }

  /** Sign-in codes are emailed only, never stored as notifications. */
  async sendCode(email: string, code: string) {
    await this.send({
      to: email,
      subject: "Your CertiVerify sign-in code",
      text: `Your one-time sign-in code is ${code}. It expires in ${Math.round(
        this.config.OTP_TTL_SECONDS / 60,
      )} minutes. If you did not request it, ignore this email.`,
    });
  }

  async list(recipient: string) {
    return this.store.list(
      "notifications",
      { deploymentId: this.config.manifest.deploymentId, recipient },
      { createdAt: -1, key: 1 },
      50,
    );
  }

  async markRead(recipient: string) {
    const unread = await this.store.list(
      "notifications",
      {
        deploymentId: this.config.manifest.deploymentId,
        recipient,
        read: false,
      },
      { createdAt: -1, key: 1 },
      200,
    );
    for (const n of unread)
      await this.store.update("notifications", { key: n.key }, { read: true });
  }
}
