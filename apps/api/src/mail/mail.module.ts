import { Module } from '@nestjs/common';
import { MailListener } from './mail.listener';
import { MailTransport } from './mail.transport';

/**
 * Optional e-mails (spec 6.3, US-MAIL-01), inactive unless `MAIL_ENABLED=true`. It only listens to
 * domain events; no other module calls it.
 */
@Module({ providers: [MailTransport, MailListener] })
export class MailModule {}
