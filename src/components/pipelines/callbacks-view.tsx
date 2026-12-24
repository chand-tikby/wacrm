"use client";

import Link from "next/link";
import type { Deal, PipelineStage } from "@/types";
import { Calendar, MessageSquare, Pencil, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface CallbacksViewProps {
  stages: PipelineStage[];
  deals: Deal[];
  onDealMoved: (dealId: string, newStageId: string) => void;
  onEditDeal: (deal: Deal) => void;
}

function getLocalTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function CallbacksView({
  stages,
  deals,
  onDealMoved,
  onEditDeal,
}: CallbacksViewProps) {
  const todayStr = getLocalTodayStr();
  const sortedStages = [...stages].sort((a, b) => a.position - b.position);
  const stageMap = new Map(sortedStages.map((s) => [s.id, s]));

  // Put open deals with callback dates or notes first, sorted by earliest date.
  const sortedDeals = [...deals].sort((a, b) => {
    const aOpen = a.status !== "won" && a.status !== "lost" ? 0 : 1;
    const bOpen = b.status !== "won" && b.status !== "lost" ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;

    const aDate = a.expected_close_date?.slice(0, 10) ?? "9999-99-99";
    const bDate = b.expected_close_date?.slice(0, 10) ?? "9999-99-99";
    if (aDate !== bDate) return aDate.localeCompare(bDate);

    return b.created_at.localeCompare(a.created_at);
  });

  if (sortedDeals.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card/40 py-14 text-center text-sm text-muted-foreground">
        No scheduled callbacks or bookings match this filter.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border bg-muted/40 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          <tr>
            <th className="px-4 py-3">Contact</th>
            <th className="px-4 py-3">Deal &amp; Slot / Notes</th>
            <th className="px-4 py-3">Stage</th>
            <th className="px-4 py-3">Callback Date</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {sortedDeals.map((deal) => {
            const stage = stageMap.get(deal.stage_id);
            const dateStr = deal.expected_close_date?.slice(0, 10) ?? null;
            const isOverdue =
              dateStr !== null &&
              dateStr < todayStr &&
              deal.status !== "won" &&
              deal.status !== "lost";
            const isDueToday =
              dateStr !== null &&
              dateStr === todayStr &&
              deal.status !== "won" &&
              deal.status !== "lost";

            const phone = deal.contact?.phone ?? "";
            const chatHref = deal.conversation_id
              ? `/inbox?c=${deal.conversation_id}`
              : deal.contact_id
                ? `/inbox?contact=${deal.contact_id}`
                : null;

            return (
              <tr key={deal.id} className="hover:bg-muted/30">
                <td className="px-4 py-3 align-top">
                  <div className="font-medium text-foreground">
                    {deal.contact?.name || "Unnamed contact"}
                  </div>
                  {phone && (
                    <div className="text-xs text-muted-foreground">{phone}</div>
                  )}
                </td>

                <td className="px-4 py-3 align-top">
                  <div className="font-medium text-foreground">{deal.title}</div>
                  {deal.notes ? (
                    <div className="mt-0.5 max-w-md text-xs text-muted-foreground whitespace-pre-wrap">
                      {deal.notes}
                    </div>
                  ) : (
                    <div className="mt-0.5 text-xs text-muted-foreground/60">
                      No slot notes
                    </div>
                  )}
                </td>

                <td className="px-4 py-3 align-top">
                  <Select
                    value={deal.stage_id}
                    onValueChange={(newStageId) => {
                      if (newStageId && newStageId !== deal.stage_id) {
                        onDealMoved(deal.id, newStageId);
                      }
                    }}
                  >
                    <SelectTrigger className="h-8 w-44 bg-muted text-xs">
                      <SelectValue>
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor: stage?.color ?? "#94a3b8",
                            }}
                          />
                          <span className="truncate">
                            {stage?.name ?? "Stage"}
                          </span>
                        </span>
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {sortedStages.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>

                <td className="px-4 py-3 align-top">
                  {dateStr ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-xs text-foreground">
                        <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                        {dateStr}
                      </span>
                      {isDueToday && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                          Due today
                        </span>
                      )}
                      {isOverdue && (
                        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-400">
                          Overdue
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground/60">—</span>
                  )}
                </td>

                <td className="px-4 py-3 align-top text-right">
                  <div className="inline-flex items-center gap-1.5">
                    {phone && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        render={<a href={`tel:${phone}`} />}
                      >
                        <Phone className="mr-1 h-3 w-3" />
                        Call
                      </Button>
                    )}
                    {chatHref && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        render={<Link href={chatHref} />}
                      >
                        <MessageSquare className="mr-1 h-3 w-3" />
                        Open
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => onEditDeal(deal)}
                      aria-label="Edit deal"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

