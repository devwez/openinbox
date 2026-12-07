import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useMailboxes } from './data';
import { useSignOut } from '../../lib/session';
import { errorText } from '../../lib/api';
import { cn } from '../../lib/utils';
import { AuthLayout } from '../auth/AuthLayout';
import { Button } from '../../components/ui/button';
import { Alert, Avatar } from '../../components/ui/misc';

export function InboxChooserPage() {
  const mailboxes = useMailboxes();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const boxes = mailboxes.data ?? [];

  return (
    <AuthLayout
      title="Choose an inbox"
      subtitle="Select whose email you want to view."
      wide={boxes.length > 1}
      footer={
        <button type="button" disabled={signingOut} className="hover:text-fg disabled:opacity-60" onClick={async () => {
          setError('');
          setSigningOut(true);
          try { await signOut(); }
          catch (e) { setError(errorText(e)); setSigningOut(false); }
        }}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      }
    >
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      {mailboxes.isLoading ? (
        <p role="status" className="py-6 text-center text-sm text-muted">Loading inboxes…</p>
      ) : mailboxes.isError ? (
        <div className="space-y-4">
          <Alert tone="danger">Could not load inboxes: {errorText(mailboxes.error)}</Alert>
          <Button onClick={() => mailboxes.refetch()} loading={mailboxes.isFetching}>Try again</Button>
        </div>
      ) : boxes.length ? (
        <div className={cn('divide-y divide-border', boxes.length > 1 && 'sm:grid sm:grid-cols-2 sm:divide-x sm:divide-y-0')}>
          {boxes.map((box) => {
            const name = box.displayName || box.address;
            return (
              <section key={box.id} aria-labelledby={`inbox-person-${box.id}`} className={cn('py-5 first:pt-0 last:pb-0', boxes.length > 1 && 'sm:px-5 sm:py-0 sm:first:pl-0 sm:last:pr-0')}>
                <div className="mb-4 flex items-center gap-3">
                  <Avatar name={name} address={box.address} size={40} />
                  <div className="min-w-0">
                    <h2 id={`inbox-person-${box.id}`} className="truncate text-base font-semibold">{name}</h2>
                    <p className="mt-0.5 text-xs text-muted">{box.addresses.length} email address{box.addresses.length === 1 ? '' : 'es'}</p>
                  </div>
                </div>
                <ul className="mb-5 space-y-2 text-[13px] text-muted">
                  {box.addresses.map((a) => <li key={a.id} className="break-all">{a.address}</li>)}
                </ul>
                <Button variant="primary" size="lg" className="w-full justify-center" aria-label={`View all aliases for ${name}`} onClick={() => navigate(`/mail/${box.id}/inbox`)}>
                  View all aliases <ArrowRight className="h-4 w-4" />
                </Button>
              </section>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted">No inboxes are available for this account. Ask an admin to give you access.</p>
      )}
    </AuthLayout>
  );
}
