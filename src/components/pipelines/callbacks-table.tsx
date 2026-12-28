"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Deal, Pipeline, PipelineStage } from "@/types";
import { Calendar, MessageSquare, Pencil, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface CallbacksTableProps {
  deals: Deal[];
  stages: PipelineStage[];
  pipelines?: Pipeline[];
  onEditDeal: (deal: Deal) => void;
}

type CallbackFilter = "all" | "today" | "overdue" | "upcoming";

function localTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function CallbacksTable({
  deals,
  stages,
  pipelines = [],
  onEditDeal,
}: CallbacksTableProps) {
  const { canEditSettings } = useAuth();
  const canEditDeals = useCan("send-messages");
  const [filter, setFilter] = useState<CallbackFilter>("all");
  const [pipelineFilter, setPipelineFilter] = useState<string>("all");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all");
  const todayStr = localTodayStr();

  const stageById = useMemo(
    () => new Map(stages.map((s) => [s.id, s])),
    [stages],
  );

  const pipelineById = useMemo(
    () => new Map(pipelines.map((p) => [p.id, p])),
    [pipelines],
  );

  const assigneeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of deals) {
      if (d.assigned_to && d.assignee?.full_name) {
        map.set(d.assigned_to, d.assignee.full_name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [deals]);

  const openDeals = useMemo(() => {
    const active = deals.filter((d) => {
      if (d.status === "won" || d.status === "lost") return false;
      if (pipelineFilter !== "all" && d.pipeline_id !== pipelineFilter) {
        return false;
      }
      if (assigneeFilter === "unassigned" && d.assigned_to) return false;
      if (
        assigneeFilter !== "all" &&
        assigneeFilter !== "unassigned" &&
        d.assigned_to !== assigneeFilter
      ) {
        return false;
      }
      return true;
    });
    // Sort: deals with expected_close_date first (earliest first), then by created_at desc
    return [...active].sort((a, b) => {
      const da = a.expected_close_date?.slice(0, 10) ?? "9999-12-31";
      const db = b.expected_close_date?.slice(0, 10) ?? "9999-12-31";
      if (da !== db) return da.localeCompare(db);
      return b.created_at.localeCompare(a.created_at);
    });
  }, [deals, pipelineFilter, assigneeFilter]);

  const counts = useMemo(() => {
    let today = 0;
    let overdue = 0;
    let upcoming = 0;
    for (const d of openDeals) {
      const dateStr = d.expected_close_date?.slice(0, 10);
      if (!dateStr) continue;
      if (dateStr === todayStr) today += 1;
      else if (dateStr < todayStr) overdue += 1;
      else upcoming += 1;
    }
    return { all: openDeals.length, today, overdue, upcoming };
  }, [openDeals, todayStr]);

  const filtered = useMemo(() => {
    if (filter === "all") return openDeals;
    return openDeals.filter((d) => {
      const dateStr = d.expected_close_date?.slice(0, 10);
      if (!dateStr) return false;
      if (filter === "today") return dateStr === todayStr;
      if (filter === "overdue") return dateStr < todayStr;
      return dateStr > todayStr;
    });
  }, [openDeals, filter, todayStr]);

  const pills: Array<{ id: CallbackFilter; label: string; count: number }> = [
    { id: "all", label: "All Open", count: counts.all },
    { id: "today", label: "Due Today", count: counts.today },
    { id: "overdue", label: "Overdue", count: counts.overdue },
    { id: "upcoming", label: "Upcoming", count: counts.upcoming },
  ];

  const showPipelineColumn = pipelines.length > 1 && pipelineFilter === "all";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {pills.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setFilter(p.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                filter === p.id
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <span>{p.label}</span>
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px]">
                {p.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEditSettings && (
            <Select
              value={assigneeFilter}
              onValueChange={(v) => setAssigneeFilter(v ?? "all")}
            >
              <SelectTrigger className="h-8 w-44 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Assignees</SelectItem>
                <SelectItem value="unassigned">Unassigned</SelectItem>
                {assigneeOptions.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {pipelines.length > 1 && (
            <Select value={pipelineFilter} onValueChange={(v) => setPipelineFilter(v ?? "all")}>
              <SelectTrigger className="h-8 w-48 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Follow ups</SelectItem>
                {pipelines.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-14 text-center">
          <Calendar className="h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium text-foreground">
            No scheduled callbacks in this filter
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Follow ups created by your booking Flow or added with a due date will appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card/60">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Contact</th>
                {showPipelineColumn && (
                  <th className="px-4 py-3 font-medium">Follow up</th>
                )}
                <th className="px-4 py-3 font-medium">Stage</th>
                <th className="px-4 py-3 font-medium">Booked Slot / Notes</th>
                {canEditSettings && (
                  <th className="px-4 py-3 font-medium">Assigned To</th>
                )}
                <th className="px-4 py-3 font-medium">Callback Date</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filtered.map((deal) => {
                const stage = stageById.get(deal.stage_id);
                const pipeline = pipelineById.get(deal.pipeline_id);
                const phone = deal.contact?.phone ?? "";
                const contactName = deal.contact?.name || phone || deal.title;
                const dateStr = deal.expected_close_date?.slice(0, 10) ?? null;
                const isToday = dateStr === todayStr;
                const isOverdue = Boolean(dateStr && dateStr < todayStr);
                const chatHref = deal.conversation_id
                  ? `/inbox?c=${deal.conversation_id}`
                  : "/inbox";

                return (
                  <tr key={deal.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">
                        {contactName}
                      </div>
                      {phone && (
                        <div className="text-xs text-muted-foreground">
                          {phone}
                        </div>
                      )}
                    </td>
                    {showPipelineColumn && (
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {pipeline?.name ?? "-"}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      {stage ? (
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium text-foreground"
                          style={{
                            backgroundColor: `${stage.color}22`,
                            border: `1px solid ${stage.color}55`,
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: stage.color }}
                          />
                          {stage.name}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-xs text-foreground">
                      {deal.notes ? (
                        <div>
                          <div className="line-clamp-2">{deal.notes}</div>
                          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {deal.title}
                          </div>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">
                          {deal.title}
                        </span>
                      )}
                    </td>
                    {canEditSettings && (
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {deal.assignee?.full_name ?? "Unassigned"}
                      </td>
                    )}
                    <td className="px-4 py-3 text-xs">
                      {dateStr ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                            isOverdue
                              ? "bg-red-500/15 text-red-400"
                              : isToday
                                ? "bg-amber-500/15 text-amber-400"
                                : "bg-muted text-muted-foreground"
                          }`}
                        >
                          <Calendar className="h-3 w-3" />
                          {isToday
                            ? "Today"
                            : isOverdue
                              ? `Overdue (${dateStr})`
                              : dateStr}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Not set</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {phone && (
                          <a
                            href={`tel:${phone}`}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            <Phone className="h-3 w-3 text-emerald-400" />
                            Call
                          </a>
                        )}
                        <Link
                          href={chatHref}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-muted"
                        >
                          <MessageSquare className="h-3 w-3 text-primary" />
                          Chat
                        </Link>
                        {canEditDeals && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onEditDeal(deal)}
                            className="h-7 px-2 text-xs"
                            aria-label="Edit deal"
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
