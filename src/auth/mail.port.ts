import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { Email, passwordResetEmail, resetLink, verificationEmail, verifyLink } from './email-templates';

/** Outbound email port. Auth only depends on this; Phase 9 (notifications) can reuse the same transport. */
export abstract class MailPort {
  abstract sendEmailVerification(to: string, token: string): Promise<void>;
  abstract sendPasswordReset(to: string, token: string): Promise<void>;
}

/** Real delivery when SMTP_URL is set; otherwise logs the link (dev only, never in production). */
@Injectable()
export class MailService extends MailPort {
  private readonly log = new Logger('Mail');
  private readonly transport?: Transporter;
  private readonly base: string;
  private readonly from: string;

  constructor(config: ConfigService) {
    super();
    this.base = config.getOrThrow<string>('APP_BASE_URL');
    this.from = config.getOrThrow<string>('MAIL_FROM');
    const url = config.get<string>('SMTP_URL');
    if (url) this.transport = createTransport(url);
  }

  sendEmailVerification(to: string, token: string): Promise<void> {
    return this.deliver(to, verificationEmail(this.base, token), verifyLink(this.base, token));
  }
  sendPasswordReset(to: string, token: string): Promise<void> {
    return this.deliver(to, passwordResetEmail(this.base, token), resetLink(this.base, token));
  }

  /** Never throws into the request: a mail outage must not turn register/forgot-password into a 500 (or leak existence). */
  private async deliver(to: string, mail: Email, link: string): Promise<void> {
    if (!this.transport) {
      if (process.env.NODE_ENV === 'production') this.log.error(`SMTP not configured; email "${mail.subject}" NOT sent`);
      else this.log.log(`[dev mail] ${mail.subject} -> ${to}: ${link}`);
      return;
    }
    try {
      await this.transport.sendMail({ from: this.from, to, subject: mail.subject, text: mail.text, html: mail.html });
    } catch (e) {
      this.log.error(`Failed to send "${mail.subject}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
