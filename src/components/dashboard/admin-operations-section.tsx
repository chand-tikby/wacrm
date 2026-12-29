'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Calendar, CheckCircle2, FileText, GitBranch, MessageSquare, Phone, PhoneCall, Send, Trophy, Zap } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { OverviewRange } from '@/lib/dashboard/overview'

interface DealRow {
  id: string
  title: string
  notes: string | null
  pipeline_id: string
  stage_id: string
  conversation_id: string | null
  assigned_to: string | null
  status: string | null
  expected_close_date: string | null
  updated_at: string | null
  created_at: string
  contact?: { name: string | null; phone: string | null } | null
}

interface StageRow {
  id: string
  name: string
  color: string
}

interface PipelineRow {
  id: string
  name: string
}

interface ProfileRow {
  id: string
  user_id: string
  full_name: string | null
  email: string | null
  account_role: string | null
}

interface BroadcastRow {
  id: string
  name: string
  template_name: string
  status: string
  total_recipients: number | null
  sent_count: number | null
  delivered_count: number | null
  read_count: number | null
  replied_count: number | null
  failed_count: number | null
  created_at: string
  updated_at: string | null
}

interface NoteRow {
  id: string
  contact_id: string
  user_id: string
  note_text: string
  created_at: string
  contact?: { name: string | null; phone: string | null } | null
}

function localTodayStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function AdminOperationsSection({
  range,
  readOnly = false,
}: {
  range: OverviewRange
  readOnly?: boolean
}) {
  const [loading, setLoading] = useState(true)
  const [deals, setDeals] = useState<DealRow[]>([])
  const [profiles, setProfiles] = useState<ProfileRow[]>([])
  const [stages, setStages] = useState<StageRow[]>([])
  const [pipelines, setPipelines] = useState<PipelineRow[]>([])
  const [todayNotes, setTodayNotes] = useState<NoteRow[]>([])
  const [broadcasts, setBroadcasts] = useState<BroadcastRow[]>([])
  const [templatesSent, setTemplatesSent] = useState(0)
  const [templatesReplied, setTemplatesReplied] = useState(0)
  const [resourceCounts, setResourceCounts] = useState({
    activeTemplates: 0,
    pendingTemplates: 0,
    rejectedTemplates: 0,
    totalTemplates: 0,
    activeFlows: 0,
    totalFlows: 0,
    activeAutomations: 0,
    totalAutomations: 0,
  })

  useEffect(() => {
    let cancelled = false
    const supabase = createClient()
    const sinceIso = new Date(
      Date.now() - range * 24 * 60 * 60 * 1000,
    ).toISOString()
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)

    ;(async () => {
      setLoading(true)
      const [
        { data: dealRows },
        { data: profileRows },
        { data: stageRows },
        { data: pipelineRows },
        { data: noteRows },
        { count: msgTplCount },
        { data: brRows },
        { data: broadcastListRows },
        { data: tplStatusRows },
        { data: flowStatusRows },
        { data: autoStatusRows },
      ] = await Promise.all([
        supabase
          .from('deals')
          .select('id, title, notes, pipeline_id, stage_id, conversation_id, assigned_to, status, expected_close_date, updated_at, created_at, contact:contacts(name, phone)')
          .order('created_at', { ascending: false }),
        supabase
          .from('profiles')
          .select('id, user_id, full_name, email, account_role')
          .order('full_name'),
        supabase.from('pipeline_stages').select('id, name, color'),
        supabase.from('pipelines').select('id, name'),
        supabase
          .from('contact_notes')
          .select('id, contact_id, user_id, note_text, created_at, contact:contacts(name, phone)')
          .gte('created_at', startOfToday.toISOString())
          .order('created_at', { ascending: false }),
        supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('sender_type', 'agent')
          .eq('content_type', 'template')
          .gte('created_at', sinceIso),
        supabase
          .from('broadcast_recipients')
          .select('status')
          .in('status', ['sent', 'delivered', 'read', 'replied'])
          .gte('created_at', sinceIso),
        supabase
          .from('broadcasts')
          .select('id, name, template_name, status, total_recipients, sent_count, delivered_count, read_count, replied_count, failed_count, created_at, updated_at')
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false }),
        supabase.from('message_templates').select('status'),
        supabase.from('flows').select('status'),
        supabase.from('automations').select('is_active'),
      ])
      if (cancelled) return

      setDeals((dealRows ?? []) as unknown as DealRow[])
      setProfiles((profileRows ?? []) as ProfileRow[])
      setStages((stageRows ?? []) as StageRow[])
      setPipelines((pipelineRows ?? []) as PipelineRow[])
      setTodayNotes((noteRows ?? []) as unknown as NoteRow[])
      setBroadcasts((broadcastListRows ?? []) as BroadcastRow[])

      const tplRowsList = (tplStatusRows ?? []) as Array<{ status: string | null }>
      const flowRowsList = (flowStatusRows ?? []) as Array<{ status: string | null }>
      const autoRowsList = (autoStatusRows ?? []) as Array<{ is_active: boolean | null }>
      setResourceCounts({
        activeTemplates: tplRowsList.filter((t) => t.status === 'APPROVED').length,
        pendingTemplates: tplRowsList.filter((t) => t.status === 'PENDING').length,
        rejectedTemplates: tplRowsList.filter((t) => t.status === 'REJECTED').length,
        totalTemplates: tplRowsList.length,
        activeFlows: flowRowsList.filter((f) => f.status === 'active').length,
        totalFlows: flowRowsList.length,
        activeAutomations: autoRowsList.filter((a) => Boolean(a.is_active)).length,
        totalAutomations: autoRowsList.length,
      })

      const brList = (brRows ?? []) as Array<{ status: string }>
      const brReplied = brList.filter((b) => b.status === 'replied').length
      setTemplatesSent((msgTplCount ?? 0) + brList.length)
      setTemplatesReplied(brReplied)
      setLoading(false)
    })()

    return () => {
      cancelled = true
    }
  }, [range])

  const todayStr = localTodayStr()
  const sinceMs = Date.now() - range * 24 * 60 * 60 * 1000

  const metrics = useMemo(() => {
    const openDeals = deals.filter(
      (d) => d.status !== 'won' && d.status !== 'lost',
    )
    const dueTodayCount = openDeals.filter(
      (d) => d.expected_close_date?.slice(0, 10) === todayStr,
    ).length
    const overdueCount = openDeals.filter(
      (d) =>
        d.expected_close_date && d.expected_close_date.slice(0, 10) < todayStr,
    ).length
    const wonInRange = deals.filter((d) => {
      if (d.status !== 'won') return false
      const ts = new Date(d.updated_at ?? d.created_at).getTime()
      return ts >= sinceMs
    }).length

    const uniqueCalledContacts = new Set(
      todayNotes.map((n) => n.contact_id).filter(Boolean),
    ).size

    const replyRate =
      templatesSent > 0
        ? Math.round((templatesReplied / templatesSent) * 1000) / 10
        : 0

    return {
      openCount: openDeals.length,
      dueTodayCount,
      overdueCount,
      wonInRange,
      uniqueCalledContacts,
      totalCallLogsToday: todayNotes.length,
      replyRate,
    }
  }, [deals, todayNotes, todayStr, sinceMs, templatesSent, templatesReplied])

  const teamRows = useMemo(() => {
    const callsByUserId = new Map<string, Set<string>>()
    for (const n of todayNotes) {
      if (!n.user_id || !n.contact_id) continue
      const set = callsByUserId.get(n.user_id) ?? new Set<string>()
      set.add(n.contact_id)
      callsByUserId.set(n.user_id, set)
    }

    const rows = profiles
      .filter((p) => p.account_role !== 'viewer')
      .map((p) => {
        const myOpen = deals.filter(
          (d) =>
            d.assigned_to === p.id && d.status !== 'won' && d.status !== 'lost',
        )
        const myDueToday = myOpen.filter(
          (d) => d.expected_close_date?.slice(0, 10) === todayStr,
        ).length
        const myWon = deals.filter((d) => {
          if (d.assigned_to !== p.id || d.status !== 'won') return false
          const ts = new Date(d.updated_at ?? d.created_at).getTime()
          return ts >= sinceMs
        }).length
        const myCalledToday = callsByUserId.get(p.user_id)?.size ?? 0

        return {
          id: p.id,
          name: p.full_name || p.email || 'Member',
          role: p.account_role || 'agent',
          assignedOpen: myOpen.length,
          dueToday: myDueToday,
          calledToday: myCalledToday,
          won: myWon,
        }
      })

    const unassignedOpen = deals.filter(
      (d) => !d.assigned_to && d.status !== 'won' && d.status !== 'lost',
    )
    const unassignedDueToday = unassignedOpen.filter(
      (d) => d.expected_close_date?.slice(0, 10) === todayStr,
    ).length

    return { rows, unassignedCount: unassignedOpen.length, unassignedDueToday }
  }, [profiles, deals, todayNotes, todayStr, sinceMs])

  const lookupMaps = useMemo(() => {
    const stageMap = new Map(stages.map((s) => [s.id, s]))
    const pipelineMap = new Map(pipelines.map((p) => [p.id, p.name]))
    const profileById = new Map(
      profiles.map((p) => [p.id, p.full_name || p.email || 'Member']),
    )
    const profileByUserId = new Map(
      profiles.map((p) => [p.user_id, p.full_name || p.email || 'Member']),
    )
    return { stageMap, pipelineMap, profileById, profileByUserId }
  }, [stages, pipelines, profiles])

  const dueAndOverdueDeals = useMemo(
    () =>
      deals
        .filter(
          (d) =>
            d.status !== 'won' &&
            d.status !== 'lost' &&
            d.expected_close_date &&
            d.expected_close_date.slice(0, 10) <= todayStr,
        )
        .sort((a, b) =>
          (a.expected_close_date ?? '').localeCompare(
            b.expected_close_date ?? '',
          ),
        ),
    [deals, todayStr],
  )

  const unassignedDeals = useMemo(
    () =>
      deals.filter(
        (d) => !d.assigned_to && d.status !== 'won' && d.status !== 'lost',
      ),
    [deals],
  )

  const kpis = [
    {
      label: 'Templates Sent',
      value: loading ? '—' : templatesSent.toLocaleString(),
      sub: loading
        ? ''
        : `${templatesReplied} broadcast replies (${metrics.replyRate}%)`,
      href: '/reports',
      icon: Send,
      tone: 'text-primary',
      bg: 'bg-primary/10',
    },
    {
      label: 'Follow-ups Due Today',
      value: loading ? '—' : String(metrics.dueTodayCount),
      sub: loading
        ? ''
        : `${metrics.overdueCount} overdue · ${metrics.openCount} open total`,
      href: '/follow-up?view=callbacks&filter=today',
      icon: Calendar,
      tone: 'text-amber-400',
      bg: 'bg-amber-500/10',
    },
    {
      label: 'Calls Logged Today',
      value: loading ? '—' : String(metrics.uniqueCalledContacts),
      sub: loading
        ? ''
        : `${metrics.totalCallLogsToday} call ${metrics.totalCallLogsToday === 1 ? 'note' : 'notes'} logged`,
      href: '/follow-up?view=callbacks&filter=called_today',
      icon: PhoneCall,
      tone: 'text-emerald-400',
      bg: 'bg-emerald-500/10',
    },
    {
      label: 'Converted / Won',
      value: loading ? '—' : String(metrics.wonInRange),
      sub: `Last ${range} ${range === 1 ? 'day' : 'days'}`,
      href: '/follow-up',
      icon: Trophy,
      tone: 'text-sky-400',
      bg: 'bg-sky-500/10',
    },
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => {
          const Icon = k.icon
          return (
            <Link
              key={k.label}
              href={k.href}
              className="flex items-start justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
            >
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  {k.label}
                </p>
                <p className="mt-1.5 text-2xl font-semibold tabular-nums text-foreground">
                  {k.value}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{k.sub}</p>
              </div>
              <div
                className={`flex size-9 items-center justify-center rounded-lg ${k.bg} ${k.tone}`}
              >
                <Icon className="size-4" />
              </div>
            </Link>
          )
        })}
      </div>

      {!readOnly && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            {
              label: 'Active Templates',
              value: loading ? '—' : String(resourceCounts.activeTemplates),
              sub: loading
                ? ''
                : `${resourceCounts.activeTemplates} accepted · ${resourceCounts.pendingTemplates} pending · ${resourceCounts.rejectedTemplates} rejected`,
              href: '/templates',
              icon: FileText,
              tone: 'text-violet-400',
              bg: 'bg-violet-500/10',
            },
            {
              label: 'Active Flows',
              value: loading ? '—' : String(resourceCounts.activeFlows),
              sub: loading ? '' : `${resourceCounts.totalFlows} total flows`,
              href: '/flows',
              icon: GitBranch,
              tone: 'text-emerald-400',
              bg: 'bg-emerald-500/10',
            },
            {
              label: 'Active Automations',
              value: loading ? '—' : String(resourceCounts.activeAutomations),
              sub: loading
                ? ''
                : `${resourceCounts.totalAutomations} total automations`,
              href: '/automations',
              icon: Zap,
              tone: 'text-amber-400',
              bg: 'bg-amber-500/10',
            },
          ].map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.label}
                href={item.href}
                className="flex items-start justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
              >
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    {item.label}
                  </p>
                  <p className="mt-1.5 text-2xl font-semibold tabular-nums text-foreground">
                    {item.value}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.sub}
                  </p>
                </div>
                <div
                  className={`flex size-9 items-center justify-center rounded-lg ${item.bg} ${item.tone}`}
                >
                  <Icon className="size-4" />
                </div>
              </Link>
            )
          })}
        </div>
      )}

      {!readOnly && (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Team Follow-up &amp; Call Tracker
              </h3>
              <p className="text-xs text-muted-foreground">
                Assigned workload and today&apos;s calling progress per team member
              </p>
            </div>
            <Link
              href="/follow-up?view=callbacks"
              className="text-xs font-medium text-primary hover:underline"
            >
              Manage Follow ups →
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Member</th>
                  <th className="px-4 py-2.5 text-right">Assigned Open</th>
                  <th className="px-4 py-2.5 text-right">Due Today</th>
                  <th className="px-4 py-2.5 text-right">Called Today</th>
                  <th className="px-4 py-2.5 text-right">Won ({range}d)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {teamRows.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">
                          {r.name}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] capitalize text-muted-foreground">
                          {r.role}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-foreground">
                      {r.assignedOpen}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      <span
                        className={
                          r.dueToday > 0
                            ? 'font-medium text-amber-400'
                            : 'text-muted-foreground'
                        }
                      >
                        {r.dueToday}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        {r.calledToday}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-foreground">
                      {r.won}
                    </td>
                  </tr>
                ))}
                {teamRows.unassignedCount > 0 && (
                  <tr className="bg-amber-500/5 hover:bg-amber-500/10">
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-amber-400">
                        Unassigned Leads
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium tabular-nums text-amber-400">
                      {teamRows.unassignedCount}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-amber-400">
                      {teamRows.unassignedDueToday}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">
                      —
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">
                      —
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!readOnly && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Card 1: Due Today & Overdue */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Due Today &amp; Overdue
                </h3>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {dueAndOverdueDeals.length}
                </span>
              </div>
              <Link
                href={
                  metrics.dueTodayCount > 0
                    ? '/follow-up?view=callbacks&filter=today'
                    : metrics.overdueCount > 0
                      ? '/follow-up?view=callbacks&filter=overdue'
                      : '/follow-up?view=callbacks'
                }
                className="text-xs font-medium text-primary hover:underline"
              >
                Open Follow up →
              </Link>
            </div>
            {dueAndOverdueDeals.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No follow-ups due today or overdue.
              </div>
            ) : (
              <>
                <div className="max-h-64 divide-y divide-border/60 overflow-y-auto">
                {dueAndOverdueDeals.slice(0, 10).map((deal) => {
                  const contactLabel =
                    deal.contact?.name || deal.contact?.phone || deal.title
                  const phone = deal.contact?.phone ?? ''
                  const stage = lookupMaps.stageMap.get(deal.stage_id)
                  const pipeName =
                    lookupMaps.pipelineMap.get(deal.pipeline_id) ?? ''
                  const assigneeName = deal.assigned_to
                    ? lookupMaps.profileById.get(deal.assigned_to) ?? 'Assigned'
                    : 'Unassigned'
                  const dateStr = deal.expected_close_date?.slice(0, 10) ?? null
                  const isOverdue = Boolean(dateStr && dateStr < todayStr)
                  const chatHref = deal.conversation_id
                    ? `/inbox?c=${deal.conversation_id}`
                    : '/inbox'

                  return (
                    <div
                      key={deal.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/30"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {contactLabel}
                          </span>
                          {stage && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-foreground"
                              style={{
                                backgroundColor: `${stage.color}22`,
                                border: `1px solid ${stage.color}55`,
                              }}
                            >
                              {pipeName ? `${pipeName} · ` : ''}
                              {stage.name}
                            </span>
                          )}
                          <span
                            className={`text-[11px] ${
                              deal.assigned_to
                                ? 'text-muted-foreground'
                                : 'font-medium text-amber-400'
                            }`}
                          >
                            {assigneeName}
                          </span>
                          {dateStr && (
                            <span
                              className={`text-[11px] ${
                                isOverdue
                                  ? 'font-medium text-rose-400'
                                  : 'text-amber-400'
                              }`}
                            >
                              {isOverdue ? `Overdue (${dateStr})` : 'Today'}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {deal.notes || deal.title}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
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
                      </div>
                    </div>
                  )
                })}
              </div>
              {dueAndOverdueDeals.length > 10 && (
                <div className="border-t border-border bg-muted/20 px-4 py-2 text-center text-xs text-muted-foreground">
                  Showing top 10 of {dueAndOverdueDeals.length} ·{' '}
                  <Link
                    href={
                      metrics.dueTodayCount > 0
                        ? '/follow-up?view=callbacks&filter=today'
                        : metrics.overdueCount > 0
                          ? '/follow-up?view=callbacks&filter=overdue'
                          : '/follow-up?view=callbacks'
                    }
                    className="font-medium text-primary hover:underline"
                  >
                    View all {dueAndOverdueDeals.length} in Follow up →
                  </Link>
                </div>
              )}
              </>
            )}
          </div>

          {/* Card 2: Unassigned Leads */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Unassigned Leads
                </h3>
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                  {unassignedDeals.length}
                </span>
              </div>
              <Link
                href="/follow-up?view=callbacks&assignee=unassigned"
                className="text-xs font-medium text-primary hover:underline"
              >
                Assign in Follow up →
              </Link>
            </div>
            {unassignedDeals.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                All open follow-ups are assigned.
              </div>
            ) : (
              <>
                <div className="max-h-64 divide-y divide-border/60 overflow-y-auto">
                {unassignedDeals.slice(0, 10).map((deal) => {
                  const contactLabel =
                    deal.contact?.name || deal.contact?.phone || deal.title
                  const phone = deal.contact?.phone ?? ''
                  const stage = lookupMaps.stageMap.get(deal.stage_id)
                  const pipeName =
                    lookupMaps.pipelineMap.get(deal.pipeline_id) ?? ''
                  const chatHref = deal.conversation_id
                    ? `/inbox?c=${deal.conversation_id}`
                    : '/inbox'

                  return (
                    <div
                      key={deal.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/30"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {contactLabel}
                          </span>
                          {stage && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-foreground"
                              style={{
                                backgroundColor: `${stage.color}22`,
                                border: `1px solid ${stage.color}55`,
                              }}
                            >
                              {pipeName ? `${pipeName} · ` : ''}
                              {stage.name}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {deal.notes || deal.title}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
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
                      </div>
                    </div>
                  )
                })}
              </div>
              {unassignedDeals.length > 10 && (
                <div className="border-t border-border bg-muted/20 px-4 py-2 text-center text-xs text-muted-foreground">
                  Showing top 10 of {unassignedDeals.length} ·{' '}
                  <Link
                    href="/follow-up?view=callbacks&assignee=unassigned"
                    className="font-medium text-primary hover:underline"
                  >
                    View all {unassignedDeals.length} in Follow up →
                  </Link>
                </div>
              )}
              </>
            )}
          </div>

          {/* Card 3: Today's Call Logs */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Today&apos;s Call Logs
                </h3>
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                  {todayNotes.length}
                </span>
              </div>
              <Link
                href="/follow-up?view=callbacks&filter=called_today"
                className="text-xs font-medium text-primary hover:underline"
              >
                Open Follow up →
              </Link>
            </div>
            {todayNotes.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No call notes logged today yet.
              </div>
            ) : (
              <div className="max-h-64 divide-y divide-border/60 overflow-y-auto">
                {todayNotes.slice(0, 10).map((note) => {
                  const contactLabel =
                    note.contact?.name || note.contact?.phone || 'Unknown'
                  const phone = note.contact?.phone ?? ''
                  const author =
                    lookupMaps.profileByUserId.get(note.user_id) ?? 'Member'
                  const timeStr = new Date(note.created_at).toLocaleTimeString(
                    undefined,
                    { hour: '2-digit', minute: '2-digit' },
                  )
                  return (
                    <div
                      key={note.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/30"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium text-foreground">
                            {contactLabel}
                          </span>
                          {phone && (
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {phone}
                            </span>
                          )}
                          <span className="text-[11px] text-muted-foreground">
                            · <strong className="text-foreground">{author}</strong> at {timeStr}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          {note.note_text}
                        </p>
                      </div>
                      {phone && (
                        <a
                          href={`tel:${phone}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-muted"
                        >
                          <Phone className="h-3 w-3 text-emerald-400" />
                          Call
                        </a>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Card 4: Broadcasts in range */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Broadcasts ({range}d)
                </h3>
                <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-400">
                  {broadcasts.length}
                </span>
              </div>
              <Link
                href="/broadcasts"
                className="text-xs font-medium text-primary hover:underline"
              >
                Open Broadcasts →
              </Link>
            </div>
            {broadcasts.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No broadcasts sent in the last {range}{' '}
                {range === 1 ? 'day' : 'days'}.
              </div>
            ) : (
              <div className="max-h-64 overflow-x-auto overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/40 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Broadcast / Template</th>
                      <th className="px-3 py-2.5 text-right">Sent</th>
                      <th className="px-3 py-2.5 text-right">Delivered</th>
                      <th className="px-3 py-2.5 text-right">Responded</th>
                      <th className="px-4 py-2.5 text-right">Responses</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {broadcasts.slice(0, 10).map((br) => {
                      const sent = br.sent_count ?? br.total_recipients ?? 0
                      const delivered = br.delivered_count ?? 0
                      const replied = br.replied_count ?? 0
                      const replyPct =
                        sent > 0 ? Math.round((replied / sent) * 1000) / 10 : 0
                      const dateStr = new Date(br.created_at).toLocaleDateString(
                        undefined,
                        { day: '2-digit', month: 'short' },
                      )
                      return (
                        <tr key={br.id} className="hover:bg-muted/30">
                          <td className="px-4 py-2.5">
                            <Link
                              href={`/broadcasts/${br.id}`}
                              className="font-medium text-foreground hover:text-primary"
                            >
                              {br.name}
                            </Link>
                            <div className="text-[11px] text-muted-foreground">
                              {br.template_name} · {dateStr}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                            {sent}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                            {delivered}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            <span className="font-medium text-emerald-400">
                              {replied} ({replyPct}%)
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Link
                              href={`/reports?template=${encodeURIComponent(br.template_name)}&days=${range}`}
                              className="text-xs font-medium text-primary hover:underline"
                            >
                              View →
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

