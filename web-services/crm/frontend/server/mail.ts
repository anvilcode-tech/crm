// The mail "server": an array in the store. Every message is recorded, whether it was delivered or not.
// The mode simulates a mail server that does not work, to test what the app does about it.
import { bus, sleep, type Ctx } from './debug/bus'
import { nextId, store, type Mail } from './db/store'

export type MailMode = 'ok' | 'down' | 'timeout' | 'reject' | 'slow'
export const mailConfig: { mode: MailMode } = { mode: 'ok' }

export class MailError extends Error {
  constructor(
    public code: 'ECONNREFUSED' | 'ETIMEDOUT' | 'REJECTED',
    message: string,
  ) {
    super(message)
  }
}

export interface Outgoing {
  to: string
  subject: string
  text: string
  html: string
  template: string
  userId: string | null
}

export function createMailer(ctx: Ctx) {
  return {
    async send(m: Outgoing): Promise<Mail> {
      const t0 = performance.now()
      const base: Mail = { id: nextId('m'), from: 'AnvilCode CRM <no-reply@crm.test>', createdAt: Date.now(), status: 'delivered', ...m }
      const mode = mailConfig.mode
      const fail = (code: MailError['code'], msg: string) => {
        base.status = 'failed'
        base.error = `${code}: ${msg}`
        store.mails.push(base)
        bus.emit({ layer: 'mail', kind: 'send', name: `send ${m.template}`, node: `mail.${m.template}`, status: 'error', ...ctx, dur: Math.round(performance.now() - t0), data: { to: m.to, subject: m.subject, mode, error: base.error, mailId: base.id } })
        throw new MailError(code, msg)
      }
      if (mode === 'down') {
        await sleep(40)
        fail('ECONNREFUSED', 'connect ECONNREFUSED smtp.crm.test:587')
      }
      if (mode === 'timeout') {
        await sleep(2500)
        fail('ETIMEDOUT', 'SMTP connection timed out after 2500 ms')
      }
      if (mode === 'reject') {
        await sleep(60)
        fail('REJECTED', '550 5.1.1 Mailbox unavailable: recipient rejected')
      }
      await sleep(mode === 'slow' ? 1800 : 25)
      store.mails.push(base)
      bus.emit({ layer: 'mail', kind: 'send', name: `send ${m.template}`, node: `mail.${m.template}`, status: 'ok', ...ctx, dur: Math.round(performance.now() - t0), data: { to: m.to, subject: m.subject, mode, mailId: base.id } })
      return base
    },
  }
}

export type Mailer = ReturnType<typeof createMailer>
