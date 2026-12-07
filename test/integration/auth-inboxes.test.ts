import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { useFakeApis } from '../helpers/fake';
import { Client, setupInstance } from '../helpers/client';

async function mailboxId(address: string): Promise<number> {
  const row = await env.DB.prepare('SELECT id FROM mailboxes WHERE address = ?').bind(address).first<{ id: number }>();
  if (!row) throw new Error(`no mailbox for ${address}`);
  return row.id;
}

describe('sign-in inbox list', () => {
  beforeEach(() => {
    useFakeApis();
  });

  it('lists every person with all their addresses, without a session', async () => {
    const admin = new Client();
    const { domainId } = await setupInstance(admin);
    const ownerBox = await mailboxId('admin@example.com');
    await admin.post(`/api/admin/mailboxes/${ownerBox}/aliases`, { localPart: 'ops', domainId });

    // A fresh client has no cookies: the sign-in page needs this before anyone can authenticate.
    const anonymous = new Client();
    const people = await anonymous.get('/api/auth/inboxes');

    expect(people).toEqual([
      { name: 'Admin Person', email: 'admin@example.com', addresses: ['admin@example.com', 'ops@example.com'] },
    ]);
  });

  it('exposes no roles, password data or message counts', async () => {
    const admin = new Client();
    await setupInstance(admin);

    const people = await new Client().get('/api/auth/inboxes');

    expect(Object.keys(people[0]).sort()).toEqual(['addresses', 'email', 'name']);
    expect(JSON.stringify(people)).not.toMatch(/password|owner|member/i);
  });

  it('drops people whose account is disabled and is unavailable before setup', async () => {
    // Setup gate: nothing leaks before the instance is claimed.
    expect(await new Client().status('GET', '/api/auth/inboxes')).toBe(409);

    const admin = new Client();
    await setupInstance(admin);
    await env.DB.prepare("UPDATE users SET status = 'disabled' WHERE email = 'admin@example.com'").run();

    expect(await new Client().get('/api/auth/inboxes')).toEqual([]);
  });
});
