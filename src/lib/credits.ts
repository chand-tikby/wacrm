import { supabaseAdmin } from '@/lib/flows/admin-client';

export const MIN_TEMPLATE_CREDITS = 100;
export const TEMPLATE_CREDIT_COST = 1;

export class InsufficientCreditsError extends Error {
  readonly balance: number;
  readonly required: number;

  constructor(balance: number, required = MIN_TEMPLATE_CREDITS) {
    super(
      `Insufficient credits (${balance} available). At least ${required} credits are required to send templates — please purchase credits.`,
    );
    this.name = 'InsufficientCreditsError';
    this.balance = balance;
    this.required = required;
  }
}

function shouldSkipCreditCheck(): boolean {
  return (
    process.env.VITEST === 'true' ||
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function getAccountCredits(accountId: string): Promise<number> {
  if (shouldSkipCreditCheck()) return MIN_TEMPLATE_CREDITS;
  const db = supabaseAdmin();
  const { data, error } = await db
    .from('accounts')
    .select('message_credits')
    .eq('id', accountId)
    .maybeSingle();
  if (error) {
    throw new Error(`Failed to load account credits: ${error.message}`);
  }
  return Number((data as { message_credits?: number } | null)?.message_credits ?? 0);
}

export async function assertTemplateCredits(accountId: string): Promise<void> {
  if (shouldSkipCreditCheck()) return;
  const balance = await getAccountCredits(accountId);
  if (balance < MIN_TEMPLATE_CREDITS) {
    throw new InsufficientCreditsError(balance, MIN_TEMPLATE_CREDITS);
  }
}

export async function deductTemplateCredit(
  accountId: string,
  templateName: string,
): Promise<number> {
  if (shouldSkipCreditCheck()) return MIN_TEMPLATE_CREDITS;
  const db = supabaseAdmin();
  const { data, error } = await db.rpc('deduct_template_credit', {
    p_account_id: accountId,
    p_cost: TEMPLATE_CREDIT_COST,
    p_min_balance: MIN_TEMPLATE_CREDITS,
    p_note: `Template sent: ${templateName}`,
  });

  if (error) {
    throw new Error(`Failed to deduct template credit: ${error.message}`);
  }

  const row = Array.isArray(data)
    ? (data[0] as { allowed: boolean; balance: number } | undefined)
    : (data as { allowed: boolean; balance: number } | null);

  if (row && !row.allowed) {
    throw new InsufficientCreditsError(row.balance, MIN_TEMPLATE_CREDITS);
  }
  return row?.balance ?? 0;
}

