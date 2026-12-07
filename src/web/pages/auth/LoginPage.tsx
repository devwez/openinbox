import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { get, post, errorText } from '../../lib/api';
import { useRefreshSession, useSession } from '../../lib/session';
import { cn } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Field, Input, PasswordInput } from '../../components/ui/form';
import { Alert, Avatar } from '../../components/ui/misc';
import { AuthLayout } from './AuthLayout';

// The people who have inboxes on this instance, as published by the public /api/auth/inboxes route.
interface SignInPerson {
  name: string;
  email: string;
  addresses: string[];
}

export function LoginPage() {
  const { data: session } = useSession();
  const refresh = useRefreshSession();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Addresses from the public list are a shortcut, not a requirement: the email field still accepts
  // anyone else, and the list is hidden entirely if it cannot be fetched.
  const people = useQuery({
    queryKey: ['signin-people'],
    queryFn: () => get<SignInPerson[]>('/auth/inboxes'),
    staleTime: 60_000,
    retry: false,
  });
  const list = people.data ?? [];
  const picked = list.find((p) => p.email.toLowerCase() === email.trim().toLowerCase());

  useEffect(() => {
    if (picked) document.getElementById('password')?.focus();
  }, [picked]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/auth/login', { email, password });
      await refresh();
      navigate('/choose-inbox', { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title={`Sign in to ${session?.instanceName ?? 'OpenInbox'}`} footer={<Link to="/recover" className="hover:text-fg">Owner locked out?</Link>}>
      {list.length > 0 && (
        <div className="mb-6">
          <p className="mb-2.5 text-[13px] font-medium">Choose an inbox</p>
          <div className={cn('grid gap-2', list.length > 1 && 'sm:grid-cols-2')} role="group" aria-label="Choose an inbox">
            {list.map((person) => {
              const active = picked?.email === person.email;
              return (
                <button
                  key={person.email}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setEmail(person.email)}
                  className={cn(
                    'rounded-[10px] border px-3 py-2.5 text-left transition-colors',
                    active ? 'border-fg/40 bg-surface' : 'border-border hover:bg-surface',
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Avatar name={person.name} address={person.email} size={28} />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold">{person.name || person.email}</span>
                      <span className="block truncate text-[11px] text-muted">
                        {person.addresses.length} address{person.addresses.length === 1 ? '' : 'es'}
                      </span>
                    </span>
                  </span>
                  <span className="mt-2 block space-y-0.5">
                    {(person.addresses.length ? person.addresses : [person.email]).map((address) => (
                      <span key={address} className="block break-all text-[11px] text-muted">{address}</span>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Email" id="email">
          <Input id="email" type="email" autoComplete="username" autoFocus={list.length === 0} required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@yourdomain.com" />
        </Field>
        <Field label="Password" id="password">
          <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" className="w-full justify-center" size="lg" loading={busy}>
          {picked ? `Sign in as ${picked.name || picked.email}` : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  );
}
