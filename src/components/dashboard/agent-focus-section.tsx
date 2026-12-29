'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Calendar, CheckCircle2, Clock, MessageSquare, Phone, Users } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/use-auth'
import type { Deal, PipelineStage } from '@/types'

function localTodayStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

interface AgentCallLog {
  id: string
  contact_id: string
  contact_name: string
  contact_phone: string
  note_text: string
  created_at: string
}

export function AgentFocusSection() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [deals, setDeals] = useState<Deal[]>([])
  const [stageById, setStageById] = useState<Map<string, PipelineStage>>(new Map())
  const [pipelineById, setPipelineById] = useState<Map<string, string>>(new Map())
  const [todayCallLogs, setTodayCallLogs] = useState<AgentCallLog[]>([])
  const [calledTodayCount, setCalledTodayCount] = useState(0)

  useEffect(() => {
    if (!profile?.id || !user?.id) return
    let cancelled = false
    const supabase = createClient()
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)

    ;(async () => {
      const [{ data: dealRows }, { data: stageRows }, { data: pipeRows }, { data: noteRows }] =
        await Promise.all([
          supabase
            .from('deals')
            .select('*, contact:contacts(*)')
            .eq('assigned_to', profile.id)
            .neq('status', 'won')
            .neq('status', 'lost')
            .order('expected_close_date', { ascending: true, nullsFirst: false })
            .order('created_at', { ascending: false }),
          supabase.from('pipeline_stages').select('*'),
          supabase.from('pipelines').select('id, name'),
          supabase
            .from('contact_notes')
            .select('id, contact_id, note_text, created_at, contact:contacts(name, phone)')
            .eq('user_id', user.id)
            .gte('created_at', startOfToday.toISOString())
            .order('created_at', { ascending: false }),
        ])
      if (cancelled) return

      setDeals((dealRows ?? []) as Deal[])
      const map = new Map<string, PipelineStage>()
      for (const s of (stageRows ?? []) as PipelineStage[]) {
        map.set(s.id, s)
      }
      setStageById(map)
      const pMap = new Map<string, string>()
      for (const p of (pipeRows ?? []) as Array<{ id: string; name: string }>) {
        pMap.set(p.id, p.name)
      }
      setPipelineById(pMap)

      const logs: AgentCallLog[] = (noteRows ?? []).map((n) => {
        const cObj = n.contact as unknown as { name?: string | null; phone?: string | null } | null
        return {
          id: n.id as string,
          contact_id: n.contact_id as string,
          contact_name: cObj?.name || cObj?.phone || 'Unknown',
          contact_phone: cObj?.phone || '',
          note_text: n.note_text as string,
          created_at: n.created_at as string,
        }
      })
      setTodayCallLogs(logs)
      const uniqueContacts = new Set(logs.map((l) => l.contact_id).filter(Boolean))
      setCalledTodayCount(uniqueContacts.size)
      setLoading(false)
    })()

    return () => {
      cancelled = true
    }
  }, [profile?.id, user?.id])

  const todayStr = localTodayStr()
  const dueToday = deals.filter(
    (d) => d.expected_close_date?.slice(0, 10) === todayStr,
  )
  const overdue = deals.filter(
    (d) =>
      d.expected_close_date &&
      d.expected_close_date.slice(0, 10) < todayStr,
  )

  const cards = [
    {
      label: 'Assigned to Me',
      value: deals.length,
      href: '/follow-up?view=callbacks',
      icon: Users,
      tone: 'text-primary',
      bg: 'bg-primary/10',
    },
    {
      label: 'Due Today',
      value: dueToday.length,
      href: '/follow-up?view=callbacks&filter=today',
      icon: Calendar,
      tone: 'text-amber-400',
      bg: 'bg-amber-500/10',
    },
    {
      label: 'Overdue',
      value: overdue.length,
      href: '/follow-up?view=callbacks&filter=overdue',
      icon: Clock,
      tone: 'text-rose-400',
      bg: 'bg-rose-500/10',
    },
    {
      label: 'Called Today',
      value: calledTodayCount,
      href: '/follow-up?view=callbacks&filter=called_today',
      icon: CheckCircle2,
      tone: 'text-emerald-400',
      bg: 'bg-emerald-500/10',
    },
  ]

  const topCallbacks = deals.slice(0, 10)

  const stageBreakdown = (() => {
    const counts = new Map<string, { label: string; color: string; count: number }>()
    for (const d of deals) {
      const stage = stageById.get(d.stage_id)
      const pipe = pipelineById.get(d.pipeline_id)
      const label = stage ? `${pipe ? `${pipe} · ` : ''}${stage.name}` : 'Unknown'
      const cur = counts.get(d.stage_id)
      if (cur) cur.count += 1
      else counts.set(d.stage_id, { label, color: stage?.color ?? '#8b5cf6', count: 1 })
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count)
  })()

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon
          return (
            <Link
              key={c.label}
              href={c.href}
              className="flex items-center justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
            >
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  {c.label}
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {loading ? '—' : c.value}
                </p>
              </div>
              <div
                className={`flex size-9 items-center justify-center rounded-lg ${c.bg} ${c.tone}`}
              >
                <Icon className="size-4" />
              </div>
            </Link>
          )
        })}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              My Follow-up Queue
            </h3>
            <p className="text-xs text-muted-foreground">
              Your assigned leads sorted by callback date
            </p>
          </div>
          <Link
            href="/follow-up"
            className="text-xs font-medium text-primary hover:underline"
          >
            Open Follow up →
          </Link>
        </div>

        {loading ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Loading your follow-ups...
          </div>
        ) : topCallbacks.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            No follow-ups assigned to you yet.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {topCallbacks.map((deal) => {
              const stage = stageById.get(deal.stage_id)
              const phone = deal.contact?.phone ?? ''
              const name = deal.contact?.name || phone || deal.title
              const dateStr = deal.expected_close_date?.slice(0, 10) ?? null
              const isOverdue = Boolean(dateStr && dateStr < todayStr)
              const isToday = dateStr === todayStr
              const chatHref = deal.conversation_id
                ? `/inbox?c=${deal.conversation_id}`
                : '/inbox'

              return (
                <div
                  key={deal.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/30"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {name}
                      </span>
                      {stage && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-foreground"
                          style={{
                            backgroundColor: `${stage.color}22`,
                            border: `1px solid ${stage.color}55`,
                          }}
                        >
                          {stage.name}
                        </span>
                      )}
                      {dateStr && (
                        <span
                          className={`text-[11px] font-medium ${
                            isOverdue
                              ? 'text-rose-400'
                              : isToday
                                ? 'text-amber-400'
                                : 'text-muted-foreground'
                          }`}
                        >
                          {isToday
                            ? 'Due Today'
                            : isOverdue
                              ? `Overdue (${dateStr})`
                              : dateStr}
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
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        <Phone className="h-3 w-3 text-emerald-400" />
                        Call
                      </a>
                    )}
                    <Link
                      href={chatHref}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      <MessageSquare className="h-3 w-3 text-primary" />
                      Chat
                    </Link>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* My Today's Call Logs */}
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                My Today&apos;s Call Logs
              </h3>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                {todayCallLogs.length}
              </span>
            </div>
            <Link
              href="/follow-up?view=callbacks&filter=called_today"
              className="text-xs font-medium text-primary hover:underline"
            >
              View all →
            </Link>
          </div>
          {todayCallLogs.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              No calls logged by you today yet.
            </div>
          ) : (
            <div className="max-h-64 divide-y divide-border/60 overflow-y-auto">
              {todayCallLogs.slice(0, 10).map((log) => {
                const timeStr = new Date(log.created_at).toLocaleTimeString(
                  undefined,
                  { hour: '2-digit', minute: '2-digit' },
                )
                return (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/30"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-medium text-foreground">
                          {log.contact_name}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {timeStr}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {log.note_text}
                      </p>
                    </div>
                    {log.contact_phone && (
                      <a
                        href={`tel:${log.contact_phone}`}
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

        {/* My Follow-ups by Stage */}
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                My Follow-ups by Stage
              </h3>
              <p className="text-xs text-muted-foreground">
                Only leads assigned to you
              </p>
            </div>
            <Link
              href="/follow-up"
              className="text-xs font-medium text-primary hover:underline"
            >
              Open Board →
            </Link>
          </div>
          {stageBreakdown.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              No assigned follow-ups yet.
            </div>
          ) : (
            <div className="space-y-3 p-4">
              {stageBreakdown.map((item) => {
                const pct =
                  deals.length > 0
                    ? Math.round((item.count / deals.length) * 100)
                    : 0
                return (
                  <div key={item.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">
                        {item.label}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

