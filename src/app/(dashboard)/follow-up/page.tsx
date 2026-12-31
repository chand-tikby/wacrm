"use client";

import { Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Pipeline, PipelineStage, Deal } from "@/types";
import { PipelineBoard } from "@/components/pipelines/pipeline-board";
import {
  CallbacksTable,
  type CallbackFilter,
  type TeamMemberOption,
  type TodayCallLogItem,
} from "@/components/pipelines/callbacks-table";
import { PipelineSettings } from "@/components/pipelines/pipeline-settings";
import { DealForm } from "@/components/pipelines/deal-form";
import { PipelineAnalytics } from "@/components/pipelines/pipeline-analytics";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GitBranch, Plus, ChevronDown, Settings, Columns3, PhoneCall } from "lucide-react";
import { toast } from "sonner";
import { useCan } from "@/hooks/use-can";
import { useAuth } from "@/hooks/use-auth";
import { GatedButton } from "@/components/ui/gated-button";
import { useTranslations } from "next-intl";

// Pipeline creation is admin-class (settings-tier write under
// the new RLS); deal creation is operational and only requires
// agent+. The two CTAs gate on different `useCan` capabilities,
// not on different copy.

// Spec-defined seed — name and color per the product spec. Names are
// message keys under `Pipelines.page.defaultStages` so the seeded
// stages come out in the UI language.
const SPEC_DEFAULT_STAGES = [
  { nameKey: "newLead", color: "#3b82f6", position: 0 }, // blue
  { nameKey: "qualified", color: "#eab308", position: 1 }, // yellow
  { nameKey: "proposalSent", color: "#f97316", position: 2 }, // orange
  { nameKey: "negotiation", color: "#8b5cf6", position: 3 }, // purple
  { nameKey: "won", color: "#22c55e", position: 4 }, // green
  { nameKey: "notInterested", color: "#ef4444", position: 5 }, // red
] as const;

export default function PipelinesPage() {
  return (
    <Suspense fallback={null}>
      <PipelinesPageInner />
    </Suspense>
  );
}

