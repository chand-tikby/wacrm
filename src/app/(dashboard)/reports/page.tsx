"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, Loader2, ArrowRight, RefreshCw, Plus, Search, UserPlus, ChevronDown, Check } from "lucide-react";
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
  templatesHasMore?: boolean;
  selectedTemplate: string;
  broadcasts?: Array<{
    id: string;
    name: string;
    sentCount?: number;
    assignedTo?: string | null;
    createdAt: string;
  }>;
  selectedBroadcastId?: string;
  days: string;
  summary: {
    templateSent: number;
    peopleReached?: number;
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
  return (
    <Suspense fallback={null}>
      <ReportsPageInner />
    </Suspense>
  );
}

function ReportsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTemplate = searchParams.get("template") ?? "";
  const initialDays = searchParams.get("days") ?? "7";
  const initialBroadcast = searchParams.get("broadcast") ?? "";
  const { accountId, user, profile, accountRole } = useAuth();
  const canCreateDeals = useCan("send-messages");
  const canEditSettings = useCan("edit-settings");
  const supabase = useMemo(() => createClient(), []);
  const [template, setTemplate] = useState<string>(initialTemplate);
  const [days, setDays] = useState<string>(initialDays);
  const [broadcastId, setBroadcastId] = useState<string>(initialBroadcast);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [followUpFilter, setFollowUpFilter] = useState<"all" | "not_created" | "created">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [page, setPage] = useState<number>(0);
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());
  const reqSeqRef = useRef<number>(0);

  // Paginated template dropdown (10 per page, load more on scroll / search)
  const [tplDropdownOpen, setTplDropdownOpen] = useState(false);
  const [tplOptions, setTplOptions] = useState<string[]>([]);
  const [tplHasMore, setTplHasMore] = useState(false);
  const [tplLoadingMore, setTplLoadingMore] = useState(false);
  const [tplSearch, setTplSearch] = useState("");
  const tplDropdownRef = useRef<HTMLDivElement | null>(null);

  // Quick Follow-up modal state
  const [followUpUser, setFollowUpUser] = useState<ResponseReportUser | null>(null);
  const [bulkFollowUpUsers, setBulkFollowUpUsers] = useState<ResponseReportUser[]>([]);
  const [bulkAssignUsers, setBulkAssignUsers] = useState<ResponseReportUser[]>([]);
  const [savingBulkAssign, setSavingBulkAssign] = useState(false);
  const [pipelines, setPipelines] = useState<
    Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }>
  >([]);
  const [members, setMembers] = useState<Array<{ id: string; label: string }>>([]);
  const [fuPipelineId, setFuPipelineId] = useState("");
  const [fuStageId, setFuStageId] = useState("");
  const [fuAssigneeId, setFuAssigneeId] = useState("");
  const [fuAssignMode, setFuAssignMode] = useState<"single" | "split">("single");
  const [fuSplitMemberIds, setFuSplitMemberIds] = useState<string[]>([]);
  const [fuDueDate, setFuDueDate] = useState("");
  const [fuNotes, setFuNotes] = useState("");
  const [savingFu, setSavingFu] = useState(false);

  const fetchReport = useCallback(
    async (tpl: string, range: string, bId = "") => {
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ days: range });
        if (tpl) params.set("template", tpl);
        if (bId) params.set("broadcast", bId);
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
    void fetchReport(initialTemplate, initialDays, initialBroadcast);
  }, [fetchReport, initialTemplate, initialDays, initialBroadcast]);

  useEffect(() => {
    if (!data?.templates || tplSearch.trim()) return;
    setTplOptions(data.templates);
    setTplHasMore(Boolean(data.templatesHasMore));
  }, [data?.templates, data?.templatesHasMore, tplSearch]);

  useEffect(() => {
    if (!tplDropdownOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        tplDropdownRef.current &&
        !tplDropdownRef.current.contains(e.target as Node)
      ) {
        setTplDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [tplDropdownOpen]);

  useEffect(() => {
    if (!tplDropdownOpen) return;
    const q = tplSearch.trim();
    if (!q) {
      if (data?.templates) {
        setTplOptions(data.templates);
        setTplHasMore(Boolean(data.templatesHasMore));
      }
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setTplLoadingMore(true);
      try {
        const res = await fetch(
          `/api/reports/responses?templatesOnly=1&tplOffset=0&tplLimit=10&tplQuery=${encodeURIComponent(q)}`,
        );
        const json = await res.json();
        if (!cancelled && res.ok) {
          setTplOptions((json.templates as string[]) ?? []);
          setTplHasMore(Boolean(json.hasMore));
        }
      } finally {
        if (!cancelled) setTplLoadingMore(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tplSearch, tplDropdownOpen, data?.templates, data?.templatesHasMore]);

  const loadMoreTemplates = async () => {
    if (tplLoadingMore || !tplHasMore) return;
    setTplLoadingMore(true);
    try {
      const q = tplSearch.trim();
      const params = new URLSearchParams({
        templatesOnly: "1",
        tplOffset: String(tplOptions.length),
        tplLimit: "10",
      });
      if (q) params.set("tplQuery", q);
      const res = await fetch(`/api/reports/responses?${params.toString()}`);
      const json = await res.json();
      if (res.ok && Array.isArray(json.templates)) {
        setTplOptions((prev) => {
          const seen = new Set(prev);
          const merged = [...prev];
          for (const t of json.templates as string[]) {
            if (!seen.has(t)) {
              seen.add(t);
              merged.push(t);
            }
          }
          return merged;
        });
        setTplHasMore(Boolean(json.hasMore));
      }
    } finally {
      setTplLoadingMore(false);
    }
  };

  const ensureFollowUpOptionsLoaded = async () => {
    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    setFuDueDate(todayIso);
    const activeBroadcast = (data?.broadcasts ?? []).find(
      (b) => b.id === (broadcastId || data?.selectedBroadcastId),
    );
    const defaultAssignee =
      accountRole === "agent"
        ? (profile?.id ?? "")
        : (activeBroadcast?.assignedTo ?? profile?.id ?? "");
    setFuAssigneeId(defaultAssignee);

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
      const loadedMembers = (mRows ?? []).map((m) => ({
        id: m.id as string,
        label: (m.full_name as string | null) || (m.email as string | null) || "Member",
      }));
      setMembers(loadedMembers);
      setFuSplitMemberIds(loadedMembers.map((m) => m.id));
    }
  };

  const openFollowUpModal = async (u: ResponseReportUser) => {
    setBulkFollowUpUsers([]);
    setFollowUpUser(u);
    setFuAssignMode("single");
    setFuNotes(u.lastSelection || u.followUpChoice || "");
    await ensureFollowUpOptionsLoaded();
  };

  const openBulkFollowUpModal = async (users: ResponseReportUser[]) => {
    if (users.length === 0) return;
    setFollowUpUser(null);
    setBulkAssignUsers([]);
    setBulkFollowUpUsers(users);
    setFuAssignMode("single");
    setFuNotes("");
    await ensureFollowUpOptionsLoaded();
  };

  const openBulkAssignModal = async (users: ResponseReportUser[]) => {
    if (users.length === 0) return;
    setFollowUpUser(null);
    setBulkFollowUpUsers([]);
    setBulkAssignUsers(users);
    setFuAssignMode("single");
    await ensureFollowUpOptionsLoaded();
  };

  const handleBulkAssignOnly = async () => {
    if (bulkAssignUsers.length === 0 || !accountId) return;
    setSavingBulkAssign(true);
    try {
      const contactIds = Array.from(
        new Set(bulkAssignUsers.map((u) => u.contactId)),
      );
      const { data: openDeals, error: fetchErr } = await supabase
        .from("deals")
        .select("id, contact_id")
        .eq("account_id", accountId)
        .in("contact_id", contactIds)
        .neq("status", "won")
        .neq("status", "lost")
        .order("created_at", { ascending: false });
      if (fetchErr) throw fetchErr;

      const dealsList = (openDeals ?? []) as Array<{ id: string; contact_id: string }>;
      if (dealsList.length === 0) {
        toast.info(
          "No open Follow-up deals found for selected leads — use Add to Follow up first.",
        );
        setSavingBulkAssign(false);
        return;
      }

      if (fuAssignMode === "split" && fuSplitMemberIds.length > 0) {
        await Promise.all(
          dealsList.map((d, idx) =>
            supabase
              .from("deals")
              .update({
                assigned_to: fuSplitMemberIds[idx % fuSplitMemberIds.length],
              })
              .eq("id", d.id),
          ),
        );
      } else {
        const target = fuAssigneeId || null;
        for (let i = 0; i < dealsList.length; i += 100) {
          const { error: upErr } = await supabase
            .from("deals")
            .update({ assigned_to: target })
            .in(
              "id",
              dealsList.slice(i, i + 100).map((d) => d.id),
            );
          if (upErr) throw upErr;
        }
      }

      toast.success(`Assigned ${dealsList.length} follow-up deals`);
      setBulkAssignUsers([]);
      setSelectedContactIds(new Set());
      void fetchReport(template, days, broadcastId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to assign");
    } finally {
      setSavingBulkAssign(false);
    }
  };

  const handleSaveFollowUp = async () => {
    const targets =
      bulkFollowUpUsers.length > 0
        ? bulkFollowUpUsers
        : followUpUser
          ? [followUpUser]
          : [];
    if (targets.length === 0 || !accountId || !user?.id || !fuPipelineId || !fuStageId) return;
    setSavingFu(true);
    try {
      const selectedPipe = pipelines.find((p) => p.id === fuPipelineId);
      const selectedStage = selectedPipe?.stages.find((s) => s.id === fuStageId);
      const templateLabel = data?.selectedTemplate || template;
      const activeBroadcastId =
        broadcastId || data?.selectedBroadcastId || null;

      // Skip contacts who already have an open follow-up for this template
      const toCreate = targets.filter(
        (tUser) => !(tUser.followUpStage && tUser.followUpMatchesTemplate),
      );
      const skippedCount = targets.length - toCreate.length;
      if (toCreate.length === 0) {
        toast.info(
          `Skipped ${skippedCount} ${skippedCount === 1 ? "lead" : "leads"} — follow-up already open for this template`,
        );
        setSavingFu(false);
        return;
      }

      const rowsToInsert = toCreate.map((tUser, idx) => ({
        account_id: accountId,
        user_id: user.id,
        pipeline_id: fuPipelineId,
        stage_id: fuStageId,
        contact_id: tUser.contactId,
        conversation_id: tUser.conversationId,
        title: templateLabel
          ? `${tUser.name} (${templateLabel})`
          : `${tUser.name} - Follow up`,
        value: 0,
        notes:
          fuNotes.trim() ||
          tUser.lastSelection ||
          tUser.followUpChoice ||
          null,
        expected_close_date: fuDueDate || null,
        assigned_to:
          fuAssignMode === "split" && fuSplitMemberIds.length > 0
            ? fuSplitMemberIds[idx % fuSplitMemberIds.length]
            : fuAssigneeId || null,
        source_template: templateLabel || null,
        source_broadcast_id: activeBroadcastId,
        status: "open",
      }));

      let createdCount = 0;
      let duplicateSkipped = 0;
      const isUniqueConflict = (err: { code?: string; message?: string } | null) =>
        Boolean(
          err &&
            (err.code === "23505" ||
              err.message?.includes("uniq_deals_open_contact_template") ||
              err.message?.includes("duplicate key")),
        );
      const stripSourceCols = (row: Record<string, unknown>) => {
        const copy = { ...row };
        delete copy.source_template;
        delete copy.source_broadcast_id;
        return copy;
      };

      for (let i = 0; i < rowsToInsert.length; i += 100) {
        const batch = rowsToInsert.slice(i, i + 100);
        let { error: insertErr } = await supabase.from("deals").insert(batch);
        if (insertErr && insertErr.message?.includes("source_template")) {
          const retry = await supabase
            .from("deals")
            .insert(batch.map((r) => stripSourceCols(r as Record<string, unknown>)));
          insertErr = retry.error;
        }
        if (insertErr && isUniqueConflict(insertErr)) {
          for (const row of batch) {
            const { error: rowErr } = await supabase.from("deals").insert(row);
            if (!rowErr) {
              createdCount += 1;
            } else if (isUniqueConflict(rowErr)) {
              duplicateSkipped += 1;
            } else {
              throw rowErr;
            }
          }
        } else if (insertErr) {
          throw insertErr;
        } else {
          createdCount += batch.length;
        }
      }

      if (selectedStage?.name && createdCount > 0) {
        const contactIds = Array.from(new Set(toCreate.map((tUser) => tUser.contactId)));
        for (let i = 0; i < contactIds.length; i += 100) {
          await supabase
            .from("contacts")
            .update({ follow_up: selectedStage.name })
            .in("id", contactIds.slice(i, i + 100));
        }
      }

      const totalSkipped = skippedCount + duplicateSkipped;
      if (createdCount === 0 && totalSkipped > 0) {
        toast.info(
          `Skipped ${totalSkipped} ${totalSkipped === 1 ? "lead" : "leads"} — follow-up already open for this template`,
        );
      } else {
        toast.success(
          createdCount === 1 && totalSkipped === 0
            ? `Added ${toCreate[0].name} to Follow up`
            : totalSkipped > 0
              ? `Added ${createdCount} leads to Follow up (${totalSkipped} already open, skipped)`
              : `Added ${createdCount} leads to Follow up`,
          {
            action: {
              label: "Open Follow up →",
              onClick: () =>
                router.push(`/follow-up?pipeline=${fuPipelineId}&view=callbacks`),
            },
          },
        );
      }
      setFollowUpUser(null);
      setBulkFollowUpUsers([]);
      setSelectedContactIds(new Set());
      void fetchReport(template, days, broadcastId);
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
    const q = searchQuery.trim().toLowerCase();
    return list.filter((u) => {
      if (tagFilter === "__none__" && u.tags.length > 0) return false;
      if (tagFilter !== "all" && tagFilter !== "__none__" && !u.tags.includes(tagFilter)) {
        return false;
      }
      const hasTemplateFollowUp = Boolean(
        u.followUpStage && u.followUpMatchesTemplate,
      );
      if (followUpFilter === "not_created" && hasTemplateFollowUp) return false;
      if (followUpFilter === "created" && !hasTemplateFollowUp) return false;
      if (
        q &&
        !u.name.toLowerCase().includes(q) &&
        !u.phone.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [activeEntry, tagFilter, followUpFilter, searchQuery]);

  const PAGE_SIZE = 25;
  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedUsers = useMemo(
    () =>
      filteredUsers.slice(
        safePage * PAGE_SIZE,
        safePage * PAGE_SIZE + PAGE_SIZE,
      ),
    [filteredUsers, safePage],
  );

  const selectedUsersList = useMemo(
    () => filteredUsers.filter((u) => selectedContactIds.has(u.contactId)),
    [filteredUsers, selectedContactIds],
  );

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
          <div ref={tplDropdownRef} className="relative">
            <button
              type="button"
              aria-label="Template"
              onClick={() => setTplDropdownOpen((o) => !o)}
              className="inline-flex h-9 max-w-[240px] items-center justify-between gap-2 rounded-md border border-border bg-card px-3 text-sm text-foreground hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <span className="truncate">
                {template || data?.selectedTemplate
                  ? `Template: ${template || data?.selectedTemplate}`
                  : "No templates"}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>

            {tplDropdownOpen && (
              <div className="absolute right-0 z-50 mt-1.5 w-72 overflow-hidden rounded-lg border border-border bg-popover shadow-xl">
                <div className="border-b border-border p-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      value={tplSearch}
                      onChange={(e) => setTplSearch(e.target.value)}
                      placeholder="Search templates…"
                      autoFocus
                      className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
                <div
                  className="max-h-60 overflow-y-auto py-1"
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (
                      tplHasMore &&
                      !tplLoadingMore &&
                      el.scrollTop + el.clientHeight >= el.scrollHeight - 24
                    ) {
                      void loadMoreTemplates();
                    }
                  }}
                >
                  {tplOptions.length === 0 && !tplLoadingMore ? (
                    <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                      No templates found
                    </div>
                  ) : (
                    tplOptions.map((tpl) => {
                      const active = tpl === (template || data?.selectedTemplate);
                      return (
                        <button
                          key={tpl}
                          type="button"
                          onClick={() => {
                            setTplDropdownOpen(false);
                            setTplSearch("");
                            setSelectedKey(null);
                            setTemplate(tpl);
                            setBroadcastId("");
                            void fetchReport(tpl, days, "");
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-muted",
                            active
                              ? "bg-primary/10 font-medium text-primary"
                              : "text-popover-foreground",
                          )}
                        >
                          <span className="truncate">{tpl}</span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                  {tplLoadingMore && (
                    <div className="flex items-center justify-center gap-1.5 py-2 text-xs text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Loading more…
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <select
            aria-label="Broadcast"
            value={broadcastId}
            onChange={(e) => {
              const nextBroadcast = e.target.value;
              setSelectedKey(null);
              setBroadcastId(nextBroadcast);
              void fetchReport(template, days, nextBroadcast);
            }}
            className="h-9 max-w-[200px] rounded-md border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="">All broadcasts</option>
            {(data?.broadcasts ?? []).map((b) => {
              const dt = new Date(b.createdAt);
              const datePart = Number.isNaN(dt.getTime())
                ? ""
                : dt.toLocaleDateString(undefined, {
                    day: "2-digit",
                    month: "short",
                  });
              const meta = [
                datePart,
                typeof b.sentCount === "number" && b.sentCount > 0
                  ? `${b.sentCount} sent`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {meta ? ` (${meta})` : ""}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Date range"
            value={days}
            onChange={(e) => {
              const nextDays = e.target.value;
              setDays(nextDays);
              void fetchReport(template, nextDays, broadcastId);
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
            onClick={() => fetchReport(template, days, broadcastId)}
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

          <Link
            href="/follow-up?view=callbacks"
            className="inline-flex h-9 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            Open Follow up
            <ArrowRight className="h-3.5 w-3.5 text-primary" />
          </Link>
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
                People reached
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums text-foreground">
                  {(data.summary.peopleReached ?? data.summary.templateSent).toLocaleString()}
                </span>
                {typeof data.summary.peopleReached === "number" &&
                  data.summary.templateSent > data.summary.peopleReached && (
                    <span className="text-xs text-muted-foreground">
                      {data.summary.templateSent.toLocaleString()} sent
                    </span>
                  )}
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
                      className="h-8 w-44 rounded-md border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <select
                    aria-label="Filter by tag"
                    value={tagFilter}
                    onChange={(e) => {
                      setTagFilter(e.target.value);
                      setPage(0);
                    }}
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
                    onChange={(e) => {
                      setFollowUpFilter(
                        e.target.value as "all" | "not_created" | "created",
                      );
                      setPage(0);
                    }}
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

              {canCreateDeals && selectedUsersList.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2.5">
                  <span className="text-xs font-medium text-foreground">
                    {selectedUsersList.length} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => setSelectedContactIds(new Set())}
                    >
                      Clear
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-3 text-xs"
                      onClick={() => void openBulkFollowUpModal(selectedUsersList)}
                    >
                      <Plus className="mr-1 h-3 w-3" />
                      Add {selectedUsersList.length} to Follow up
                    </Button>
                    {canEditSettings && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 px-3 text-xs"
                        onClick={() => void openBulkAssignModal(selectedUsersList)}
                      >
                        <UserPlus className="mr-1 h-3 w-3" />
                        Bulk Assign ({selectedUsersList.length})
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      {canCreateDeals && (
                        <th className="w-10 px-4 py-3">
                          <input
                            type="checkbox"
                            aria-label="Select all on page"
                            checked={
                              pagedUsers.length > 0 &&
                              pagedUsers.every((u) =>
                                selectedContactIds.has(u.contactId),
                              )
                            }
                            onChange={(e) => {
                              const next = new Set(selectedContactIds);
                              if (e.target.checked) {
                                for (const u of pagedUsers) next.add(u.contactId);
                              } else {
                                for (const u of pagedUsers) next.delete(u.contactId);
                              }
                              setSelectedContactIds(next);
                            }}
                            className="h-3.5 w-3.5 rounded border-border accent-primary"
                          />
                        </th>
                      )}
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
                    {pagedUsers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={canCreateDeals ? 8 : 7}
                          className="px-4 py-8 text-center text-xs text-muted-foreground"
                        >
                          No leads match the selected filters.
                        </td>
                      </tr>
                    ) : (
                      pagedUsers.map((u, idx) => (
                      <tr
                        key={`${u.contactId}-${u.clickedAt}-${idx}`}
                        className="transition-colors hover:bg-muted/40"
                      >
                        {canCreateDeals && (
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              aria-label={`Select ${u.name}`}
                              checked={selectedContactIds.has(u.contactId)}
                              onChange={(e) => {
                                const next = new Set(selectedContactIds);
                                if (e.target.checked) next.add(u.contactId);
                                else next.delete(u.contactId);
                                setSelectedContactIds(next);
                              }}
                              className="h-3.5 w-3.5 rounded border-border accent-primary"
                            />
                          </td>
                        )}
                        <td className="px-4 py-3 font-medium text-foreground">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{u.name}</span>
                            {(u.tapCount ?? 1) > 1 && (
                              <span className="inline-flex items-center rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                {u.tapCount} taps
                              </span>
                            )}
                          </div>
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
                              {u.inProgress && (
                                <span className="inline-flex items-center rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-400">
                                  In progress
                                </span>
                              )}
                              {(u.lastSelection || u.followUpChoice) && (
                                <span className="text-xs text-muted-foreground">
                                  {u.lastSelection || u.followUpChoice}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                                {u.inProgress ? "In progress" : "Pending"}
                              </span>
                              {(u.lastSelection || u.followUpChoice) && (
                                <span className="text-xs text-muted-foreground">
                                  {u.lastSelection || u.followUpChoice}
                                </span>
                              )}
                            </div>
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
                          {(() => {
                            const canOpenDeal =
                              Boolean(u.followUpDealId) &&
                              (accountRole !== "agent" ||
                                !u.followUpAssignedToId ||
                                u.followUpAssignedToId === profile?.id);
                            const dealHref = u.followUpDealId
                              ? `/follow-up?deal=${u.followUpDealId}${u.followUpPipelineId ? `&pipeline=${u.followUpPipelineId}` : ""}`
                              : "/follow-up";
                            const assigneeSuffix = u.followUpAssignedToName
                              ? ` · Assigned: ${u.followUpAssignedToName}`
                              : "";
                            const badgeTooltip = [
                              u.followUpTitle ? u.followUpTitle : null,
                              u.followUpCreatedByName
                                ? `Created by: ${u.followUpCreatedByName}`
                                : null,
                              u.followUpAssignedToName
                                ? `Assigned to: ${u.followUpAssignedToName}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ");

                            if (u.followUpStage && u.followUpMatchesTemplate) {
                              return canOpenDeal ? (
                                <Link
                                  href={dealHref}
                                  title={badgeTooltip || undefined}
                                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20"
                                >
                                  {u.followUpPipeline ? `${u.followUpPipeline} · ` : ""}
                                  {u.followUpStage}
                                  {assigneeSuffix}
                                </Link>
                              ) : (
                                <span
                                  title={badgeTooltip || `Assigned to ${u.followUpAssignedToName || "another agent"}`}
                                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400"
                                >
                                  {u.followUpPipeline ? `${u.followUpPipeline} · ` : ""}
                                  {u.followUpStage}
                                  {assigneeSuffix}
                                </span>
                              );
                            }

                            if (u.followUpStage) {
                              return (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {canOpenDeal ? (
                                    <Link
                                      href={dealHref}
                                      title={badgeTooltip || u.followUpTitle || undefined}
                                      className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400 hover:bg-amber-500/20"
                                    >
                                      Other: {u.followUpTitle || u.followUpStage}
                                      {assigneeSuffix}
                                    </Link>
                                  ) : (
                                    <span
                                      title={badgeTooltip || `Assigned to ${u.followUpAssignedToName || "another agent"}`}
                                      className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400"
                                    >
                                      Other: {u.followUpTitle || u.followUpStage}
                                      {assigneeSuffix}
                                    </span>
                                  )}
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
                              );
                            }

                            return canCreateDeals ? (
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
                            );
                          })()}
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

              {filteredUsers.length > PAGE_SIZE && (
                <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
                  <span>
                    Showing {safePage * PAGE_SIZE + 1}–
                    {Math.min((safePage + 1) * PAGE_SIZE, filteredUsers.length)}{" "}
                    of {filteredUsers.length}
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
          )}
        </>
      )}

      {/* Bulk Assign Only Dialog */}
      <Dialog
        open={bulkAssignUsers.length > 0}
        onOpenChange={(open) => {
          if (!open) setBulkAssignUsers([]);
        }}
      >
        <DialogContent className="sm:max-w-md border-border bg-popover">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              Bulk Assign ({bulkAssignUsers.length} selected)
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-xs text-muted-foreground">
              Assign open Follow-up deals for the selected leads to a team member or split evenly.
            </p>
            <div>
              <Label className="text-xs text-muted-foreground">Assign to</Label>
              {bulkAssignUsers.length > 1 && (
                <div className="mt-1 mb-1.5 inline-flex rounded-md border border-border bg-muted p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFuAssignMode("single")}
                    className={cn(
                      "rounded px-2 py-0.5 transition-colors",
                      fuAssignMode === "single"
                        ? "bg-background text-foreground font-medium"
                        : "text-muted-foreground",
                    )}
                  >
                    One member
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFuAssignMode("split");
                      if (fuSplitMemberIds.length === 0) {
                        setFuSplitMemberIds(members.map((m) => m.id));
                      }
                    }}
                    className={cn(
                      "rounded px-2 py-0.5 transition-colors",
                      fuAssignMode === "split"
                        ? "bg-background text-foreground font-medium"
                        : "text-muted-foreground",
                    )}
                  >
                    Split evenly
                  </button>
                </div>
              )}
              {fuAssignMode === "split" && bulkAssignUsers.length > 1 ? (
                <div className="mt-1 flex flex-wrap gap-1.5 rounded-md border border-border bg-muted p-2">
                  {members.map((m) => {
                    const checked = fuSplitMemberIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setFuSplitMemberIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== m.id)
                              : [...prev, m.id],
                          )
                        }
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                          checked
                            ? "border-primary bg-primary/15 text-primary font-medium"
                            : "border-border bg-background text-muted-foreground",
                        )}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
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
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkAssignUsers([])}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleBulkAssignOnly()}
              disabled={savingBulkAssign}
            >
              {savingBulkAssign ? "Assigning..." : "Assign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(followUpUser) || bulkFollowUpUsers.length > 0}
        onOpenChange={(open) => {
          if (!open) {
            setFollowUpUser(null);
            setBulkFollowUpUsers([]);
          }
        }}
      >
        <DialogContent className="sm:max-w-md border-border bg-popover">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              {bulkFollowUpUsers.length > 0
                ? `Add ${bulkFollowUpUsers.length} leads to Follow up`
                : `Add to Follow up${followUpUser ? `: ${followUpUser.name}` : ""}`}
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

            <div className={canEditSettings ? "grid grid-cols-2 gap-3" : "grid grid-cols-1 gap-3"}>
              <div>
                <Label className="text-xs text-muted-foreground">Callback Date</Label>
                <Input
                  type="date"
                  value={fuDueDate}
                  onChange={(e) => setFuDueDate(e.target.value)}
                  className="mt-1 h-9 bg-muted text-xs"
                />
              </div>
              {canEditSettings && (
                <div>
                  <Label className="text-xs text-muted-foreground">Assign to</Label>
                  {bulkFollowUpUsers.length > 1 && (
                    <div className="mt-1 mb-1.5 inline-flex rounded-md border border-border bg-muted p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setFuAssignMode("single")}
                        className={cn(
                          "rounded px-2 py-0.5 transition-colors",
                          fuAssignMode === "single"
                            ? "bg-background text-foreground font-medium"
                            : "text-muted-foreground",
                        )}
                      >
                        One member
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFuAssignMode("split");
                          if (fuSplitMemberIds.length === 0) {
                            setFuSplitMemberIds(members.map((m) => m.id));
                          }
                        }}
                        className={cn(
                          "rounded px-2 py-0.5 transition-colors",
                          fuAssignMode === "split"
                            ? "bg-background text-foreground font-medium"
                            : "text-muted-foreground",
                        )}
                      >
                        Split evenly
                      </button>
                    </div>
                  )}
                  {fuAssignMode === "split" && bulkFollowUpUsers.length > 1 ? (
                    <div className="mt-1 flex flex-wrap gap-1.5 rounded-md border border-border bg-muted p-2">
                      {members.map((m) => {
                        const checked = fuSplitMemberIds.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              setFuSplitMemberIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== m.id)
                                  : [...prev, m.id],
                              )
                            }
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                              checked
                                ? "border-primary bg-primary/15 text-primary font-medium"
                                : "border-border bg-background text-muted-foreground",
                            )}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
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
                  )}
                </div>
              )}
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

