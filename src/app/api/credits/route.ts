import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { MIN_TEMPLATE_CREDITS, TEMPLATE_CREDIT_COST } from '@/lib/credits';

export async function GET() {
  try {
    const { supabase, accountId, role } = await requireRole('viewer');

    const [{ data: account, error: accErr }, { data: txns, error: txErr }] =
      await Promise.all([
        supabase
          .from('accounts')
          .select('message_credits')
          .eq('id', accountId)
          .maybeSingle(),
        supabase
          .from('credit_transactions')
          .select('id, amount, balance_after, kind, note, created_at')
          .eq('account_id', accountId)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

    if (accErr) throw accErr;
    if (txErr) throw txErr;

    const balance = Number(
      (account as { message_credits?: number } | null)?.message_credits ?? 0,
    );

    return NextResponse.json({
      balance,
      minRequired: MIN_TEMPLATE_CREDITS,
      costPerTemplate: TEMPLATE_CREDIT_COST,
      canTopUp: role === 'owner' || role === 'admin',
      transactions: txns ?? [],
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin');
    const body = (await request.json().catch(() => ({}))) as {
      amount?: unknown;
      note?: unknown;
    };
    const amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount <= 0 || amount > 1_000_000) {
      return NextResponse.json(
        { error: 'Amount must be a positive integer (up to 1,000,000).' },
        { status: 400 },
      );
    }
    const note =
      typeof body.note === 'string' && body.note.trim()
        ? body.note.trim().slice(0, 200)
        : 'Admin credit top-up';

    const { data: newBalance, error } = await supabaseAdmin().rpc(
      'add_account_credits',
      {
        p_account_id: accountId,
        p_user_id: userId,
        p_amount: amount,
        p_kind: 'admin_topup',
        p_note: note,
      },
    );

    if (error) throw error;

    return NextResponse.json({
      balance: Number(newBalance ?? 0),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

