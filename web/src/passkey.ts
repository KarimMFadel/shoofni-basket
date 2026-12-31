/**
 * The reviewer's second step: a passkey, kept by the phone or computer and used
 * with its own fingerprint, face or lock code. It only answers to this site's
 * address, so a copy of the sign-in page gets nothing.
 */
export class PasskeyProblem extends Error {
  constructor(readonly kind: 'unsupported' | 'stopped' | 'already_here') {
    super(kind);
  }
}

async function ask(work: () => Promise<Credential | null>): Promise<Record<string, unknown>> {
  // Chrome 129, Safari 18.4, Firefox 119.
  if (!window.PublicKeyCredential || !('parseCreationOptionsFromJSON' in PublicKeyCredential)) throw new PasskeyProblem('unsupported');
  try {
    const credential = (await work()) as PublicKeyCredential;
    return credential.toJSON() as unknown as Record<string, unknown>;
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'InvalidStateError') throw new PasskeyProblem('already_here');
    // The browser says the same for "closed the window", "took too long" and "no passkey here".
    if (name === 'NotAllowedError' || name === 'AbortError') throw new PasskeyProblem('stopped');
    throw error;
  }
}

export const createPasskey = (options: unknown) =>
  ask(() => navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options as PublicKeyCredentialCreationOptionsJSON) }));

export const askPasskey = (options: unknown) =>
  ask(() => navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options as PublicKeyCredentialRequestOptionsJSON) }));
