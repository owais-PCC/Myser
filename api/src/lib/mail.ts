// Emails, sent by the Tezz Messaging Hub (ADR-050). Without its three settings, none are sent.
import type { Db } from '../db/client.ts';
import { eq } from 'drizzle-orm';
import { mailRecipients } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { nowIso, sha256 } from './util.ts';

const WORKSPACE = { workspace_id: 'myserly', name: 'Myserly', reply_to_email: 'support@tezztechgroup.com', daily_limits: { brevo: 200 }, default_channel: 'brevo', retention_days: 30 };
const WAIT_MS = 8_000;

export type Mail = { /** The same for a retry, so that it arrives once. */ key: string; to: string; askedBy: string; subject: string; lines: string[]; button?: { text: string; url: string }; after?: string };

export const canMail = (env: Env) => Boolean(env.HUB_URL && env.HUB_KEY && env.HUB_SIGNING_SECRET);

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Names come from people. One line, and nothing a mail app would turn into a link. */
const plain = (text: string) => text.replace(/\s+/g, ' ').replace(/(\S)\.(?=\S)/g, '$1. ').replace(/:\/\//g, ' ');

async function call(env: Env, method: string, path: string, body: unknown, key?: string): Promise<Response> {
  const raw = JSON.stringify(body);
  const at = String(Math.floor(Date.now() / 1000));
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.HUB_SIGNING_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode(`${at}.${method}.${path}.${raw}`));
  return fetch(`${env.HUB_URL!.replace(/\/+$/, '')}${path}`, {
    method, body: raw, signal: AbortSignal.timeout(WAIT_MS),
    headers: {
      authorization: `Bearer ${env.HUB_KEY}`, 'content-type': 'application/json', 'x-hub-timestamp': at,
      'x-hub-signature': `hmac-sha256=${[...new Uint8Array(signed)].map((b) => b.toString(16).padStart(2, '0')).join('')}`,
      ...(key && { 'idempotency-key': key }),
    },
  });
}

/** Hands an email to the hub. False if it can't be sent, for example to someone who opted out. Never throws. */
export async function sendMail(env: Env, db: Db, mail: Mail): Promise<boolean> {
  if (!canMail(env)) return false;
  try {
    const addressHash = await sha256(mail.to.toLowerCase());
    await db.insert(mailRecipients).values({ addressHash, firstAt: nowIso() }).onConflictDoNothing();
    const [recipient] = await db.select().from(mailRecipients).where(eq(mailRecipients.addressHash, addressHash));
    const lines = mail.lines.map(plain);
    const after = mail.after && plain(mail.after).replace(plain(mail.to), mail.to);
    const message = {
      workspace_id: WORKSPACE.workspace_id, channel: 'brevo', to: mail.to, subject: plain(mail.subject), document_type: 'invite',
      text: [...lines, mail.button && `${mail.button.text}: ${mail.button.url}`, after].filter(Boolean).join('\n\n'),
      html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#10231c;max-width:480px;margin:0 auto;padding:24px">
<p style="font-size:20px;font-weight:bold;color:#0b6b4f">Myserly</p>${lines.map((l) => `<p>${escape(l)}</p>`).join('')}
${mail.button ? `<p><a href="${escape(mail.button.url)}" style="display:inline-block;background:#0b6b4f;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:24px">${escape(mail.button.text)}</a></p>` : ''}
${after ? `<p style="font-size:13px;color:#5b6b64">${escape(after)}</p>` : ''}</div>`,
      opt_in: { method: 'invited_by_member', captured_by: mail.askedBy, consented_at: recipient!.firstAt },
    };
    let reply = await call(env, 'POST', '/v1/messages', message, mail.key);
    if (reply.status === 404) {
      // The first email ever: the hub doesn't know us yet.
      const made = await call(env, 'POST', '/v1/workspaces', WORKSPACE);
      if (!made.ok) throw new Error(`workspace: ${made.status} ${(await made.text()).slice(0, 300)}`);
      reply = await call(env, 'POST', '/v1/messages', message, mail.key);
    }
    if (!reply.ok) console.error('email refused', reply.status, ((await reply.json().catch(() => ({}))) as { error?: string }).error);
    return reply.ok;
  } catch (error) {
    console.error('email failed', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}
