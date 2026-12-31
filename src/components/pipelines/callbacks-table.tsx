"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Deal, Pipeline, PipelineStage } from "@/types";
import { Calendar, Download, MessageSquare, Pencil, Phone, Search } from "lucide-react";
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

export interface TodayCallLogItem {
  id: string;
  contact_id: string;
  deal_id?: string | null;
  contact_name: string;
  contact_phone: string;
  conversation_id: string | null;
  author_name: string;
  note_text: string;
  created_at: string;
}

export type CallbackFilter = "all" | "today" | "overdue" | "upcoming" | "called_today";

export interface TeamMemberOption {
  id: string;
  label: string;
}

interface CallbacksTableProps {
  deals: Deal[];
  stages: PipelineStage[];
  pipelines?: Pipeline[];
  members?: TeamMemberOption[];
  todayCallLogs?: TodayCallLogItem[];
  callLogDate?: string;
  onCallLogDateChange?: (date: string) => void;
  initialFilter?: CallbackFilter;
  initialAssigneeFilter?: string;
  selectedPipelineId?: string;
  onEditDeal: (deal: Deal) => void;
  onStageChange?: (deal: Deal, newStageId: string) => void;
  onBulkAssign?: (dealIds: string[], assigneeIds: string[]) => Promise<void>;
}

function localTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function CallbacksTable({
  deals,
  stages,
  pipelines = [],
  members = [],
  todayCallLogs = [],
  callLogDate,
  onCallLogDateChange,
  initialFilter = "all",
  initialAssigneeFilter = "all",
  selectedPipelineId,
  onEditDeal,
  onStageChange,
  onBulkAssign,
}: CallbacksTableProps) {
  const { canEditSettings } = useAuth();
  const canEditDeals = useCan("send-messages");
  const [filter, setFilter] = useState<CallbackFilter>(initialFilter);
  const [pipelineFilter, setPipelineFilter] = useState<string>(
    selectedPipelineId || "all",
  );
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [assigneeFilter, setAssigneeFilter] = useState<string>(initialAssigneeFilter);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [page, setPage] = useState<number>(0);
  const [callLogPage, setCallLogPage] = useState<number>(0);

  useEffect(() => {
    if (selectedPipelineId) {
      setPipelineFilter(selectedPipelineId);
      setStageFilter("all");
      setPage(0);
    }
  }, [selectedPipelineId]);
  const [selectedDealIds, setSelectedDealIds] = useState<Set<string>>(new Set());
  const [bulkAssignTarget, setBulkAssignTarget] = useState<string>("split");
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const todayStr = localTodayStr();
  const canBulkAssign = Boolean(canEditSettings && onBulkAssign && filter !== "called_today");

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

  const stageNames = useMemo(() => {
    const set = new Set<string>();
    for (const s of stages) {
      if (pipelineFilter === "all" || s.pipeline_id === pipelineFilter) {
        set.add(s.name);
      }
    }
    return Array.from(set);
  }, [stages, pipelineFilter]);

  const stagesByPipeline = useMemo(() => {
    const map = new Map<string, PipelineStage[]>();
    for (const s of stages) {
      const list = map.get(s.pipeline_id) ?? [];
      list.push(s);
      map.set(s.pipeline_id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.position - b.position);
    }
    return map;
  }, [stages]);

  const openDeals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const active = deals.filter((d) => {
      if (d.status === "won" || d.status === "lost") return false;
      if (pipelineFilter !== "all" && d.pipeline_id !== pipelineFilter) {
        return false;
      }
      if (stageFilter !== "all") {
        const stName = stageById.get(d.stage_id)?.name ?? "";
        if (stName !== stageFilter) return false;
      }
      if (assigneeFilter === "unassigned" && d.assigned_to) return false;
      if (
        assigneeFilter !== "all" &&
        assigneeFilter !== "unassigned" &&
        d.assigned_to !== assigneeFilter
      ) {
        return false;
      }
      if (q) {
        const name = (d.contact?.name ?? "").toLowerCase();
        const phone = (d.contact?.phone ?? "").toLowerCase();
        const title = (d.title ?? "").toLowerCase();
        const notes = (d.notes ?? "").toLowerCase();
        if (
          !name.includes(q) &&
          !phone.includes(q) &&
          !title.includes(q) &&
          !notes.includes(q)
        ) {
          return false;
        }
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
  }, [deals, pipelineFilter, stageFilter, stageById, assigneeFilter, searchQuery]);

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

  const PAGE_SIZE = 25;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const paged = useMemo(
    () => filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE),
    [filtered, safePage],
  );

  const activeCallDate = callLogDate || todayStr;
  const isCallDateToday = activeCallDate === todayStr;

  const filteredCallLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return todayCallLogs;
    return todayCallLogs.filter(
      (log) =>
        log.contact_name.toLowerCase().includes(q) ||
        log.contact_phone.toLowerCase().includes(q) ||
        log.note_text.toLowerCase().includes(q) ||
        log.author_name.toLowerCase().includes(q),
    );
  }, [todayCallLogs, searchQuery]);

  const callLogTotalPages = Math.max(
    1,
    Math.ceil(filteredCallLogs.length / PAGE_SIZE),
  );
  const safeCallLogPage = Math.min(callLogPage, callLogTotalPages - 1);
  const pagedCallLogs = useMemo(
    () =>
      filteredCallLogs.slice(
        safeCallLogPage * PAGE_SIZE,
        safeCallLogPage * PAGE_SIZE + PAGE_SIZE,
      ),
    [filteredCallLogs, safeCallLogPage],
  );

  const uniqueCalledTodayCount = useMemo(() => {
    const set = new Set<string>();
    for (const log of filteredCallLogs) set.add(log.contact_id);
    return set.size;
  }, [filteredCallLogs]);

  const handleExportCsv = () => {
    if (!canEditSettings) return;
    const escapeCell = (v: string) =>
      /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    const download = (filename: string, headers: string[], rows: string[][]) => {
      const csv = [
        headers.map(escapeCell).join(","),
        ...rows.map((r) => r.map((c) => escapeCell(c ?? "")).join(",")),
      ].join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    };

    if (filter === "called_today") {
      const rows = filteredCallLogs.map((log) => {
        const linkedDeal = log.deal_id
          ? deals.find((d) => d.id === log.deal_id) ?? null
          : null;
        const linkedStage = linkedDeal
          ? stageById.get(linkedDeal.stage_id) ?? null
          : null;
        const linkedPipeline = linkedDeal
          ? pipelineById.get(linkedDeal.pipeline_id) ?? null
          : null;
        const cardLabel = linkedDeal
          ? `${linkedDeal.title}${linkedPipeline || linkedStage ? ` (${[linkedPipeline?.name, linkedStage?.name].filter(Boolean).join(" · ")})` : ""}`
          : "";
        const timeStr = new Date(log.created_at).toLocaleTimeString(
          undefined,
          { hour: "2-digit", minute: "2-digit" },
        );
        return [
          log.contact_name,
          log.contact_phone,
          cardLabel,
          log.note_text,
          log.author_name,
          timeStr,
        ];
      });
      download(
        `follow-up-calls-${activeCallDate}.csv`,
        ["Contact", "Phone", "Follow-up Card", "What was discussed", "Logged by", "Time"],
        rows,
      );
      return;
    }

    const rows = filtered.map((deal) => {
      const stage = stageById.get(deal.stage_id);
      const pipeline = pipelineById.get(deal.pipeline_id);
      const contactLabel = deal.contact?.name || deal.contact?.phone || deal.title;
      const phone = deal.contact?.phone ?? "";
      const assigneeName = deal.assignee?.full_name ?? "Unassigned";
      const dateStr = deal.expected_close_date?.slice(0, 10) ?? "";
      return [
        contactLabel,
        phone,
        pipeline?.name ?? "",
        stage?.name ?? "",
        deal.title,
        deal.notes ?? "",
        assigneeName,
        dateStr,
      ];
    });
    download(
      `follow-up-${filter}-${todayStr}.csv`,
      ["Contact", "Phone", "Follow up", "Stage", "Card Title", "Booked Slot / Notes", "Assigned To", "Callback Date"],
      rows,
    );
  };

  const pills: Array<{ id: CallbackFilter; label: string; count: number }> = [
    { id: "all", label: "All Open", count: counts.all },
    { id: "today", label: "Due Today", count: counts.today },
    { id: "overdue", label: "Overdue", count: counts.overdue },
    { id: "upcoming", label: "Upcoming", count: counts.upcoming },
    {
      id: "called_today",
      label: isCallDateToday ? "Called Today" : `Called (${activeCallDate})`,
      count: uniqueCalledTodayCount,
    },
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
              onClick={() => {
                setFilter(p.id);
                setPage(0);
              }}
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
          {filter === "called_today" && onCallLogDateChange && (
            <input
              type="date"
              aria-label="Filter calls by date"
              value={activeCallDate}
              max={todayStr}
              onChange={(e) => {
                if (e.target.value) onCallLogDateChange(e.target.value);
              }}
              className="h-8 rounded-md border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Search name or phone..."
              className="h-8 w-44 rounded-md border border-border bg-card pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <Select
            value={stageFilter}
            onValueChange={(v) => {
              setStageFilter(v ?? "all");
              setPage(0);
            }}
          >
            <SelectTrigger className="h-8 w-44 bg-card text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Stages</SelectItem>
              {stageNames.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canEditSettings && (
            <Select
              value={assigneeFilter}
              onValueChange={(v) => {
                setAssigneeFilter(v ?? "all");
                setPage(0);
              }}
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
          {canEditSettings && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={
                filter === "called_today"
                  ? filteredCallLogs.length === 0
                  : filtered.length === 0
              }
              className="h-8 border-border bg-card px-2.5 text-xs text-foreground hover:bg-muted"
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Export CSV
            </Button>
          )}
        </div>
      </div>

      {filter === "called_today" ? (
        filteredCallLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-14 text-center">
            <Phone className="h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium text-foreground">
              {isCallDateToday
                ? "No calls logged today yet"
                : `No calls logged on ${activeCallDate}`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Log a note inside any Follow up card&apos;s Call &amp; Discussion History to see it here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card/60">
            <div className="border-b border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
              <strong className="text-foreground">{uniqueCalledTodayCount}</strong>{" "}
              {uniqueCalledTodayCount === 1 ? "user" : "users"} talked to{" "}
              {isCallDateToday ? "today" : `on ${activeCallDate}`} (
              {filteredCallLogs.length}{" "}
              {filteredCallLogs.length === 1 ? "log" : "logs"})
            </div>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Follow-up card</th>
                  <th className="px-4 py-3 font-medium">What was discussed</th>
                  <th className="px-4 py-3 font-medium">Logged by</th>
                  <th className="px-4 py-3 font-medium">Time</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {pagedCallLogs.map((log) => {
                  const chatHref = log.conversation_id
                    ? `/inbox?c=${log.conversation_id}${log.deal_id ? `&deal=${log.deal_id}` : ""}&from=follow-up`
                    : "/inbox?from=follow-up";
                  const timeStr = new Date(log.created_at).toLocaleTimeString(
                    undefined,
                    { hour: "2-digit", minute: "2-digit" },
                  );
                  const linkedDeal = log.deal_id
                    ? deals.find((d) => d.id === log.deal_id) ?? null
                    : null;
                  const linkedStage = linkedDeal
                    ? stages.find((s) => s.id === linkedDeal.stage_id) ?? null
                    : null;
                  const linkedPipeline = linkedDeal
                    ? pipelines.find((p) => p.id === linkedDeal.pipeline_id) ?? null
                    : null;
                  return (
                    <tr key={log.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">
                          {log.contact_name}
                        </div>
                        {log.contact_phone && (
                          <div className="text-xs text-muted-foreground">
                            {log.contact_phone}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {linkedDeal ? (
                          <button
                            type="button"
                            onClick={() => onEditDeal(linkedDeal)}
                            className="text-left group"
                          >
                            <div className="text-xs font-medium text-primary group-hover:underline">
                              {linkedDeal.title}
                            </div>
                            {(linkedPipeline || linkedStage) && (
                              <div className="mt-0.5 text-[11px] text-muted-foreground">
                                {linkedPipeline?.name ? `${linkedPipeline.name} · ` : ""}
                                {linkedStage?.name ?? ""}
                              </div>
                            )}
                          </button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="max-w-md px-4 py-3 text-xs text-foreground">
                        <span className="line-clamp-2">{log.note_text}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {log.author_name}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {timeStr}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {log.contact_phone && (
                            <a
                              href={`tel:${log.contact_phone}`}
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
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredCallLogs.length > PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <span>
                  Showing {safeCallLogPage * PAGE_SIZE + 1}–
                  {Math.min((safeCallLogPage + 1) * PAGE_SIZE, filteredCallLogs.length)}{" "}
                  of {filteredCallLogs.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safeCallLogPage === 0}
                    onClick={() => setCallLogPage((p) => Math.max(0, p - 1))}
                    className="h-7 border-border px-2.5 text-xs"
                  >
                    Previous
                  </Button>
                  <span className="px-2">
                    Page {safeCallLogPage + 1} of {callLogTotalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safeCallLogPage >= callLogTotalPages - 1}
                    onClick={() =>
                      setCallLogPage((p) => Math.min(callLogTotalPages - 1, p + 1))
                    }
                    className="h-7 border-border px-2.5 text-xs"
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )
      ) : filtered.length === 0 ? (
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
          {canBulkAssign && selectedDealIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2.5">
              <span className="text-xs font-medium text-foreground">
                {selectedDealIds.size} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Bulk assign to"
                  value={bulkAssignTarget}
                  onChange={(e) => setBulkAssignTarget(e.target.value)}
                  className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                >
                  {members.length > 1 && (
                    <option value="split">
                      Split evenly across team ({members.length})
                    </option>
                  )}
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      Assign all to: {m.label}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2.5 text-xs"
                  disabled={bulkAssigning}
                  onClick={() => setSelectedDealIds(new Set())}
                >
                  Clear
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 px-3 text-xs"
                  disabled={bulkAssigning}
                  onClick={async () => {
                    if (!onBulkAssign) return;
                    setBulkAssigning(true);
                    const ids = Array.from(selectedDealIds);
                    const targetAssignees =
                      bulkAssignTarget === "split"
                        ? members.map((m) => m.id)
                        : bulkAssignTarget
                          ? [bulkAssignTarget]
                          : [];
                    await onBulkAssign(ids, targetAssignees);
                    setSelectedDealIds(new Set());
                    setBulkAssigning(false);
                  }}
                >
                  {bulkAssigning ? "Assigning..." : "Assign"}
                </Button>
              </div>
            </div>
          )}
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                {canBulkAssign && (
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={
                        paged.length > 0 &&
                        paged.every((d) => selectedDealIds.has(d.id))
                      }
                      onChange={(e) => {
                        const next = new Set(selectedDealIds);
                        if (e.target.checked) {
                          for (const d of paged) next.add(d.id);
                        } else {
                          for (const d of paged) next.delete(d.id);
                        }
                        setSelectedDealIds(next);
                      }}
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                  </th>
                )}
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
              {paged.map((deal) => {
                const stage = stageById.get(deal.stage_id);
                const pipeline = pipelineById.get(deal.pipeline_id);
                const phone = deal.contact?.phone ?? "";
                const contactName = deal.contact?.name || phone || deal.title;
                const dateStr = deal.expected_close_date?.slice(0, 10) ?? null;
                const isToday = dateStr === todayStr;
                const isOverdue = Boolean(dateStr && dateStr < todayStr);
                const chatHref = deal.conversation_id
                  ? `/inbox?c=${deal.conversation_id}&deal=${deal.id}&from=follow-up`
                  : `/inbox?deal=${deal.id}&from=follow-up`;

                return (
                  <tr key={deal.id} className="hover:bg-muted/30">
                    {canBulkAssign && (
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${contactName}`}
                          checked={selectedDealIds.has(deal.id)}
                          onChange={(e) => {
                            const next = new Set(selectedDealIds);
                            if (e.target.checked) next.add(deal.id);
                            else next.delete(deal.id);
                            setSelectedDealIds(next);
                          }}
                          className="h-3.5 w-3.5 rounded border-border accent-primary"
                        />
                      </td>
                    )}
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
                      {canEditDeals && onStageChange ? (
                        <select
                          aria-label="Change stage"
                          value={deal.stage_id}
                          onChange={(e) => onStageChange(deal, e.target.value)}
                          className="h-7 max-w-[170px] rounded-full px-2.5 text-xs font-medium text-foreground outline-none focus:ring-2 focus:ring-primary"
                          style={{
                            backgroundColor: stage ? `${stage.color}22` : undefined,
                            border: stage ? `1px solid ${stage.color}55` : "1px solid var(--border)",
                          }}
                        >
                          {(stagesByPipeline.get(deal.pipeline_id) ?? []).map((s) => (
                            <option key={s.id} value={s.id} className="bg-popover text-popover-foreground">
                              {s.name}
                            </option>
                          ))}
                        </select>
                      ) : stage ? (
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
      {filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-between rounded-xl border border-border bg-card/60 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            Showing {safePage * PAGE_SIZE + 1}–
            {Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} of{" "}
            {filtered.length}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Prev
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
