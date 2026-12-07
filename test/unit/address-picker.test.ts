import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { MailSidebar } from '../../src/web/pages/mail/MailSidebar';
import type { Mailbox } from '../../src/web/lib/types';

const box: Mailbox = {
  id: 7,
  address: 'admin@example.com',
  displayName: 'Admin',
  kind: 'personal',
  canSend: true,
  signature: '',
  state: 0,
  addresses: [
    { id: 1, address: 'admin@example.com', isPrimary: true, displayName: null },
    { id: 2, address: 'help@second.test', isPrimary: false, displayName: null },
  ],
  labels: [],
  unread: { inbox: 12 },
};

function sidebar(address = ''): string {
  const client = new QueryClient();
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(MemoryRouter, {}, createElement(MailSidebar, {
      mailboxes: [box], current: '7', view: 'inbox', address,
      onAddressChange: () => {}, onCompose: () => {},
    })),
  ));
  client.clear();
  return html;
}

describe('email address navigation', () => {
  it("offers every alias as a one-click switch, without other people's addresses", () => {
    const html = sidebar('help@second.test');
    expect(html).toContain('aria-label="Email address"');
    expect(html).toContain('Mail for');
    expect(html).toContain('All addresses');
    expect(html).toMatch(/aria-pressed="true"[^>]*title="help@second\.test"/);
    expect(html).toContain('title="admin@example.com"');
    expect(html).not.toContain('member@second.test');
    expect(html).not.toContain('<option');
  });

  it('keeps an alias while changing folders without presenting whole-mailbox unread totals', () => {
    const html = sidebar('help@second.test');
    expect(html).toContain('href="/mail/all/sent?address=help%40second.test"');
    expect(html).not.toContain('>12</span>');
  });
});
