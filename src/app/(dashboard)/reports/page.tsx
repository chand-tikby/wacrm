"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, ArrowRight, RefreshCw, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  ResponseReportCard,
  ResponseReportStep,
  ResponseReportUser,
} from "@/app/api/reports/responses/route";

interface ReportData {
  templates: string[];
  selectedTemplate: string;
  days: string;
  summary: {
    templateSent: number;
    replied: number;
    replyRate: number;
  };
  leadTiers?: {
    hot: ResponseReportCard;
    medium: ResponseReportCard;
    cold: ResponseReportCard;
  };
  steps: ResponseReportStep[];
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map((c) => escapeCsvCell(c ?? "")).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatClickedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ReportsPage() {
  const { accountId, user, profile } = useAuth();
  const canCreateDeals = useCan("send-messages");
  const supabase = useMemo(() => createClient(), []);
  const [template, setTemplate] = useState<string>("");
  const [days, setDays] = useState<string>("7");
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [followUpFilter, setFollowUpFilter] = useState<"all" | "not_created" | "created">("all");
  const reqSeqRef = useRef<number>(0);

  // Quick Follow-up modal state
  const [followUpUser, setFollowUpUser] = useState<ResponseReportUser | null>(null);
  const [pipelines, setPipelines] = useState<
    Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }>
  >([]);
  const [members, setMembers] = useState<Array<{ id: string; label: string }>>([]);
  const [fuPipelineId, setFuPipelineId] = useState("");
  const [fuStageId, setFuStageId] = useState("");
  const [fuAssigneeId, setFuAssigneeId] = useState("");
  const [fuDueDate, setFuDueDate] = useState("");
  const [fuNotes, setFuNotes] = useState("");
  const [savingFu, setSavingFu] = useState(false);

