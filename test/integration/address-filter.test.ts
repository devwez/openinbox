import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { useFakeApis } from '../helpers/fake';
import { Client, deliver, email, setupInstance } from '../helpers/client';

interface SeedMessage {
  address: string;
  subject: string;
  direction?: 'in' | 'out';
  draft?: boolean;
  scheduled?: boolean;
}

// Keep large pagination/search fixtures fast while exercising the real D1 queries and FTS triggers.
async function seed(mailboxId: number, messages: SeedMessage[]): Promise<void> {
  const now = Date.now();
  await env.DB.batch(
    messages.flatMap((message, i) => {
      const id = 1_000_000 + i;
      const at = now - i * 1000;
      const outbound = message.direction === 'out';
      const draft = message.draft || message.scheduled;
      return [
        env.DB.prepare(
          `INSERT INTO threads (id, mailbox_id, folder, subject, message_count, unread_count, draft_count, last_message_at, last_sent_at, updated_at)
           VALUES (?, ?, 'inbox', ?, ?, 1, ?, ?, ?, ?)`,
        ).bind(id, mailboxId, message.subject, draft ? 0 : 1, draft ? 1 : 0, at, outbound && !draft ? at : null, at),
        env.DB.prepare(
          `INSERT INTO messages (id, thread_id, mailbox_id, direction, status, from_addr, delivered_to, to_addrs, subject, sent_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id, id, mailboxId, outbound ? 'out' : 'in', message.scheduled ? 'scheduled' : draft ? 'draft' : outbound ? 'sent' : 'received',
          outbound ? message.address : 'sender@outside.test', outbound ? null : message.address,
          JSON.stringify([{ name: '', address: 'billing.team@example.com' }]), message.subject, at, at,
        ),
        env.DB.prepare('INSERT INTO message_bodies (message_id, subject, from_text, to_text, text) VALUES (?, ?, ?, ?, ?)')
          .bind(id, message.subject, outbound ? message.address : 'sender@outside.test', 'billing.team@example.com', 'needle'),
      ];
    }),
  );
}

describe('mail address views', () => {
  let admin: Client;
  let mailboxId: number;

  beforeEach(async () => {
    useFakeApis();
    admin = new Client();
    await setupInstance(admin);
    mailboxId = (await admin.get('/api/mailboxes'))[0].id;
  });

  it('matches the exact envelope alias case-insensitively and keeps the entire conversation', async () => {
    const boxes = await admin.get('/api/admin/mailboxes');
    for (const localPart of ['billing.team', 'billing-team']) {
      await admin.post(`/api/admin/mailboxes/${mailboxId}/aliases`, { localPart, domainId: boxes[0].domainId });
    }
    // The visible To header is deliberately different from the envelope (e.g. a Bcc delivery).
    await deliver(email({ subject: 'Selected conversation', messageId: 'alias-first@sender.test' }), { from: 'ann@sender.test', to: 'billing.team@example.com' });
    await deliver(email({ subject: 'Re: Selected conversation', messageId: 'alias-reply@sender.test', inReplyTo: 'alias-first@sender.test', body: 'continuationneedle' }), { from: 'ann@sender.test', to: 'admin@example.com' });
    await deliver(email({ subject: 'Different punctuation' }), { from: 'ann@sender.test', to: 'billing-team@example.com' });
    await deliver(email({ subject: 'Primary address only' }), { from: 'ann@sender.test', to: 'admin@example.com' });

    const filter = `mailbox=${mailboxId}&address=${encodeURIComponent('BILLING.TEAM@EXAMPLE.COM')}`;
    const page = await admin.get(`/api/threads?view=inbox&${filter}`);
    expect(page.threads.map((t: { subject: string }) => t.subject)).toEqual(['Selected conversation']);
    expect(page.threads[0].messageCount).toBe(2);
    expect((await admin.get(`/api/threads/${page.threads[0].id}`)).messages).toHaveLength(2);
    expect((await admin.get(`/api/search?q=continuationneedle&${filter}`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Selected conversation']);
    expect(await admin.get(`/api/threads/count?view=inbox&${filter}`)).toEqual({ count: 1, capped: false });
    expect((await admin.get(`/api/threads?view=inbox&mailbox=all&address=${encodeURIComponent("' OR 1=1 --")}`)).threads).toEqual([]);
  });

  it('filters before pagination and counts conversations rather than matching messages', async () => {
    await seed(mailboxId, Array.from({ length: 121 }, (_, i) => ({
      address: i % 2 === 0 ? 'billing.team@example.com' : 'admin@example.com',
      subject: `Conversation ${i}`,
    })));
    await env.DB.prepare(
      `INSERT INTO messages (id, thread_id, mailbox_id, direction, status, delivered_to, sent_at, created_at)
       VALUES (2000000, 1000000, ?, 'in', 'received', 'billing.team@example.com', ?, ?)`,
    ).bind(mailboxId, Date.now(), Date.now()).run();

    const filter = `mailbox=${mailboxId}&view=inbox&address=billing.team%40example.com`;
    const first = await admin.get(`/api/threads?${filter}`);
    expect(first.threads).toHaveLength(50);
    expect(first.threads[0].subject).toBe('Conversation 0');
    expect(first.threads[49].subject).toBe('Conversation 98');
    expect(first.nextCursor).toBeTruthy();
    const second = await admin.get(`/api/threads?${filter}&cursor=${first.nextCursor}`);
    expect(second.threads).toHaveLength(11);
    expect(second.threads[0].subject).toBe('Conversation 100');
    expect(second.threads[10].subject).toBe('Conversation 120');
    expect(second.nextCursor).toBeNull();
    expect(await admin.get(`/api/threads/count?${filter}`)).toEqual({ count: 61, capped: false });
  });

  it('uses the outgoing From address for sent mail and drafts, not their recipients', async () => {
    await seed(mailboxId, [
      { address: 'billing.team@example.com', subject: 'Alias sent', direction: 'out' },
      { address: 'admin@example.com', subject: 'Other sent', direction: 'out' },
      { address: 'billing.team@example.com', subject: 'Alias draft', direction: 'out', draft: true },
      { address: 'admin@example.com', subject: 'Other draft', direction: 'out', draft: true },
    ]);
    const filter = `mailbox=${mailboxId}&address=billing.team%40example.com`;
    expect((await admin.get(`/api/threads?view=sent&${filter}`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Alias sent']);
    expect((await admin.get(`/api/threads?view=drafts&${filter}`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Alias draft']);
    expect(await admin.get(`/api/threads/count?view=drafts&${filter}`)).toEqual({ count: 1, capped: false });
  });

  it('scopes both full-text candidates and structured searches before their limits', async () => {
    await seed(mailboxId, [
      ...Array.from({ length: 205 }, (_, i) => ({ address: 'admin@example.com', subject: `Other needle ${i}` })),
      { address: 'billing.team@example.com', subject: 'Selected needle' },
    ]);
    const filter = `mailbox=${mailboxId}&address=billing.team%40example.com`;
    expect((await admin.get(`/api/search?q=needle&${filter}`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Selected needle']);
    expect((await admin.get(`/api/search?q=is:unread&${filter}`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Selected needle']);
  });

  it('keeps address scope in label and assigned views', async () => {
    await seed(mailboxId, [
      { address: 'BiLliNg.TeAm@Example.com', subject: 'Selected conversation' },
      { address: 'admin@example.com', subject: 'Other conversation' },
    ]);
    const label = await admin.post(`/api/mailboxes/${mailboxId}/labels`, { name: 'Billing' });
    await env.DB.batch([
      env.DB.prepare('INSERT INTO thread_labels (thread_id, label_id) SELECT id, ? FROM threads').bind(label.id),
      env.DB.prepare("UPDATE threads SET assigned_to = (SELECT id FROM users WHERE email = 'admin@example.com')"),
    ]);
    const filter = `mailbox=${mailboxId}&address=billing.team%40example.com`;
    for (const view of [`label&label=${label.id}`, 'assigned']) {
      expect((await admin.get(`/api/threads?view=${view}&${filter}`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Selected conversation']);
      expect(await admin.get(`/api/threads/count?view=${view}&${filter}`)).toEqual({ count: 1, capped: false });
    }
  });

  it('scopes scheduled candidates before their limit', async () => {
    await seed(mailboxId, [
      ...Array.from({ length: 205 }, (_, i) => ({ address: 'admin@example.com', subject: `Other scheduled ${i}`, direction: 'out' as const, scheduled: true })),
      { address: 'billing.team@example.com', subject: 'Selected scheduled', direction: 'out', scheduled: true },
    ]);
    expect((await admin.get(`/api/threads?view=scheduled&mailbox=${mailboxId}&address=billing.team%40example.com`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Selected scheduled']);
  });

  it('fetches more than 100 matching search candidates while retaining label filters', async () => {
    await seed(mailboxId, Array.from({ length: 121 }, (_, i) => ({
      address: 'billing.team@example.com', subject: `Selected needle ${i}`,
    })));
    const label = await admin.post(`/api/mailboxes/${mailboxId}/labels`, { name: 'Billing' });
    await env.DB.prepare('INSERT INTO thread_labels (thread_id, label_id) VALUES (1000120, ?)').bind(label.id).run();
    const filter = `mailbox=${mailboxId}&address=billing.team%40example.com`;
    const page = await admin.get(`/api/search?q=needle&${filter}`);
    expect(page.threads).toHaveLength(50);
    expect(page.threads[0].subject).toBe('Selected needle 0');
    expect(page.threads[49].subject).toBe('Selected needle 49');
    expect((await admin.get(`/api/search?q=needle%20label%3ABilling&${filter}`)).threads.map((t: { subject: string }) => t.subject)).toEqual(['Selected needle 120']);
  });

  it('fetches more than 100 matching scheduled conversations in their global order', async () => {
    await seed(mailboxId, Array.from({ length: 121 }, (_, i) => ({
      address: 'billing.team@example.com', subject: `Selected scheduled ${i}`, direction: 'out', scheduled: true,
    })));
    const page = await admin.get(`/api/threads?view=scheduled&mailbox=${mailboxId}&address=billing.team%40example.com`);
    expect(page.threads).toHaveLength(50);
    expect(page.threads[0].subject).toBe('Selected scheduled 0');
    expect(page.threads[49].subject).toBe('Selected scheduled 49');
    expect(page.nextCursor).toBeTruthy();
  });

  it('never widens mailbox membership when an address is supplied', async () => {
    const boxes = await admin.get('/api/admin/mailboxes');
    const created = await admin.post('/api/admin/users', { name: 'Bob', role: 'member', newMailbox: { localPart: 'bob', domainId: boxes[0].domainId } });
    await seed(mailboxId, [{ address: 'admin@example.com', subject: 'Private needle' }]);
    const bob = new Client();
    await bob.init();
    await bob.post('/api/auth/login', { email: 'bob@example.com', password: created.password });
    await bob.post('/api/account/password', { next: 'bobs new password 1' });
    const filter = 'address=admin%40example.com';
    expect((await bob.get(`/api/threads?mailbox=all&${filter}`)).threads).toEqual([]);
    expect((await bob.get(`/api/search?q=needle&mailbox=all&${filter}`)).threads).toEqual([]);
    expect(await bob.get(`/api/threads/count?mailbox=all&${filter}`)).toEqual({ count: 0, capped: false });
    expect(await bob.status('GET', `/api/threads?mailbox=${mailboxId}&${filter}`)).toBe(404);
    expect(await bob.status('GET', `/api/search?q=needle&mailbox=${mailboxId}&${filter}`)).toBe(404);
  });
});
