import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export interface ResponseReportUser {
  contactId: string
  conversationId: string
  name: string
  phone: string
  clickedAt: string
  tags: string[]
  automationCompleted: boolean
  followUpChoice: string | null
  lastSelection?: string | null
  followUpStage?: string | null
  followUpPipeline?: string | null
  followUpTitle?: string | null
  followUpMatchesTemplate?: boolean
}

export interface ResponseReportCard {
  id: string
  label: string
  count: number
  percentage: number
  tone: 'primary' | 'danger' | 'neutral'
  users: ResponseReportUser[]
}

export interface ResponseReportStep {
  stepNumber: number
  title: string
  totalResponses: number
  cards: ResponseReportCard[]
}

function getSinceIso(daysParam: string | null): string | null {
  if (!daysParam || daysParam === 'all') return null
  const days = Number(daysParam)
  if (!Number.isFinite(days) || days <= 0) return null
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

function inferTone(label: string): 'primary' | 'danger' | 'neutral' {
  const lower = label.toLowerCase()
  if (
    lower.includes('not interested') ||
    lower.startsWith('no') ||
    lower.includes('decline') ||
    lower.includes('stop')
  ) {
    return 'danger'
  }
  return 'primary'
}

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const url = new URL(request.url)
    const templateParam = url.searchParams.get('template')?.trim() || ''
    const daysParam = url.searchParams.get('days')?.trim() || '7'
    const sinceIso = getSinceIso(daysParam)

    // 1. Load available templates for the selector (and if templateParam is
    //    already known, fetch its sends in the exact same round-trip).
    let sentNamesQuery = supabase
      .from('messages')
      .select('template_name, conversations!inner(account_id)')
      .eq('conversations.account_id', accountId)
      .eq('sender_type', 'agent')
      .eq('content_type', 'template')
      .not('template_name', 'is', null)
      .limit(200)

    if (sinceIso) {
      sentNamesQuery = sentNamesQuery.gte('created_at', sinceIso)
    }

    const buildSendsQueries = (tplName: string) => {
      let sendsQuery = supabase
        .from('messages')
        .select(
          'id, conversation_id, created_at, conversations!inner(id, account_id, contact_id)',
        )
        .eq('conversations.account_id', accountId)
        .eq('sender_type', 'agent')
        .eq('content_type', 'template')
        .eq('template_name', tplName)
        .order('created_at', { ascending: false })

      if (sinceIso) {
        sendsQuery = sendsQuery.gte('created_at', sinceIso)
      }

      let broadcastRecipientsQuery = supabase
        .from('broadcast_recipients')
        .select(
          'id, contact_id, status, sent_at, created_at, broadcasts!inner(account_id, template_name)',
        )
        .eq('broadcasts.account_id', accountId)
        .eq('broadcasts.template_name', tplName)
        .in('status', ['sent', 'delivered', 'read', 'replied'])

      if (sinceIso) {
        broadcastRecipientsQuery = broadcastRecipientsQuery.gte(
          'created_at',
          sinceIso,
        )
      }

      return [sendsQuery, broadcastRecipientsQuery] as const
    }

    const prefetchedQueries = templateParam
      ? buildSendsQueries(templateParam)
      : null

    const [
      { data: templateRows, error: tplErr },
      { data: sentNameRows },
      { data: broadcastNameRows },
      prefetchedSendsRes,
      prefetchedBrRes,
    ] = await Promise.all([
      supabase
        .from('message_templates')
        .select('name, buttons')
        .eq('account_id', accountId)
        .order('name', { ascending: true }),
      sentNamesQuery,
      supabase
        .from('broadcasts')
        .select('template_name')
        .eq('account_id', accountId)
        .not('template_name', 'is', null)
        .limit(200),
      prefetchedQueries
        ? prefetchedQueries[0]
        : Promise.resolve({ data: null, error: null }),
      prefetchedQueries
        ? prefetchedQueries[1]
        : Promise.resolve({ data: null, error: null }),
    ])

    if (tplErr) throw tplErr

    const templates = (templateRows ?? []).map((t) => t.name as string)

    const templateSet = new Set(templates)
    for (const row of sentNameRows ?? []) {
      const name = row.template_name as string | null
      if (name) templateSet.add(name)
    }
    for (const row of broadcastNameRows ?? []) {
      const name = row.template_name as string | null
      if (name) templateSet.add(name)
    }
    const allTemplates = Array.from(templateSet).sort()

    const selectedTemplate =
      templateParam && templateSet.has(templateParam)
        ? templateParam
        : allTemplates[0] ?? ''

    if (!selectedTemplate) {
      return NextResponse.json({
        templates: [],
        selectedTemplate: '',
        days: daysParam,
        summary: {
          templateSent: 0,
          replied: 0,
          replyRate: 0,
        },
        steps: [],
      })
    }

    const templateRow = (templateRows ?? []).find(
      (t) => t.name === selectedTemplate,
    )
    const templateButtons = Array.isArray(templateRow?.buttons)
      ? (templateRow.buttons as { type?: string; text?: string }[])
      : []
    const step1ButtonLabels = new Set(
      templateButtons
        .filter((b) => b.type === 'QUICK_REPLY' && b.text)
        .map((b) => b.text!.trim().toLowerCase()),
    )

    // 2. Load outbound template sends for the selected template (reuse prefetched
    //    results if `selectedTemplate === templateParam`).
    let sendRows = prefetchedSendsRes.data
    let sendsErr = prefetchedSendsRes.error
    let broadcastRows = prefetchedBrRes.data
    let brErr = prefetchedBrRes.error

    if (!prefetchedQueries || selectedTemplate !== templateParam) {
      const [sq, bq] = buildSendsQueries(selectedTemplate)
      const [sRes, bRes] = await Promise.all([sq, bq])
      sendRows = sRes.data
      sendsErr = sRes.error
      broadcastRows = bRes.data
      brErr = bRes.error
    }

    if (sendsErr) throw sendsErr
    if (brErr) throw brErr

    const sends = sendRows ?? []
    const broadcastSends = broadcastRows ?? []
    const templateSent = sends.length + broadcastSends.length

    if (templateSent === 0) {
      return NextResponse.json({
        templates: allTemplates,
        selectedTemplate,
        days: daysParam,
        summary: {
          templateSent: 0,
          replied: 0,
          replyRate: 0,
        },
        steps: [],
      })
    }

    // Resolve conversation_id for broadcast recipients via `conversations`
    const broadcastContactIds = Array.from(
      new Set(
        broadcastSends
          .map((r) => r.contact_id as string | null)
          .filter((id): id is string => Boolean(id)),
      ),
    )
    const convByContact = new Map<string, string>()
    if (broadcastContactIds.length > 0) {
      const { data: convRows } = await supabase
        .from('conversations')
        .select('id, contact_id')
        .eq('account_id', accountId)
        .in('contact_id', broadcastContactIds)

      for (const c of convRows ?? []) {
        convByContact.set(c.contact_id as string, c.id as string)
      }
    }

    // Map conversation_id -> earliest send timestamp & template message ids
    const conversationSet = new Set<string>()
    const templateMsgIds = new Set<string>()
    const earliestSendByConv = new Map<string, string>()
    const contactByConv = new Map<string, string>()

    const recordSend = (convId: string, contactId: string, sentAt: string) => {
      conversationSet.add(convId)
      contactByConv.set(convId, contactId)
      const prev = earliestSendByConv.get(convId)
      if (!prev || sentAt < prev) {
        earliestSendByConv.set(convId, sentAt)
      }
    }

    for (const s of sends) {
      const convId = s.conversation_id as string
      const createdAt = s.created_at as string
      const convObj = s.conversations as unknown as {
        id: string
        contact_id: string
      } | null
      templateMsgIds.add(s.id as string)
      if (convObj?.contact_id) {
        recordSend(convId, convObj.contact_id, createdAt)
      }
    }

    for (const b of broadcastSends) {
      const contactId = b.contact_id as string | null
      if (!contactId) continue
      const convId = convByContact.get(contactId)
      if (!convId) continue
      const sentAt = (b.sent_at as string | null) || (b.created_at as string)
      recordSend(convId, contactId, sentAt)
    }

    for (const [convId, contactId] of contactByConv.entries()) {
      if (!convByContact.has(contactId)) {
        convByContact.set(contactId, convId)
      }
    }

    const conversationIds = Array.from(conversationSet)
    if (conversationIds.length === 0) {
      return NextResponse.json({
        templates: allTemplates,
        selectedTemplate,
        days: daysParam,
        summary: {
          templateSent,
          replied: 0,
          replyRate: 0,
        },
        steps: [],
      })
    }

    // 3. Load ALL outbound template sends AND interactive messages in parallel
    const participContactIds = Array.from(new Set(contactByConv.values()))
    let convMessagesQuery = supabase
      .from('messages')
      .select(
        'id, conversation_id, sender_type, content_type, content_text, interactive_reply_id, reply_to_message_id, created_at',
      )
      .in('conversation_id', conversationIds)
      .eq('content_type', 'interactive')
      .order('created_at', { ascending: true })

    if (sinceIso) {
      convMessagesQuery = convMessagesQuery.gte('created_at', sinceIso)
    }

    const [
      { data: allConvTemplates, error: tplHistErr },
      { data: allBroadcastHistory, error: brHistErr },
      { data: convMessages, error: msgErr },
    ] = await Promise.all([
      supabase
        .from('messages')
        .select('id, conversation_id, template_name, created_at')
        .in('conversation_id', conversationIds)
        .eq('sender_type', 'agent')
        .eq('content_type', 'template')
        .order('created_at', { ascending: true }),
      participContactIds.length > 0
        ? supabase
            .from('broadcast_recipients')
            .select(
              'id, contact_id, sent_at, created_at, status, broadcasts!inner(account_id, template_name)',
            )
            .eq('broadcasts.account_id', accountId)
            .in('contact_id', participContactIds)
            .in('status', ['sent', 'delivered', 'read', 'replied'])
        : Promise.resolve({ data: [], error: null }),
      convMessagesQuery,
    ])

    if (tplHistErr) throw tplHistErr
    if (brHistErr) throw brHistErr
    if (msgErr) throw msgErr

    const templateNameByMsgId = new Map<string, string>()
    const templateTimelineByConv = new Map<
      string,
      { templateName: string; createdAt: string }[]
    >()
    for (const row of allConvTemplates ?? []) {
      const msgId = row.id as string
      const convId = row.conversation_id as string
      const tName = (row.template_name as string | null) ?? ''
      const createdAt = row.created_at as string
      if (tName) templateNameByMsgId.set(msgId, tName)
      const list = templateTimelineByConv.get(convId) ?? []
      list.push({ templateName: tName, createdAt })
      templateTimelineByConv.set(convId, list)
    }

    for (const row of allBroadcastHistory ?? []) {
      const contactId = row.contact_id as string | null
      if (!contactId) continue
      const convId = convByContact.get(contactId)
      if (!convId) continue
      const brObj = row.broadcasts as unknown as {
        template_name: string | null
      } | null
      const tName = brObj?.template_name ?? ''
      const createdAt =
        (row.sent_at as string | null) || (row.created_at as string)
      if (!tName) continue
      const list = templateTimelineByConv.get(convId) ?? []
      list.push({ templateName: tName, createdAt })
      templateTimelineByConv.set(convId, list)
    }

    for (const list of templateTimelineByConv.values()) {
      list.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    }

    const activeTemplateAt = (convId: string, iso: string): string | null => {
      const timeline = templateTimelineByConv.get(convId)
      if (!timeline || timeline.length === 0) return null
      let active: string | null = null
      for (const entry of timeline) {
        if (entry.createdAt <= iso) {
          active = entry.templateName
        } else {
          break
        }
      }
      return active
    }

    const agentInteractiveIds = new Set<string>()
    const inboundTaps: {
      id: string
      conversationId: string
      label: string
      replyToId: string | null
      createdAt: string
    }[] = []

    for (const m of convMessages ?? []) {
      const convId = m.conversation_id as string
      const createdAt = m.created_at as string
      const earliestSend = earliestSendByConv.get(convId)
      if (earliestSend && createdAt < earliestSend) continue

      if (m.sender_type === 'agent') {
        if (activeTemplateAt(convId, createdAt) === selectedTemplate) {
          agentInteractiveIds.add(m.id as string)
        }
      } else if (m.sender_type === 'customer') {
        const replyToId = (m.reply_to_message_id as string | null) ?? null
        const repliedTemplate = replyToId
          ? templateNameByMsgId.get(replyToId)
          : undefined
        const belongsToSelected = repliedTemplate
          ? repliedTemplate === selectedTemplate
          : replyToId && agentInteractiveIds.has(replyToId)
            ? true
            : activeTemplateAt(convId, createdAt) === selectedTemplate

        if (!belongsToSelected) continue

        // If this template has defined QUICK_REPLY buttons and the tap isn't
        // replying to an agent interactive follow-up, only count taps that
        // either explicitly reference this template message or match one of its buttons.
        const label = (
          (m.content_text as string | null) ||
          (m.interactive_reply_id as string | null) ||
          ''
        ).trim()
        if (!label) continue

        const isDirectTemplateReply =
          replyToId !== null && templateMsgIds.has(replyToId)
        const isFollowUpReply =
          replyToId !== null && agentInteractiveIds.has(replyToId)
        if (
          !isDirectTemplateReply &&
          !isFollowUpReply &&
          step1ButtonLabels.size === 0
        ) {
          continue
        }

        inboundTaps.push({
          id: m.id as string,
          conversationId: convId,
          label,
          replyToId,
          createdAt,
        })
      }
    }

    // 4. Load contacts + tags for all participating contacts
    const contactIds = Array.from(new Set(contactByConv.values()))
    const contactsMap = new Map<string, { name: string; phone: string }>()
    const tagsMap = new Map<string, string[]>()
    const contactsWithActiveWait = new Set<string>()
    const contactsWithActiveFlow = new Set<string>()
    const logsByContact = new Map<
      string,
      { status: string; createdAt: string }[]
    >()
    const flowRunsByContact = new Map<
      string,
      { status: string; createdAt: string }[]
    >()
    const dealByContact = new Map<
      string,
      {
        stageName: string | null
        pipelineName: string | null
        title: string | null
        matchesTemplate: boolean
      }
    >()

    if (contactIds.length > 0) {
      const [
        { data: contactRows },
        { data: tagRows },
        { data: pendingExecRows },
        { data: logRows },
        { data: flowRunRows },
        { data: dealRows },
      ] = await Promise.all([
        supabase
          .from('contacts')
          .select('id, name, phone')
          .eq('account_id', accountId)
          .in('id', contactIds),
        supabase
          .from('contact_tags')
          .select('contact_id, tags(name)')
          .in('contact_id', contactIds),
        supabase
          .from('automation_pending_executions')
          .select('contact_id')
          .eq('account_id', accountId)
          .in('status', ['pending', 'awaiting_reply'])
          .in('contact_id', contactIds),
        supabase
          .from('automation_logs')
          .select('contact_id, status, created_at')
          .eq('account_id', accountId)
          .in('contact_id', contactIds)
          .order('created_at', { ascending: false }),
        supabase
          .from('flow_runs')
          .select('contact_id, status, started_at, ended_at')
          .eq('account_id', accountId)
          .in('contact_id', contactIds)
          .order('started_at', { ascending: false }),
        supabase
          .from('deals')
          .select('contact_id, title, status, pipeline_stages(name), pipelines(name)')
          .eq('account_id', accountId)
          .in('contact_id', contactIds)
          .neq('status', 'won')
          .neq('status', 'lost')
          .order('created_at', { ascending: false }),
      ])

      for (const c of contactRows ?? []) {
        contactsMap.set(c.id as string, {
          name: (c.name as string | null) || (c.phone as string) || 'Unknown',
          phone: (c.phone as string | null) || '',
        })
      }

      for (const row of tagRows ?? []) {
        const cid = row.contact_id as string
        const tagObj = row.tags as unknown as { name: string } | null
        if (!tagObj?.name) continue
        const list = tagsMap.get(cid) ?? []
        if (!list.includes(tagObj.name)) list.push(tagObj.name)
        tagsMap.set(cid, list)
      }

      for (const p of pendingExecRows ?? []) {
        if (p.contact_id) contactsWithActiveWait.add(p.contact_id as string)
      }

      for (const l of logRows ?? []) {
        const cid = l.contact_id as string | null
        if (!cid) continue
        const list = logsByContact.get(cid) ?? []
        list.push({
          status: l.status as string,
          createdAt: l.created_at as string,
        })
        logsByContact.set(cid, list)
      }

      for (const fr of flowRunRows ?? []) {
        const cid = fr.contact_id as string | null
        if (!cid) continue
        if (fr.status === 'active') {
          contactsWithActiveFlow.add(cid)
        }
        const list = flowRunsByContact.get(cid) ?? []
        list.push({
          status: fr.status as string,
          createdAt:
            (fr.ended_at as string | null) || (fr.started_at as string),
        })
        flowRunsByContact.set(cid, list)
      }

      const tplNeedle = `(${selectedTemplate.toLowerCase()})`
      for (const d of dealRows ?? []) {
        const cid = d.contact_id as string | null
        if (!cid) continue
        const dealTitle = (d.title as string | null) ?? null
        const matches = Boolean(
          dealTitle && dealTitle.toLowerCase().includes(tplNeedle),
        )
        const existing = dealByContact.get(cid)
        // Prefer a deal that matches the currently selected template
        if (existing && (existing.matchesTemplate || !matches)) continue
        const stObj = d.pipeline_stages as unknown as { name?: string } | null
        const plObj = d.pipelines as unknown as { name?: string } | null
        dealByContact.set(cid, {
          stageName: stObj?.name ?? null,
          pipelineName: plObj?.name ?? null,
          title: dealTitle,
          matchesTemplate: matches,
        })
      }
    }

    // 5. Group taps into Step 1 (template quick-replies) and Step 2+ (follow-up interactive replies)
    // Key by normalized lowercase label so casing differences (e.g. "Other Enquiries" vs "Other enquiries")
    // merge into a single card, and keep one entry per contact (latest click).
    type GroupBucket = { label: string; byContact: Map<string, ResponseReportUser> }
    const step1Map = new Map<string, GroupBucket>()
    const step2Map = new Map<string, GroupBucket>()
    const repliedContacts = new Set<string>()
    const seenStep1Conv = new Set<string>()
    const followUpByContact = new Map<string, string>()
    const contactSummary = new Map<
      string,
      {
        baseUser: ResponseReportUser
        step1Label: string | null
        followUpLabel: string | null
        latestLabel: string
        latestClickedAt: string
      }
    >()

    const addTap = (
      map: Map<string, GroupBucket>,
      label: string,
      userEntry: ResponseReportUser,
    ) => {
      const key = label.trim().toLowerCase()
      let bucket = map.get(key)
      if (!bucket) {
        bucket = { label: label.trim(), byContact: new Map() }
        map.set(key, bucket)
      }
      const existing = bucket.byContact.get(userEntry.contactId)
      if (!existing || userEntry.clickedAt > existing.clickedAt) {
        bucket.byContact.set(userEntry.contactId, userEntry)
      }
    }

    for (const tap of inboundTaps) {
      const contactId = contactByConv.get(tap.conversationId)
      if (!contactId) continue
      repliedContacts.add(contactId)

      const contact = contactsMap.get(contactId) ?? {
        name: 'Unknown',
        phone: '',
      }
      const dealInfo = dealByContact.get(contactId)
      const userEntry: ResponseReportUser = {
        contactId,
        conversationId: tap.conversationId,
        name: contact.name,
        phone: contact.phone,
        clickedAt: tap.createdAt,
        tags: tagsMap.get(contactId) ?? [],
        automationCompleted: false,
        followUpChoice: null,
        followUpStage: dealInfo?.stageName ?? null,
        followUpPipeline: dealInfo?.pipelineName ?? null,
        followUpTitle: dealInfo?.title ?? null,
        followUpMatchesTemplate: dealInfo?.matchesTemplate ?? false,
      }

      const isReplyToAgentInteractive =
        tap.replyToId !== null && agentInteractiveIds.has(tap.replyToId)
      const isReplyToTemplate =
        tap.replyToId !== null && templateMsgIds.has(tap.replyToId)
      const matchesTemplateButton = step1ButtonLabels.has(
        tap.label.toLowerCase(),
      )

      const isStep1 =
        isReplyToTemplate ||
        matchesTemplateButton ||
        (!isReplyToAgentInteractive && !seenStep1Conv.has(tap.conversationId))

      if (isStep1) {
        seenStep1Conv.add(tap.conversationId)
        addTap(step1Map, tap.label, userEntry)
      } else {
        followUpByContact.set(contactId, tap.label)
        addTap(step2Map, tap.label, userEntry)
      }

      const prevSummary = contactSummary.get(contactId)
      contactSummary.set(contactId, {
        baseUser: userEntry,
        step1Label: isStep1 ? tap.label : (prevSummary?.step1Label ?? null),
        followUpLabel: !isStep1 ? tap.label : (prevSummary?.followUpLabel ?? null),
        latestLabel: tap.label,
        latestClickedAt:
          !prevSummary || tap.createdAt >= prevSummary.latestClickedAt
            ? tap.createdAt
            : prevSummary.latestClickedAt,
      })
    }

    const buildStepCards = (
      map: Map<string, GroupBucket>,
    ): { total: number; cards: ResponseReportCard[] } => {
      const entries = Array.from(map.entries()).map(([key, bucket]) => ({
        key,
        label: bucket.label,
        users: Array.from(bucket.byContact.values())
          .map((u) => {
            const choice = followUpByContact.get(u.contactId) ?? null
            // Find the latest automation_logs run triggered at/after this click
            // (with 5s tolerance for webhook vs message timestamp skew).
            const clickMs = new Date(u.clickedAt).getTime() - 5000
            const latestRun = (logsByContact.get(u.contactId) ?? []).find(
              (l) => new Date(l.createdAt).getTime() >= clickMs,
            )
            const latestFlow = (flowRunsByContact.get(u.contactId) ?? []).find(
              (fr) => new Date(fr.createdAt).getTime() >= clickMs,
            )
            const automationDone =
              !contactsWithActiveWait.has(u.contactId) &&
              latestRun?.status === 'success'
            const flowDone =
              !contactsWithActiveFlow.has(u.contactId) &&
              latestFlow?.status === 'completed'
            const isCompleted = automationDone || flowDone
            return {
              ...u,
              automationCompleted: isCompleted,
              followUpChoice: choice,
            }
          })
          .sort((a, b) => b.clickedAt.localeCompare(a.clickedAt)),
      }))
      const total = entries.reduce((acc, e) => acc + e.users.length, 0)
      const cards: ResponseReportCard[] = entries
        .sort((a, b) => b.users.length - a.users.length)
        .map((e) => ({
          id: e.key,
          label: e.label,
          count: e.users.length,
          percentage:
            total > 0 ? Math.round((e.users.length / total) * 1000) / 10 : 0,
          tone: inferTone(e.label),
          users: e.users,
        }))
      return { total, cards }
    }

    const steps: ResponseReportStep[] = []
    if (step1Map.size > 0) {
      const { total, cards } = buildStepCards(step1Map)
      steps.push({
        stepNumber: 1,
        title: 'Template response',
        totalResponses: total,
        cards,
      })
    }
    if (step2Map.size > 0) {
      const { total, cards } = buildStepCards(step2Map)
      steps.push({
        stepNumber: 2,
        title: 'Follow-up selection',
        totalResponses: total,
        cards,
      })
    }

    const replied = repliedContacts.size
    const replyRate =
      templateSent > 0 ? Math.round((replied / templateSent) * 1000) / 10 : 0

    // Classify each unique replied contact into Hot / Medium / Cold
    const hotUsers: ResponseReportUser[] = []
    const mediumUsers: ResponseReportUser[] = []
    const coldUsers: ResponseReportUser[] = []

    for (const [cid, info] of contactSummary.entries()) {
      const clickMs = new Date(info.latestClickedAt).getTime() - 5000
      const latestRun = (logsByContact.get(cid) ?? []).find(
        (l) => new Date(l.createdAt).getTime() >= clickMs,
      )
      const latestFlow = (flowRunsByContact.get(cid) ?? []).find(
        (fr) => new Date(fr.createdAt).getTime() >= clickMs,
      )
      const automationDone =
        !contactsWithActiveWait.has(cid) && latestRun?.status === 'success'
      const flowDone =
        !contactsWithActiveFlow.has(cid) && latestFlow?.status === 'completed'
      const isCompleted = automationDone || flowDone

      const userRow: ResponseReportUser = {
        ...info.baseUser,
        clickedAt: info.latestClickedAt,
        automationCompleted: isCompleted,
        followUpChoice: info.followUpLabel,
        lastSelection: info.latestLabel,
      }

      const hasStartedAutomationOrFlow =
        Boolean(latestRun) ||
        Boolean(latestFlow) ||
        contactsWithActiveWait.has(cid) ||
        contactsWithActiveFlow.has(cid) ||
        info.followUpLabel !== null

      if (isCompleted) {
        hotUsers.push(userRow)
      } else if (hasStartedAutomationOrFlow) {
        mediumUsers.push(userRow)
      } else {
        coldUsers.push(userRow)
      }
    }

    const sortDesc = (a: ResponseReportUser, b: ResponseReportUser) =>
      b.clickedAt.localeCompare(a.clickedAt)
    hotUsers.sort(sortDesc)
    mediumUsers.sort(sortDesc)
    coldUsers.sort(sortDesc)

    const pct = (n: number) =>
      replied > 0 ? Math.round((n / replied) * 1000) / 10 : 0

    const leadTiers = {
      hot: {
        id: 'hot',
        label: 'Hot',
        count: hotUsers.length,
        percentage: pct(hotUsers.length),
        tone: 'danger' as const,
        users: hotUsers,
      },
      medium: {
        id: 'medium',
        label: 'Warm',
        count: mediumUsers.length,
        percentage: pct(mediumUsers.length),
        tone: 'primary' as const,
        users: mediumUsers,
      },
      cold: {
        id: 'cold',
        label: 'Cold',
        count: coldUsers.length,
        percentage: pct(coldUsers.length),
        tone: 'neutral' as const,
        users: coldUsers,
      },
    }

    return NextResponse.json({
      templates: allTemplates,
      selectedTemplate,
      days: daysParam,
      summary: {
        templateSent,
        replied,
        replyRate,
      },
      leadTiers,
      steps,
    })
  } catch (error) {
    console.error('Error in GET /api/reports/responses:', error)
    return toErrorResponse(error)
  }
}

