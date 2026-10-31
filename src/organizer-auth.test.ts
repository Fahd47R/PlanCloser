import { describe, expect, it, vi } from 'vitest';
import { ensureOrganizerSession, ensureVerifiedOrganizerSession, requestOrganizerEmailRecovery } from './organizer-auth';

describe('anonymous organizer session', () => {
  it('keeps an existing organizer identity and does not create a second one', async () => {
    const session = { user: { id: 'existing' } };
    const auth = {
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      signInAnonymously: vi.fn(async () => ({ data: { session: null }, error: null })),
    };
    await expect(ensureOrganizerSession(auth, true)).resolves.toBe(session);
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('leaves login-required routes unauthenticated when no session exists', async () => {
    const auth = {
      getSession: async () => ({ data: { session: null }, error: null }),
      signInAnonymously: vi.fn(async () => ({ data: { session: { user: { id: 'unexpected' } } }, error: null })),
    };
    await expect(ensureOrganizerSession(auth, false)).resolves.toBeNull();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('creates an anonymous organizer only when the create route allows it', async () => {
    const session = { user: { id: 'anonymous' } };
    const auth = {
      getSession: async () => ({ data: { session: null }, error: null }),
      signInAnonymously: vi.fn(async () => ({ data: { session }, error: null })),
    };
    await expect(ensureOrganizerSession(auth, true)).resolves.toBe(session);
    expect(auth.signInAnonymously).toHaveBeenCalledOnce();
  });
});

describe('anonymous organizer email recovery', () => {
  it('trims the address and uses the supplied same-identity callback', async () => {
    const updateUser = vi.fn(async () => ({ error: null }));
    await requestOrganizerEmailRecovery(updateUser, '  person@example.com ', 'https://plans.example.test/app/plans/id');
    expect(updateUser).toHaveBeenCalledWith('person@example.com', 'https://plans.example.test/app/plans/id');
  });

  it('does not transfer an anonymous plan when the email belongs to another account', async () => {
    const updateUser = vi.fn(async () => ({ error: { code: 'identity_exists', message: 'User already registered' } }));
    await expect(requestOrganizerEmailRecovery(updateUser, 'person@example.com', 'https://plans.example.test/app'))
      .rejects.toThrow(/cannot be transferred by email alone/i);
    expect(updateUser).toHaveBeenCalledOnce();
  });

  it('does not expose provider error details for other email failures', async () => {
    const updateUser = async () => ({ error: { code: 'unexpected', message: 'internal provider detail' } });
    await expect(requestOrganizerEmailRecovery(updateUser, 'person@example.com', 'https://plans.example.test/app'))
      .rejects.toThrow('Unable to request email recovery. Check the address and try again.');
  });
});

describe('verified organizer access', () => {
  it('creates and verifies the anonymous identity before using organizer actions', async () => {
    const session = { access_token: 'session' };
    const auth = {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      signInAnonymously: vi.fn(async () => ({ data: { session }, error: null })),
      getUser: vi.fn(async () => ({ data: { user: { id: 'anonymous-owner' } }, error: null })),
    };

    await expect(ensureVerifiedOrganizerSession(auth, true)).resolves.toBe(session);
    expect(auth.signInAnonymously).toHaveBeenCalledOnce();
    expect(auth.getUser).toHaveBeenCalledOnce();
  });

  it('rejects a session that cannot be verified with the auth service', async () => {
    const auth = {
      getSession: async () => ({ data: { session: { access_token: 'session' } }, error: null }),
      signInAnonymously: vi.fn(async () => ({ data: { session: null }, error: null })),
      getUser: async () => ({ data: { user: null }, error: null }),
    };

    await expect(ensureVerifiedOrganizerSession(auth, true)).rejects.toThrow(/could not be verified/i);
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
});
