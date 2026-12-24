"use client";

import { useCallback, useEffect, useState } from "react";
import { Coins, Loader2, Plus, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface CreditTransaction {
  id: string;
  amount: number;
  balance_after: number;
  kind: string;
  note: string | null;
  created_at: string;
}

interface CreditsState {
  balance: number;
  minRequired: number;
  costPerTemplate: number;
  canTopUp: boolean;
  transactions: CreditTransaction[];
}

export function CreditsBadge() {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<CreditsState | null>(null);
  const [amount, setAmount] = useState("500");
  const [submitting, setSubmitting] = useState(false);

  const loadCredits = useCallback(async () => {
    try {
      const res = await fetch("/api/credits");
      if (!res.ok) return;
      const json = (await res.json()) as CreditsState;
      setState(json);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void loadCredits();
  }, [loadCredits]);

  useEffect(() => {
    if (open) void loadCredits();
  }, [open, loadCredits]);

  async function handleTopUp() {
    const parsed = Number(amount);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      toast.error("Enter a valid positive credit amount.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parsed,
          note: `Purchased ${parsed} template credits`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || "Failed to add credits.");
        return;
      }
      toast.success(`Added ${parsed} credits!`);
      await loadCredits();
    } finally {
      setSubmitting(false);
    }
  }

  const balance = state?.balance ?? null;
  const minRequired = state?.minRequired ?? 100;
  const isLow = balance !== null && balance < minRequired;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Template Credits"
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
          isLow
            ? "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
            : "border-border bg-card text-foreground hover:bg-muted",
        )}
      >
        <Coins className={cn("h-3.5 w-3.5", isLow ? "text-amber-400" : "text-primary")} />
        <span>
          {balance === null ? "…" : balance.toLocaleString()} credits
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md bg-popover border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-popover-foreground">
              <Coins className="h-4 w-4 text-primary" />
              Template Credits
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              1 credit is deducted per template message sent. A minimum balance
              of {minRequired} credits is required to send templates.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/50 p-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Available Balance
                </div>
                <div
                  className={cn(
                    "mt-0.5 text-2xl font-semibold tabular-nums",
                    isLow ? "text-amber-400" : "text-foreground",
                  )}
                >
                  {(balance ?? 0).toLocaleString()}
                </div>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                <div>Min required: {minRequired}</div>
                <div>Cost: 1 / template</div>
              </div>
            </div>

            {isLow && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Your balance is below {minRequired} credits. Template sending
                  (Inbox, Broadcasts, Automations, and Flows) is paused until you
                  purchase credits.
                </span>
              </div>
            )}

            {state?.canTopUp ? (
              <div className="space-y-2 rounded-lg border border-border bg-card/50 p-3">
                <div className="text-xs font-medium text-foreground">
                  Purchase / Top-up Credits
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[100, 500, 1000, 5000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmount(String(preset))}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                        amount === String(preset)
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-muted text-muted-foreground hover:text-foreground",
                      )}
                    >
                      +{preset.toLocaleString()}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    type="number"
                    min={1}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="h-9 bg-muted text-sm"
                  />
                  <Button
                    type="button"
                    onClick={() => void handleTopUp()}
                    disabled={submitting}
                    className="shrink-0 bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    Add Credits
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Contact your account owner or admin to purchase more credits.
              </p>
            )}

            {state && state.transactions.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Recent Activity
                </div>
                <div className="max-h-40 divide-y divide-border overflow-y-auto rounded-md border border-border text-xs">
                  {state.transactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <span className="truncate text-muted-foreground">
                        {tx.note || tx.kind}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 font-mono font-medium",
                          tx.amount > 0 ? "text-emerald-400" : "text-foreground",
                        )}
                      >
                        {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

