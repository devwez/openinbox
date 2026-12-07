import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/web/App';
import type { Mailbox, Session } from '../../src/web/lib/types';

const boxes: Mailbox[] = [
  { id: 7, address: 'sam@example.com', displayName: 'Sam Owner', kind: 'personal', canSend: true, signature: '', state: 0, labels: [], unread: {}, addresses: [
    { id: 1, address: 'sam@example.com', isPrimary: true, displayName: null },
    { id: 2, address: 'sam@second.test', isPrimary: false, displayName: null },
  ] },
  { id: 8, address: 'bob@example.com', displayName: 'Bob Member', kind: 'personal', canSend: true, signature: '', state: 0, labels: [], unread: {}, addresses: [
    { id: 3, address: 'bob@example.com', isPrimary: true, displayName: null },
    { id: 4, address: 'bob@second.test', isPrimary: false, displayName: null },
  ] },
];

function render(access: Mailbox[] = boxes, userPatch: Partial<NonNullable<Session['user']>> = {}): string {
  const client = new QueryClient();
  client.setQueryData<Session>(['session'], {
    setupComplete: true, instanceName: 'OpenInbox', version: '1.0.0', storageMode: 'text', remoteImages: 'block',
    user: { id: 1, email: 'sam@example.com', name: 'Sam Owner', role: 'owner', mustChangePassword: false, totpEnabled: false, mfaPending: false, preferences: {}, ...userPatch },
  });
  client.setQueryData(['mailboxes'], access);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(MemoryRouter, { initialEntries: ['/choose-inbox'] }, createElement(App)),
  ));
  client.clear();
  return html;
}

describe('authenticated inbox chooser', () => {
  it('offers every permitted person with all their aliases together', () => {
    const html = render();
    expect(html).toContain('Choose an inbox');
    expect(html).toContain('View all aliases for Sam Owner');
    expect(html).toContain('View all aliases for Bob Member');
    for (const box of boxes) for (const a of box.addresses) expect(html).toContain(a.address);
  });

  it('only offers mailbox groups this account may access', () => {
    const html = render([boxes[1]], { id: 2, email: 'bob@example.com', name: 'Bob Member', role: 'member' });
    expect(html).toContain('View all aliases for Bob Member');
    expect(html).not.toContain('sam@example.com');
    expect(html).not.toContain('View all aliases for Sam Owner');
  });

  it('requires the second factor before showing mailbox choices', () => {
    const html = render(boxes, { mfaPending: true });
    expect(html).toContain('Two-factor authentication');
    expect(html).not.toContain('Choose an inbox');
  });

  it('requires a temporary password to be changed before showing mailbox choices', () => {
    const html = render(boxes, { mustChangePassword: true });
    expect(html).toContain('Choose your password');
    expect(html).not.toContain('Choose an inbox');
  });
});