function PipelinesPageInner() {
  const searchParams = useSearchParams();
  const initialView =
    searchParams.get("view") === "callbacks" ? "callbacks" : "board";
  const rawFilter = searchParams.get("filter");
  const initialFilter: CallbackFilter =
    rawFilter === "today" ||
    rawFilter === "overdue" ||
    rawFilter === "upcoming" ||
    rawFilter === "called_today"
      ? rawFilter
      : "all";
  const initialAssigneeFilter = searchParams.get("assignee") || "all";
  const highlightDealId = searchParams.get("deal");
  const initialPipelineParam = searchParams.get("pipeline");

  const t = useTranslations("Pipelines.page");
  const tGate = useTranslations("GatedButton");
  const supabase = createClient();
  const canEditSettings = useCan("edit-settings");
  const canCreateDeals = useCan("send-messages");
  const { accountId, user, profile, accountRole } = useAuth();

  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>(
    initialPipelineParam ?? "",
  );
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);

  // Dialog / sheet state
  const [newPipelineOpen, setNewPipelineOpen] = useState(false);
  const [newPipelineName, setNewPipelineName] = useState("");
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Deal form state is lifted here so both the top-bar "Add Deal" and
  // the per-column "+" trigger the same Sheet.
  const [dealFormOpen, setDealFormOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [defaultStageId, setDefaultStageId] = useState<string>("");
  const [viewMode, setViewMode] = useState<"board" | "callbacks">(initialView);
  const [callbacksShowAll, setCallbacksShowAll] = useState(!initialPipelineParam);
  const [allDeals, setAllDeals] = useState<Deal[]>([]);
  const [allStages, setAllStages] = useState<PipelineStage[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMemberOption[]>([]);
  const [todayCallLogs, setTodayCallLogs] = useState<TodayCallLogItem[]>([]);
  const [callLogDate, setCallLogDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });

  // Guard against double-seeding (React StrictMode double-effect in dev).
  const seedAttempted = useRef(false);

  // Sync URL ?pipeline=... and ?deal=... on navigation so the target pipeline
  // and board view are always active when arriving from Template responses.
  useEffect(() => {
    if (initialPipelineParam) {
      setSelectedPipelineId(initialPipelineParam);
    }
    if (highlightDealId) {
      setViewMode("board");
    }
  }, [initialPipelineParam, highlightDealId]);

  const loadPipelines = useCallback(async () => {
    const { data, error } = await supabase
      .from("pipelines")
      .select("*")
      .order("created_at");
    if (error) {
      console.error("Failed to load pipelines:", error.message);
      return [];
    }
    return data ?? [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, accountRole, profile?.id]);

  const loadStages = useCallback(
    async (pipelineId: string) => {
      const { data } = await supabase
        .from("pipeline_stages")
        .select("*")
        .eq("pipeline_id", pipelineId)
        .order("position");
      return data ?? [];
    },
    [supabase],
  );

  const loadDeals = useCallback(
    async (pipelineId: string) => {
      let query = supabase
        .from("deals")
        .select("*, contact:contacts(*), assignee:profiles!deals_assigned_to_fkey(*)")
        .eq("pipeline_id", pipelineId);
      if (accountRole === "agent" && profile?.id) {
        query = query.eq("assigned_to", profile.id);
      }
      const { data } = await query.order("created_at", { ascending: false });
      return (data ?? []) as Deal[];
    },
    [supabase, accountRole, profile?.id],
  );

  const seedDefaultPipeline = useCallback(async (): Promise<Pipeline | null> => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return null;
    // pipelines.account_id is NOT NULL post-017 with no DB default.
    if (!accountId) return null;

    const { data: pipeline, error } = await supabase
      .from("pipelines")
      .insert({ user_id: user.id, account_id: accountId, name: t("defaultPipelineName") })
      .select()
      .single();

    if (error || !pipeline) {
      console.error("Failed to seed pipeline:", error?.message);
      return null;
    }

    const stagesPayload = SPEC_DEFAULT_STAGES.map((s) => ({
      pipeline_id: pipeline.id,
      name: t(`defaultStages.${s.nameKey}`),
      color: s.color,
      position: s.position,
    }));
    await supabase.from("pipeline_stages").insert(stagesPayload);

    return pipeline as Pipeline;
  }, [supabase, accountId, t]);

  // Initial load + seed-if-empty
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      let list = await loadPipelines();

      if (list.length === 0 && accountId && !seedAttempted.current) {
        seedAttempted.current = true;
        const seeded = await seedDefaultPipeline();
        if (seeded) list = await loadPipelines();
      }

      if (cancelled) return;
      setPipelines(list);
      if (list.length > 0) {
        setSelectedPipelineId((prev) =>
          prev && list.some((p) => p.id === prev) ? prev : list[0].id,
        );
      } else {
        setSelectedPipelineId("");
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadPipelines, seedDefaultPipeline, accountId]);

  // Load stages + deals whenever selected pipeline changes.
  // Clearing on no-selection is a legitimate sync with URL/prop
  // state; the load completion uses async setters inside promise
  // callbacks (not synchronous in the effect body).
  useEffect(() => {
    if (!selectedPipelineId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStages([]);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeals([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [s, d] = await Promise.all([
        loadStages(selectedPipelineId),
        loadDeals(selectedPipelineId),
      ]);
      if (cancelled) return;
      setStages(s);
      setDeals(d);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedPipelineId, loadStages, loadDeals]);

  const refreshPipelines = useCallback(async () => {
    const list = await loadPipelines();
    setPipelines(list);
    if (list.length === 0) setSelectedPipelineId("");
    else if (!list.some((p) => p.id === selectedPipelineId))
      setSelectedPipelineId(list[0].id);
  }, [loadPipelines, selectedPipelineId]);

  const refreshStages = useCallback(async () => {
    if (!selectedPipelineId) return;
    setStages(await loadStages(selectedPipelineId));
  }, [loadStages, selectedPipelineId]);

  const loadAllCallbacks = useCallback(async () => {
    const dayStart = new Date(`${callLogDate}T00:00:00`);
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);

    let dealsQuery = supabase
      .from("deals")
      .select("*, contact:contacts(*), assignee:profiles!deals_assigned_to_fkey(*)")
      .neq("status", "won")
      .neq("status", "lost");
    if (accountRole === "agent" && profile?.id) {
      dealsQuery = dealsQuery.eq("assigned_to", profile.id);
    }

    let notesQuery = supabase
      .from("contact_notes")
      .select("*, contact:contacts(name, phone)")
      .gte("created_at", dayStart.toISOString())
      .lt("created_at", dayEnd.toISOString())
      .order("created_at", { ascending: false });
    if (accountRole === "agent" && user?.id) {
      notesQuery = notesQuery.eq("user_id", user.id);
    }

    const [{ data: stageRows }, { data: dealRows }, { data: noteRows }, { data: profileRows }] =
      await Promise.all([
        supabase.from("pipeline_stages").select("*").order("position"),
        dealsQuery.order("created_at", { ascending: false }),
        notesQuery,
        supabase.from("profiles").select("id, user_id, full_name, email, account_role").order("full_name"),
      ]);
    setAllStages((stageRows ?? []) as PipelineStage[]);
    const loadedDeals = (dealRows ?? []) as Deal[];
    const missingConvContactIds = Array.from(
      new Set(
        loadedDeals
          .filter((d) => !d.conversation_id && d.contact_id)
          .map((d) => d.contact_id as string),
      ),
    );
    if (missingConvContactIds.length > 0) {
      const { data: convRows } = await supabase
        .from("conversations")
        .select("id, contact_id")
        .in("contact_id", missingConvContactIds)
        .order("last_message_at", { ascending: false });
      const convByContact = new Map<string, string>();
      for (const c of convRows ?? []) {
        const cid = c.contact_id as string | null;
        if (cid && !convByContact.has(cid)) {
          convByContact.set(cid, c.id as string);
        }
      }
      for (const d of loadedDeals) {
        if (!d.conversation_id && d.contact_id) {
          const foundConvId = convByContact.get(d.contact_id);
          if (foundConvId) d.conversation_id = foundConvId;
        }
      }
    }
    setAllDeals(loadedDeals);

    const authorMap = new Map<string, string>();
    const memberList: TeamMemberOption[] = [];
    for (const p of profileRows ?? []) {
      const label =
        (p.full_name as string | null) || (p.email as string | null) || "Team member";
      authorMap.set(p.user_id as string, label);
      if (p.account_role !== "viewer") {
        memberList.push({ id: p.id as string, label });
      }
    }
    setTeamMembers(memberList);
    const convByContactFromDeals = new Map<string, string>();
    for (const d of loadedDeals) {
      if (d.contact_id && d.conversation_id && !convByContactFromDeals.has(d.contact_id)) {
        convByContactFromDeals.set(d.contact_id, d.conversation_id);
      }
    }
    const mappedLogs: TodayCallLogItem[] = (noteRows ?? []).map((n) => {
      const cObj = n.contact as unknown as { name?: string | null; phone?: string | null } | null;
      const cid = n.contact_id as string;
      return {
        id: n.id as string,
        contact_id: cid,
        deal_id: ((n as Record<string, unknown>).deal_id as string | null) ?? null,
        contact_name: cObj?.name || cObj?.phone || "Unknown",
        contact_phone: cObj?.phone || "",
        conversation_id: convByContactFromDeals.get(cid) ?? null,
        author_name: authorMap.get(n.user_id as string) ?? "Team member",
        note_text: n.note_text as string,
        created_at: n.created_at as string,
      };
    });
    setTodayCallLogs(mappedLogs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, accountRole, profile?.id, user?.id, callLogDate]);

  useEffect(() => {
    if (viewMode !== "callbacks") return;
    let cancelled = false;
    (async () => {
      await loadAllCallbacks();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [viewMode, loadAllCallbacks]);

  const refreshDeals = useCallback(async () => {
    if (!selectedPipelineId) return;
    setDeals(await loadDeals(selectedPipelineId));
  }, [loadDeals, selectedPipelineId]);

  const handleDealMoved = useCallback(
    async (dealId: string, newStageId: string) => {
      // Optimistic update — board already animated; just persist.
      setDeals((prev) =>
        prev.map((d) => (d.id === dealId ? { ...d, stage_id: newStageId } : d)),
      );
      const { error } = await supabase
        .from("deals")
        .update({ stage_id: newStageId })
        .eq("id", dealId);
      if (error) {
        toast.error(t("toastFailedMoveDeal"));
        refreshDeals();
      }
    },
    [supabase, refreshDeals, t],
  );

  const handleAddDeal = useCallback(
    (stageId?: string) => {
      setEditingDeal(null);
      setDefaultStageId(stageId ?? stages[0]?.id ?? "");
      setDealFormOpen(true);
    },
    [stages],
  );

  const handleEditDeal = useCallback((deal: Deal) => {
    setEditingDeal(deal);
    setDefaultStageId(deal.stage_id);
    setDealFormOpen(true);
  }, []);

  async function handleCreatePipeline() {
    const name = newPipelineName.trim();
    if (!name) return;
    setCreating(true);

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      setCreating(false);
      return;
    }
    // pipelines.account_id is NOT NULL post-017 with no DB default.
    if (!accountId) {
      toast.error(t("toastNotLinkedToAccount"));
      setCreating(false);
      return;
    }

    const { data: pipeline, error } = await supabase
      .from("pipelines")
      .insert({ user_id: user.id, account_id: accountId, name })
      .select()
      .single();

    if (error || !pipeline) {
      toast.error(t("toastFailedCreatePipeline"));
      setCreating(false);
      return;
    }

    const stagesPayload = SPEC_DEFAULT_STAGES.map((s) => ({
      pipeline_id: pipeline.id,
      name: t(`defaultStages.${s.nameKey}`),
      color: s.color,
      position: s.position,
    }));
    await supabase.from("pipeline_stages").insert(stagesPayload);

    setNewPipelineName("");
    setNewPipelineOpen(false);
    setSelectedPipelineId(pipeline.id);
    await refreshPipelines();
    setCreating(false);
    toast.success(t("toastPipelineCreated"));
  }

  const selectedPipeline = pipelines.find((p) => p.id === selectedPipelineId);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-8 w-48 animate-pulse rounded bg-muted" />
          <div className="h-9 w-28 animate-pulse rounded-lg bg-muted" />
        </div>
        <div className="flex gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-96 w-72 animate-pulse rounded-xl bg-muted/50" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {/* Pipeline selector dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors data-[popup-open]:bg-muted"
            >
              <GitBranch className="h-4 w-4 text-primary" />
              <span className="font-semibold">
                {viewMode === "callbacks" && callbacksShowAll && pipelines.length > 1
                  ? "All Follow ups"
                  : selectedPipeline?.name ?? t("selectPipeline")}
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-64 border-border bg-popover text-popover-foreground"
            >
              {pipelines.length === 0 && (
                <DropdownMenuItem disabled className="text-muted-foreground">
                  {t("noPipelinesYet")}
                </DropdownMenuItem>
              )}
              {viewMode === "callbacks" && pipelines.length > 1 && (
                <DropdownMenuItem
                  onClick={() => setCallbacksShowAll(true)}
                  className={
                    callbacksShowAll ? "text-primary" : "text-popover-foreground"
                  }
                >
                  <GitBranch className="mr-2 h-3.5 w-3.5" />
                  All Follow ups
                </DropdownMenuItem>
              )}
              {pipelines.map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  onClick={() => {
                    setSelectedPipelineId(p.id);
                    setCallbacksShowAll(false);
                  }}
                  className={
                    !(viewMode === "callbacks" && callbacksShowAll) &&
                    p.id === selectedPipelineId
                      ? "text-primary"
                      : "text-popover-foreground"
                  }
                >
                  <GitBranch className="mr-2 h-3.5 w-3.5" />
                  {p.name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator className="bg-border" />
              {selectedPipeline && (
                <DropdownMenuItem
                  onClick={() => setSettingsOpen(true)}
                  className="text-popover-foreground"
                >
                  <Settings className="mr-2 h-3.5 w-3.5" />
                  {t("managePipelines")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center gap-2">
          {pipelines.length > 0 && (
            <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("board")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === "board"
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode("callbacks")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === "callbacks"
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <PhoneCall className="h-3.5 w-3.5" />
                Callbacks
              </button>
            </div>
          )}
          <GatedButton
            variant="outline"
            canAct={canEditSettings}
            gateReason={tGate("reasons.createPipelines")}
            onClick={() => setNewPipelineOpen(true)}
            className="border-border bg-card text-foreground hover:bg-muted"
          >
            <Plus className="mr-1 h-4 w-4" />
            {t("addPipeline")}
          </GatedButton>
          <GatedButton
            canAct={canCreateDeals}
            gateReason={tGate("reasons.createDeals")}
            disabled={!selectedPipelineId || stages.length === 0}
            onClick={() => handleAddDeal()}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="mr-1 h-4 w-4" />
            {t("addDeal")}
          </GatedButton>
        </div>
      </div>

      {/* Board */}
      {pipelines.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-20">
          <GitBranch className="h-12 w-12 text-muted-foreground" />
          <h3 className="mt-4 text-lg font-medium text-foreground">
            {t("noPipelinesYet")}
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("createToStartTracking")}
          </p>
          <GatedButton
            canAct={canEditSettings}
            gateReason={tGate("reasons.createPipelines")}
            onClick={() => setNewPipelineOpen(true)}
            className="mt-4 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="mr-1 h-4 w-4" />
            {t("createPipeline")}
          </GatedButton>
        </div>
      ) : (
        <>
          <PipelineAnalytics
            stages={
              viewMode === "callbacks" && callbacksShowAll && allStages.length > 0
                ? allStages
                : stages
            }
            deals={
              viewMode === "callbacks" && callbacksShowAll
                ? allDeals
                : deals
            }
          />
          {viewMode === "board" ? (
            <PipelineBoard
              stages={stages}
              deals={deals}
              highlightedDealId={highlightDealId}
              onDealMoved={handleDealMoved}
              onAddDeal={handleAddDeal}
              onEditDeal={handleEditDeal}
            />
          ) : (
            <CallbacksTable
              deals={allDeals}
              stages={allStages}
              pipelines={pipelines}
              members={teamMembers}
              todayCallLogs={todayCallLogs}
              callLogDate={callLogDate}
              onCallLogDateChange={setCallLogDate}
              initialFilter={initialFilter}
              initialAssigneeFilter={initialAssigneeFilter}
              selectedPipelineId={
                callbacksShowAll && pipelines.length > 1 ? "all" : selectedPipelineId
              }
              onEditDeal={handleEditDeal}
              onBulkAssign={async (dealIds, assigneeIds) => {
                if (dealIds.length === 0) return;
                if (assigneeIds.length <= 1) {
                  const target = assigneeIds[0] ?? null;
                  const { error } = await supabase
                    .from("deals")
                    .update({ assigned_to: target })
                    .in("id", dealIds);
                  if (error) {
                    toast.error("Failed to bulk assign");
                    return;
                  }
                } else {
                  await Promise.all(
                    dealIds.map((id, idx) =>
                      supabase
                        .from("deals")
                        .update({
                          assigned_to: assigneeIds[idx % assigneeIds.length],
                        })
                        .eq("id", id),
                    ),
                  );
                }
                toast.success(`Assigned ${dealIds.length} follow-ups`);
                await loadAllCallbacks();
              }}
              onStageChange={async (deal, newStageId) => {
                if (deal.stage_id === newStageId) return;
                setAllDeals((prev) =>
                  prev.map((d) =>
                    d.id === deal.id ? { ...d, stage_id: newStageId } : d,
                  ),
                );
                setDeals((prev) =>
                  prev.map((d) =>
                    d.id === deal.id ? { ...d, stage_id: newStageId } : d,
                  ),
                );
                const { error } = await supabase
                  .from("deals")
                  .update({ stage_id: newStageId })
                  .eq("id", deal.id);
                if (error) {
                  toast.error(t("toastFailedMoveDeal"));
                  void loadAllCallbacks();
                  return;
                }
                const stageName = allStages.find((s) => s.id === newStageId)?.name;
                if (stageName && deal.contact_id) {
                  await supabase
                    .from("contacts")
                    .update({ follow_up: stageName })
                    .eq("id", deal.contact_id);
                }
                toast.success(`Moved to ${stageName ?? "new stage"}`);
              }}
            />
          )}
        </>
      )}

      {/* New Pipeline Dialog */}
      <Dialog open={newPipelineOpen} onOpenChange={setNewPipelineOpen}>
        <DialogContent className="sm:max-w-sm bg-popover border-border">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">{t("newPipeline")}</DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <Label className="text-muted-foreground">{t("pipelineName")}</Label>
            <Input
              value={newPipelineName}
              onChange={(e) => setNewPipelineName(e.target.value)}
              placeholder={t("pipelineNamePlaceholder")}
              className="mt-2 bg-muted border-border text-foreground"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreatePipeline();
              }}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              {t("defaultStagesDesc")}
            </p>
          </div>
          <DialogFooter className="bg-popover/50 border-border">
            <Button
              variant="outline"
              onClick={() => setNewPipelineOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t("cancel")}
            </Button>
            <Button
              onClick={handleCreatePipeline}
              disabled={creating || !newPipelineName.trim()}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {creating ? t("creating") : t("createPipelineBtn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pipeline Settings */}
      {selectedPipeline && (
        <PipelineSettings
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          pipeline={selectedPipeline}
          stages={stages}
          onPipelinesChanged={refreshPipelines}
          onStagesChanged={refreshStages}
          onCreateNewPipeline={() => {
            setSettingsOpen(false);
            setNewPipelineOpen(true);
          }}
        />
      )}

      {/* Deal Form (Sheet) */}
      <DealForm
        open={dealFormOpen}
        onOpenChange={setDealFormOpen}
        deal={editingDeal}
        pipelineId={editingDeal?.pipeline_id ?? selectedPipelineId}
        stages={
          editingDeal && allStages.length > 0
            ? allStages.filter((s) => s.pipeline_id === editingDeal.pipeline_id)
            : stages
        }
        defaultStageId={defaultStageId}
        onSaved={() => {
          refreshDeals();
          if (viewMode === "callbacks") {
            void loadAllCallbacks();
          }
        }}
      />
    </div>
  );
}
