import { z } from 'zod';

export const householdMemberInputSchema = z.strictObject({
  fullName: z.string().trim().min(1),
  username: z.string().trim().min(1),
  email: z.string().trim().pipe(z.email()),
  password: z.string().min(8).refine(value => value.trim().length > 0),
});

export type HouseholdMemberInput = z.infer<typeof householdMemberInputSchema>;
export type HouseholdMemberErrorCode = 'invalid' | 'forbidden' | 'scope' | 'duplicate' | 'unconfirmed' | 'unavailable';

const errorMessages = {
  invalid: 'Household member input is invalid.',
  forbidden: 'Administrator permission is required.',
  scope: 'The account or household changed.',
  duplicate: 'This account already exists.',
  unconfirmed: 'Account creation could not be confirmed.',
  unavailable: 'The household member service is unavailable.',
} satisfies Record<HouseholdMemberErrorCode, string>;

/** Only fixed messages may leave the account-creation boundary. */
export class HouseholdMemberError extends Error {
  constructor(readonly code: HouseholdMemberErrorCode) {
    super(errorMessages[code]);
    this.name = 'HouseholdMemberError';
  }
}

export function validateHouseholdMemberInput(input: HouseholdMemberInput) {
  return householdMemberInputSchema.safeParse(input);
}

interface SubmissionScope {
  isCurrent: () => boolean;
}

type SubmissionResult<T> = { status: 'saved'; value: T } | { status: 'busy' | 'stale' };

/** A synchronous lock prevents two taps from dispatching two account creations. */
export class HouseholdMemberSubmission {
  private pending = false;

  get busy() { return this.pending; }

  async run<T>(scope: SubmissionScope, create: () => Promise<T>): Promise<SubmissionResult<T>> {
    if (this.pending) return { status: 'busy' };
    if (!scope.isCurrent()) return { status: 'stale' };
    this.pending = true;
    try {
      const value = await create();
      return scope.isCurrent() ? { status: 'saved', value } : { status: 'stale' };
    } catch (error) {
      if (!scope.isCurrent()) return { status: 'stale' };
      throw error;
    } finally {
      this.pending = false;
    }
  }
}
