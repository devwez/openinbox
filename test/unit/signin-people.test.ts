import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/web/App';
import type { Session } from '../../src/web/lib/types';

const people = [
  { name: 'Wilfred Mwiwa', email: 'wilfred@wezamo.com', addresses: ['wilfred@wezamo.com', 'wilfred@fielding.co.ke', 'wilfred@scratch.co.ke'] },
  { name: 'Mike', email: 'mike@wezamo.com', addresses: ['mike@wezamo.com', 'mike@fielding.co.ke', 'mike@scratch.co.ke'] },
];

function render(signInPeople: typeof people = people): string {
  const client = new QueryClient();
  client.setQueryData<Session>(['session'], {
    setupComplete: true, instanceName: 'OpenInbox', version: '1.0.0', storageMode: 'text', remoteImages: 'block', user: null,
  });
  client.setQueryData(['signin-people'], signInPeople);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(MemoryRouter, { initialEntries: ['/login'] }, createElement(App)),
  ));
  client.clear();
  return html;
}

describe('sign-in inbox list', () => {
  it('shows each owner with every one of their own addresses', () => {
    const html = render();
    expect(html).toContain('Choose an inbox');
    for (const person of people) {
      expect(html).toContain(person.name);
      for (const address of person.addresses) expect(html).toContain(address);
    }
    expect(html.match(/aria-pressed="false"/g) ?? []).toHaveLength(2);
  });

  it('keeps the email field usable when the list cannot be loaded', () => {
    const html = render([]);
    expect(html).not.toContain('Choose an inbox');
    expect(html).toContain('id="email"');
    expect(html).toContain('id="password"');
  });

  it('offers a single card without splitting the layout when only one person exists', () => {
    const html = render([people[1]]);
    expect(html).toContain('Sign in to OpenInbox');
    expect(html).toContain('mike@fielding.co.ke');
    expect(html).not.toContain('wilfred@wezamo.com');
    expect(html).not.toContain('sm:grid-cols-2');
  });
});
