type AuthResult<T> = { data: T; error: Error | null };

export async function ensureOrganizerSession<TSession>(
  auth: {
    getSession(): Promise<AuthResult<{ session: TSession | null }>>;
    signInAnonymously(): Promise<AuthResult<{ session: TSession | null }>>;
  },
  allowAnonymous: boolean,
): Promise<TSession | null> {
  const current = await auth.getSession();
  if (current.error) throw current.error;
  if (current.data.session) return current.data.session;
  if (!allowAnonymous) return null;

  const created = await auth.signInAnonymously();
  if (created.error) throw created.error;
  if (!created.data.session) throw new Error('Anonymous organizer session was not created.');
  return created.data.session;
}

export async function ensureVerifiedOrganizerSession<TSession, TUser = unknown>(
  auth: {
    getSession(): Promise<AuthResult<{ session: TSession | null }>>;
    signInAnonymously(): Promise<AuthResult<{ session: TSession | null }>>;
    getUser(): Promise<AuthResult<{ user: TUser | null }>>;
  },
  allowAnonymous: boolean,
): Promise<TSession | null> {
  const session = await ensureOrganizerSession(auth, allowAnonymous);
  if (!session) return null;

  const verified = await auth.getUser();
  if (verified.error) throw verified.error;
  if (!verified.data.user) throw new Error("Organizer identity could not be verified.");
  return session;
}

const RECOVERY_EMAIL_CONFLICT = 'That email is already linked to an account. This anonymous plan cannot be transferred by email alone. Use an email that is not already registered to save recovery access.';
const RECOVERY_EMAIL_FAILURE = 'Unable to request email recovery. Check the address and try again.';

export async function requestOrganizerEmailRecovery(
  updateUser: (email: string, redirectTo: string) => Promise<{ error: unknown | null }>,
  email: string,
  redirectTo: string,
) {
  const normalizedEmail = email.trim();
  if (!normalizedEmail || !normalizedEmail.includes('@')) throw new Error(RECOVERY_EMAIL_FAILURE);
  const result = await updateUser(normalizedEmail, redirectTo);
  if (!result.error) return;

  const error = result.error as { code?: string; message?: string };
  const code = error.code?.toLowerCase() ?? '';
  const message = error.message?.toLowerCase() ?? '';
  if (['identity_exists', 'email_exists', 'user_exists'].includes(code)
    || /already registered|email.*already.*(use|exist|registered)|identity.*already.*exist/.test(message)) {
    throw new Error(RECOVERY_EMAIL_CONFLICT);
  }
  throw new Error(RECOVERY_EMAIL_FAILURE);
}