  const fetchReport = useCallback(
    async (tpl: string, range: string) => {
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ days: range });
        if (tpl) params.set("template", tpl);
        const res = await fetch(`/api/reports/responses?${params.toString()}`);
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        if (seq !== reqSeqRef.current) return;
        setData(json as ReportData);
        if (!tpl && json.selectedTemplate) {
          setTemplate(json.selectedTemplate);
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setError(
          err instanceof Error ? err.message : "Failed to load response report",
        );
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void fetchReport("", "7");
  }, [fetchReport]);

  const openFollowUpModal = async (u: ResponseReportUser) => {
    setFollowUpUser(u);
    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    setFuDueDate(todayIso);
    setFuNotes(u.lastSelection || u.followUpChoice || "");
    setFuAssigneeId(profile?.id ?? "");

    if (pipelines.length === 0) {
      const [{ data: pRows }, { data: sRows }, { data: mRows }] = await Promise.all([
        supabase.from("pipelines").select("id, name").order("created_at"),
        supabase.from("pipeline_stages").select("id, pipeline_id, name").order("position"),
        supabase.from("profiles").select("id, full_name, email").order("full_name"),
      ]);
      const stageMap = new Map<string, Array<{ id: string; name: string }>>();
      for (const s of sRows ?? []) {
        const list = stageMap.get(s.pipeline_id) ?? [];
        list.push({ id: s.id, name: s.name });
        stageMap.set(s.pipeline_id, list);
      }
      const loaded = (pRows ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        stages: stageMap.get(p.id) ?? [],
      }));
      setPipelines(loaded);
      if (loaded[0]) {
        setFuPipelineId(loaded[0].id);
        setFuStageId(loaded[0].stages[0]?.id ?? "");
      }
      setMembers(
        (mRows ?? []).map((m) => ({
          id: m.id as string,
          label: (m.full_name as string | null) || (m.email as string | null) || "Member",
        })),
      );
    }
  };

  const handleSaveFollowUp = async () => {
    if (!followUpUser || !accountId || !user?.id || !fuPipelineId || !fuStageId) return;
    setSavingFu(true);
    try {
      const selectedPipe = pipelines.find((p) => p.id === fuPipelineId);
      const selectedStage = selectedPipe?.stages.find((s) => s.id === fuStageId);

      const templateLabel = data?.selectedTemplate || template;
      const { error: insertErr } = await supabase.from("deals").insert({
        account_id: accountId,
        user_id: user.id,
        pipeline_id: fuPipelineId,
        stage_id: fuStageId,
        contact_id: followUpUser.contactId,
        conversation_id: followUpUser.conversationId,
        title: templateLabel
          ? `${followUpUser.name} (${templateLabel})`
          : `${followUpUser.name} - Follow up`,
        value: 0,
        notes: fuNotes.trim() || null,
        expected_close_date: fuDueDate || null,
        assigned_to: fuAssigneeId || null,
        status: "open",
      });
      if (insertErr) throw insertErr;

      if (selectedStage?.name) {
        await supabase
          .from("contacts")
          .update({ follow_up: selectedStage.name })
          .eq("id", followUpUser.contactId);
      }

      toast.success(`Added ${followUpUser.name} to Follow up`);
      setFollowUpUser(null);
      void fetchReport(template, days);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create follow up");
    } finally {
      setSavingFu(false);
    }
  };

  // Default to Hot leads (or whichever tier / step1 card is selected)
  const allCardEntries = useMemo(() => {
    const entries: { key: string; step: ResponseReportStep; card: ResponseReportCard }[] = [];
    if (data?.leadTiers) {
      const tierStep: ResponseReportStep = {
        stepNumber: 0,
        title: "Lead temperature",
        totalResponses: data.summary.replied,
        cards: [data.leadTiers.hot, data.leadTiers.medium, data.leadTiers.cold],
      };
      for (const card of tierStep.cards) {
        entries.push({ key: `tier:${card.id}`, step: tierStep, card });
      }
    }
    for (const step of data?.steps ?? []) {
      for (const card of step.cards) {
        entries.push({
          key: `${step.stepNumber}:${card.id}`,
          step,
          card,
        });
      }
    }
    return entries;
  }, [data]);

  const activeEntry = useMemo(() => {
    if (allCardEntries.length === 0) return null;
    const found = allCardEntries.find((e) => e.key === selectedKey);
    if (found) return found;
    const hotEntry = allCardEntries.find((e) => e.key === "tier:hot");
    return hotEntry ?? allCardEntries[0];
  }, [allCardEntries, selectedKey]);

  const step1Cards = data?.steps.find((s) => s.stepNumber === 1)?.cards ?? [];

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const u of activeEntry?.card.users ?? []) {
      for (const tag of u.tags) set.add(tag);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeEntry]);

  const filteredUsers = useMemo(() => {
    const list = activeEntry?.card.users ?? [];
    return list.filter((u) => {
      if (tagFilter === "__none__" && u.tags.length > 0) return false;
      if (tagFilter !== "all" && tagFilter !== "__none__" && !u.tags.includes(tagFilter)) {
        return false;
      }
      if (followUpFilter === "not_created" && Boolean(u.followUpStage)) return false;
      if (followUpFilter === "created" && !u.followUpStage) return false;
      return true;
    });
  }, [activeEntry, tagFilter, followUpFilter]);

  const handleExportFull = () => {
    if (!data) return;
    const rows: string[][] = [];
    for (const step of data.steps) {
      for (const card of step.cards) {
        for (const u of card.users) {
          rows.push([
            data.selectedTemplate,
            `Step ${step.stepNumber}`,
            card.label,
            u.name,
            u.phone,
            u.automationCompleted ? "Completed" : "Pending",
            u.followUpChoice ?? "",
            formatClickedAt(u.clickedAt),
            u.tags.join("; "),
          ]);
        }
      }
    }
    downloadCsv(
      `response-report-${data.selectedTemplate || "all"}-${days}d.csv`,
      [
        "Template",
        "Step",
        "Response",
        "Name",
        "Phone",
        "Automation Status",
        "Follow-up Choice",
        "Clicked At",
        "Tags",
      ],
      rows,
    );
  };

  const handleExportSelected = () => {
    if (!activeEntry || !data) return;
    const rows = filteredUsers.map((u: ResponseReportUser) => [
      u.name,
      u.phone,
      u.automationCompleted ? "Completed" : "Pending",
      u.followUpChoice ?? "",
      formatClickedAt(u.clickedAt),
      u.tags.join("; "),
    ]);
    const safeLabel = activeEntry.card.label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    downloadCsv(
      `${data.selectedTemplate || "report"}-${safeLabel || "users"}.csv`,
      [
        "Name",
        "Phone",
        "Automation Status",
        "Follow-up Choice",
        "Clicked At",
        "Tags",
      ],
      rows,
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">
      {/* Header + Filters */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Template responses
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            See how many people tapped each button or list option, and who they are.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:shrink-0">
          <select
            aria-label="Template"
            value={template || data?.selectedTemplate || ""}
            onChange={(e) => {
              const nextTpl = e.target.value;
              setSelectedKey(null);
              setTemplate(nextTpl);
              void fetchReport(nextTpl, days);
            }}
            className="h-9 max-w-[220px] rounded-md border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          >
            {(data?.templates ?? []).length === 0 ? (
              <option value="">No templates</option>
            ) : (
              data?.templates.map((tpl) => (
                <option key={tpl} value={tpl}>
                  Template: {tpl}
                </option>
              ))
            )}
          </select>

          <select
            aria-label="Date range"
            value={days}
            onChange={(e) => {
              const nextDays = e.target.value;
              setDays(nextDays);
              void fetchReport(template, nextDays);
            }}
            className="h-9 rounded-md border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
          </select>

          <button
            type="button"
            onClick={() => fetchReport(template, days)}
            disabled={loading}
            aria-label="Refresh"
            title="Refresh"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </button>

          <button
            type="button"
            onClick={handleExportFull}
            disabled={!data || data.steps.length === 0}
            className="inline-flex h-9 shrink-0 whitespace-nowrap items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export responses
          </button>
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading response report…
        </div>
      )}

      {!loading && error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {!loading && !error && data && (
        <>
          {/* KPI Summary Row */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Template sent
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">
                {data.summary.templateSent.toLocaleString()}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Replied
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums text-foreground">
                  {data.summary.replied.toLocaleString()}
                </span>
                <span className="text-xs text-muted-foreground">
                  {data.summary.replyRate}%
                </span>
              </div>
            </div>

            {step1Cards.slice(0, 2).map((card) => {
              const key = `1:${card.id}`;
              const isSelected = activeEntry?.key === key;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setSelectedKey(key)}
                  className={cn(
                    "rounded-xl border bg-card p-4 text-left transition-colors",
                    isSelected
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : "border-border hover:border-primary/50",
                  )}
                >
                  <div className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    {card.label}
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      className={cn(
                        "text-2xl font-semibold tabular-nums",
                        card.tone === "danger"
                          ? "text-destructive"
                          : "text-primary",
                      )}
                    >
                      {card.count.toLocaleString()}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {card.percentage}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 3 Lead Temperature Cards: Hot, Medium, Cold */}
          {data.leadTiers && data.summary.replied > 0 ? (
            <div className="flex flex-col gap-3">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Lead Categories ({data.summary.replied} replied)
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(
                  [
                    {
                      key: "tier:hot",
                      card: data.leadTiers.hot,
                      subtitle: "Reached the end of automation",
                      accent: "text-rose-400",
                      bar: "bg-rose-500",
                      activeBorder: "border-rose-500 bg-rose-500/5 ring-1 ring-rose-500",
                    },
                    {
                      key: "tier:medium",
                      card: data.leadTiers.medium,
                      subtitle: "Stopped in between",
                      accent: "text-amber-400",
                      bar: "bg-amber-500",
                      activeBorder: "border-amber-500 bg-amber-500/5 ring-1 ring-amber-500",
                    },
                    {
                      key: "tier:cold",
                      card: data.leadTiers.cold,
                      subtitle: "Clicked template button only",
                      accent: "text-sky-400",
                      bar: "bg-sky-500",
                      activeBorder: "border-sky-500 bg-sky-500/5 ring-1 ring-sky-500",
                    },
                  ] as const
                ).map(({ key, card, subtitle, accent, bar, activeBorder }) => {
                  const isSelected = activeEntry?.key === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedKey(key)}
                      className={cn(
                        "flex flex-col items-start rounded-xl border bg-card p-4 text-left transition-colors",
                        isSelected
                          ? activeBorder
                          : "border-border hover:border-primary/50",
                      )}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className={cn("text-sm font-semibold", accent)}>
                          {card.label}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {subtitle}
                        </span>
                      </div>
                      <div className="mt-2 flex items-baseline gap-1.5">
                        <span className="text-2xl font-semibold tabular-nums text-foreground">
                          {card.count.toLocaleString()}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {card.count === 1 ? "lead" : "leads"} · {card.percentage}%
                        </span>
                      </div>
                      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn("h-full rounded-full transition-all", bar)}
                          style={{
                            width: `${Math.min(100, Math.max(card.count > 0 ? 6 : 0, card.percentage))}%`,
                          }}
                        />
                      </div>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary">
                        View leads
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              No button or list replies recorded for{" "}
              <span className="font-medium text-foreground">
                {data.selectedTemplate || "this template"}
              </span>{" "}
              in this time range yet.
            </div>
          )}

          {/* Drill-down User Table */}
          {activeEntry && (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-foreground">
                    {activeEntry.step.stepNumber === 0
                      ? `${activeEntry.card.label} leads`
                      : `Users who chose "${activeEntry.card.label}"`}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {activeEntry.card.count}{" "}
                    {activeEntry.card.count === 1 ? "user" : "users"} ·{" "}
                    {
                      activeEntry.card.users.filter(
                        (u) => u.automationCompleted,
                      ).length
                    }{" "}
                    completed automation
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter by tag"
                    value={tagFilter}
                    onChange={(e) => setTagFilter(e.target.value)}
                    className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="all">All tags</option>
                    <option value="__none__">No tag</option>
                    {availableTags.map((tag) => (
                      <option key={tag} value={tag}>
                        Tag: {tag}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by follow up"
                    value={followUpFilter}
                    onChange={(e) =>
                      setFollowUpFilter(
                        e.target.value as "all" | "not_created" | "created",
                      )
                    }
                    className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="all">All follow ups</option>
                    <option value="not_created">Follow up not created</option>
                    <option value="created">Follow up created</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleExportSelected}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download this list (CSV)
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Phone</th>
                      <th className="px-4 py-3">Automation</th>
                      <th className="px-4 py-3">Clicked at</th>
                      <th className="px-4 py-3">Tag</th>
                      <th className="px-4 py-3">Follow up</th>
                      <th className="px-4 py-3 text-right">Chat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-8 text-center text-xs text-muted-foreground"
                        >
                          No leads match the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u, idx) => (
                      <tr
                        key={`${u.contactId}-${u.clickedAt}-${idx}`}
                        className="transition-colors hover:bg-muted/40"
                      >
                        <td className="px-4 py-3 font-medium text-foreground">
                          {u.name}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                          {u.phone || "—"}
                        </td>
                        <td className="px-4 py-3">
                          {u.automationCompleted ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                                Completed
                              </span>
                              {(u.lastSelection || u.followUpChoice) && (
                                <span className="text-xs text-muted-foreground">
                                  {u.lastSelection || u.followUpChoice}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {formatClickedAt(u.clickedAt)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {u.tags.length === 0 ? (
                              <span className="text-xs text-muted-foreground">
                                —
                              </span>
                            ) : (
                              u.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                                >
                                  {tag}
                                </span>
                              ))
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {u.followUpStage && u.followUpMatchesTemplate ? (
                            <Link
                              href="/follow-up"
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20"
                            >
                              {u.followUpPipeline ? `${u.followUpPipeline} · ` : ""}
                              {u.followUpStage}
                            </Link>
                          ) : u.followUpStage ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href="/follow-up"
                                title={u.followUpTitle ?? undefined}
                                className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400 hover:bg-amber-500/20"
                              >
                                Other: {u.followUpTitle || u.followUpStage}
                              </Link>
                              {canCreateDeals && (
                                <button
                                  type="button"
                                  onClick={() => openFollowUpModal(u)}
                                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                                >
                                  <Plus className="h-3 w-3 text-primary" />
                                  Follow up
                                </button>
                              )}
                            </div>
                          ) : canCreateDeals ? (
                            <button
                              type="button"
                              onClick={() => openFollowUpModal(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                            >
                              <Plus className="h-3 w-3 text-primary" />
                              Follow up
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/inbox?c=${u.conversationId}`}
                            className="text-xs font-medium text-primary hover:underline"
                          >
                            Open
                          </Link>
                        </td>
                      </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <Dialog
        open={Boolean(followUpUser)}
        onOpenChange={(open) => {
          if (!open) setFollowUpUser(null);
        }}
      >
        <DialogContent className="sm:max-w-md border-border bg-popover">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              Add to Follow up{followUpUser ? `: ${followUpUser.name}` : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-muted-foreground">Follow up</Label>
                <select
                  value={fuPipelineId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setFuPipelineId(nextId);
                    const nextPipe = pipelines.find((p) => p.id === nextId);
                    setFuStageId(nextPipe?.stages[0]?.id ?? "");
                  }}
                  className="mt-1 h-9 w-full rounded-md border border-border bg-muted px-2.5 text-xs text-foreground"
                >
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Stage</Label>
                <select
                  value={fuStageId}
                  onChange={(e) => setFuStageId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-border bg-muted px-2.5 text-xs text-foreground"
                >
                  {(pipelines.find((p) => p.id === fuPipelineId)?.stages ?? []).map(
                    (s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-muted-foreground">Callback Date</Label>
                <Input
                  type="date"
                  value={fuDueDate}
                  onChange={(e) => setFuDueDate(e.target.value)}
                  className="mt-1 h-9 bg-muted text-xs"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Assign to</Label>
                <select
                  value={fuAssigneeId}
                  onChange={(e) => setFuAssigneeId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-border bg-muted px-2.5 text-xs text-foreground"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground">Slot / Notes</Label>
              <Input
                value={fuNotes}
                onChange={(e) => setFuNotes(e.target.value)}
                placeholder="e.g. Interested, call at 4 PM"
                className="mt-1 h-9 bg-muted text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setFollowUpUser(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSaveFollowUp}
              disabled={savingFu || !fuPipelineId || !fuStageId}
            >
              {savingFu ? "Saving..." : "Create Follow up"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

