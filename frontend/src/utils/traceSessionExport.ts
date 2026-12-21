import { fetchCognitiveSnapshot } from '@/api/cognitive'
import type { CognitiveFactorEntry, CognitiveSnapshot } from '@/api/cognitive'
import type { PowerGridTrials, TrialMetrics } from '@/entities/PowerGrid/api'
import type { Trace } from '@/types/services'
import { hasCognitiveConsent } from '@/utils/consent'

type ExportFormat = 'json' | 'csv'
type SessionStep = Trace['step'] | 'FEEDBACK' | 'RECOMMENDATIONS' | 'REWIND'

type StoredTrace = {
  date: string
  use_case: Trace['use_case']
  step: SessionStep
  data: unknown
}

type TraceSession = {
  sessionId: string
  startedAt: string
  userLogin?: string
  traces: StoredTrace[]
  /**
   * Publish date of the card version (by `eventKey`) that an applied
   * recommendation last resolved. Kept with the session rather than in the
   * cards store so it survives a reload, whose card snapshot replays every card
   * as new; a publish date, not the browser's clock, so it compares with the
   * server's.
   */
  resolvedAt?: Record<string, string>
  /** Recommendation agents the operator chose to work with at the start of the session. */
  agentChoice?: AgentChoice
  /** How Railway recommendations are presented, chosen by the operator at the start of the session. */
  railwayMode?: RailwayMode
  /** When the Railway mode (the experimental condition) was chosen, or set for the account. */
  railwayModeChosenAt?: string
  /**
   * PowerGrid: the decision points the operator went back to, with what each
   * trial led to - as last read from the simulator, which measures them.
   */
  powergridTrials?: PowerGridTrials
}

/** Railway: the experts' ranking, sorted on a KPI, or sorted on a KPI under a threshold */
export type RailwayMode = 'basic' | 'kpi' | 'kpi-threshold'

export type AgentChoice = {
  ids: string[]
  names: string[]
}

type ExportOptions = {
  force?: boolean
  userLogin?: string
  /**
   * Whether the HTML summary is opened in a new tab right away. The file is
   * written either way. `false` holds the report back instead - the tab steals
   * the focus, which would cover the post-logout survey, so it is offered once
   * the questionnaire is over (see `openDeferredSummary`).
   */
  openSummary?: boolean
}

const STORAGE_KEY = 'interactiveai.trace-session.v1'

function generateSessionId() {
  if (window.isSecureContext && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (char) =>
    (+char ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+char / 4)))).toString(16)
  )
}

function createSession(userLogin?: string): TraceSession {
  return {
    sessionId: generateSessionId(),
    startedAt: new Date().toISOString(),
    userLogin,
    traces: []
  }
}

function loadSession(): TraceSession | undefined {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as TraceSession
  } catch {
    localStorage.removeItem(STORAGE_KEY)
    return undefined
  }
}

function saveSession(session: TraceSession) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  } catch (error) {
    // Quota exceeded: traces carry base64 snapshots and full observations, so a
    // long session can fill the 5 MB store. Keep what is already recorded
    // instead of letting the write reject and stop the recording altogether.
    console.warn('Unable to persist the trace session (storage full?):', error)
  }
}

const COGNITIVE_FACTORS = [
  'cognitive_performance',
  'stress_state',
  'cognitive_performance_explainability',
  'stress_explainability',
  'task_capacity',
  'task_capacity_explainability'
] as const

type CognitiveFactor = (typeof COGNITIVE_FACTORS)[number]

/**
 * A cognitive snapshot as stored in the session log: the factors come
 * from one reading and share its timestamp, so it is written once instead of
 * on each of them. Should they ever differ, `timestamps` keeps them all.
 */
type LoggedCognitiveSnapshot = Record<CognitiveFactor, string | null> & {
  timestamp?: string
  timestamps?: Partial<Record<CognitiveFactor, string>>
  error?: string
}

function compactCognitiveSnapshot(snapshot: CognitiveSnapshot): LoggedCognitiveSnapshot {
  const logged = {} as LoggedCognitiveSnapshot
  const timestamps: Partial<Record<CognitiveFactor, string>> = {}
  for (const factor of COGNITIVE_FACTORS) {
    logged[factor] = snapshot[factor]?.value ?? null
    const timestamp = snapshot[factor]?.timestamp
    if (timestamp) timestamps[factor] = timestamp
  }
  const distinct = new Set(Object.values(timestamps))
  if (distinct.size === 1) logged.timestamp = [...distinct][0]
  else if (distinct.size > 1) logged.timestamps = timestamps
  if (snapshot.error) logged.error = snapshot.error
  return logged
}

/** Back to the API's shape, for both the logged form and sessions recorded before it. */
function readCognitiveSnapshot(raw: unknown): CognitiveSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  if (!('timestamp' in record) && !('timestamps' in record)) {
    // Old form, or a snapshot without any reading - factors are objects or null
    const isOld = COGNITIVE_FACTORS.some(
      (factor) => record[factor] !== null && typeof record[factor] === 'object'
    )
    if (isOld) return raw as CognitiveSnapshot
  }
  const logged = raw as LoggedCognitiveSnapshot
  const entry = (factor: CognitiveFactor): CognitiveFactorEntry | null => {
    const value = logged[factor]
    if (value === null || value === undefined) return null
    return { value, timestamp: logged.timestamps?.[factor] ?? logged.timestamp ?? '' }
  }
  return {
    cognitive_performance: entry('cognitive_performance'),
    stress_state: entry('stress_state'),
    cognitive_performance_explainability: entry('cognitive_performance_explainability'),
    stress_explainability: entry('stress_explainability'),
    task_capacity: entry('task_capacity'),
    task_capacity_explainability: entry('task_capacity_explainability'),
    ...(logged.error && { error: logged.error })
  }
}

/**
 * Times are recorded in UTC (toISOString) and exported in the time zone of the
 * experiments, with the offset written out: 2026-10-26T13:22:08.123+01:00.
 * Not a fixed "+2 h": France is UTC+2 in summer and UTC+1 in winter.
 */
const EXPORT_TIME_ZONE = 'Europe/Paris'
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

function exportTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: EXPORT_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value])
  )
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  const offset = Math.round((wall - Math.floor(date.getTime() / 1000) * 1000) / 60000)
  const sign = offset < 0 ? '-' : '+'
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0')
  const ms = String(date.getUTCMilliseconds()).padStart(3, '0')
  return (
    `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${ms}` +
    `${sign}${pad(offset / 60)}:${pad(offset % 60)}`
  )
}

/** Narrow an unknown trace payload to something spreadable. */
function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/**
 * The grid state the operator was looking at when an event fired - the very
 * payload the recommendation service is handed, kept verbatim (~20 kB of JSON
 * per event). Only the PowerGrid context carries an `observation`; the other
 * use cases record nothing.
 *
 * The services store is imported lazily: it reaches the auth store, which
 * imports this module, and a static cycle would leave the import undefined at
 * module-init time.
 */
async function currentObservation(useCase: Trace['use_case']): Promise<unknown> {
  try {
    const { useServicesStore } = await import('@/stores/services')
    const stored = asRecord(useServicesStore().context(useCase)?.data).observation
    if (stored !== undefined) return stored

    // The store only publishes a context once its id *changes*, so it is still
    // empty right after login - fetch directly rather than lose the first
    // events of a session.
    const { getContext } = await import('@/api/services')
    const { data } = await getContext()
    return asRecord(data.find((item) => item.use_case === useCase)?.data).observation
  } catch (error) {
    console.warn('Unable to attach the context observation to the trace:', error)
    return undefined
  }
}

function eventKey(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const candidate = data as { card_id?: unknown; process_instance_id?: unknown }
  if (typeof candidate.card_id === 'string') return `card:${candidate.card_id}`
  if (typeof candidate.process_instance_id === 'string') return `process:${candidate.process_instance_id}`
  return undefined
}

/**
 * Build a structured view: nest ASKFORHELP/FEEDBACK/AWARD under the EVENT they belong to.
 *
 * Algorithm:
 *  1. Walk traces in chronological order.
 *  2. Every EVENT becomes a top-level structured entry (with an `interactions` array).
 *  3. An ASKFORHELP opens a "current interaction group" linked to an EVENT via card_id.
 *  4. Subsequent FEEDBACK / AWARD traces are appended to that group until a new ASKFORHELP or EVENT appears.
 *  5. Traces that cannot be linked to any EVENT remain at the top level as-is.
 *
 * A card that comes back after being resolved gets a new EVENT (see
 * `occurrence` in recordTraceForSession); it takes over the card_id, so what
 * follows lands on it.
 */
/**
 * One ask-for-help -> apply cycle. An event can hold several: the operator may
 * ask again without applying (that cycle is dropped), or apply a recommendation
 * and later ask again on the same card (each apply is its own decision).
 */
type Decision = {
  asked_at: string
  /** null when the session predates the RECOMMENDATIONS trace. */
  shown_at: string | null
  applied_at: string
  /** Time in ms between ASKFORHELP and AWARD. */
  decision_time_ms: number
  /**
   * Time in ms between the applied recommendations appearing on screen and the
   * operator applying one - the decision time with the agent's own latency
   * taken out. null when shown_at is.
   */
  human_decision_time_ms: number | null
  /** The operator chose to do nothing rather than apply one of the recommendations. */
  do_nothing: boolean
  /** Titles of the recommendations on screen when the operator applied one, in their order; empty when the session predates the RECOMMENDATIONS trace. */
  recommendations_shown: string[]
  /** Railway: how the operator got to the recommendation they applied. */
  railway?: RailwayDecision
}

/**
 * Railway, one ask-for-help -> apply cycle: counted from the operator's actions
 * in the recommendations panel (FEEDBACK traces) between the ask and the apply.
 */
type RailwayDecision = {
  /** Title of the applied recommendation */
  applied_recommendation: string | null
  /** Its rank in the list on screen, 1 for the first */
  applied_rank: number | null
  /** The session's mode (the experimental condition) */
  mode: string | null
  /** KPIs chosen when applying, most important first (none in the basic mode) */
  selected_kpis: string[]
  /** The applied recommendation's values for the chosen KPIs - all its KPIs when none was chosen */
  kpi_values: Record<string, unknown>
  /** Threshold in force when applying (threshold mode), null otherwise */
  threshold: number | null
  /** Recommendations whose details were opened, each counted once */
  recommendations_viewed: number
  viewed_recommendations: string[]
  /** KPI added, removed, moved or selected */
  kpi_changes: number
  /** Threshold set by the operator (releasing the slider), the automatic reset excluded */
  threshold_changes: number
  /** Thumbs down given */
  rejected_count: number
}

const KPI_CHANGE_ACTIONS = ['add_kpi', 'remove_kpi', 'move_kpi_up', 'move_kpi_down', 'select_kpi']

function railwayDecision(interactions: StoredTrace[], award: StoredTrace): RailwayDecision {
  const actions = interactions.map((trace) => asRecord(trace.data))
  const count = (names: string[]) => actions.filter((data) => names.includes(String(data.action))).length
  const viewed = [
    ...new Set(
      actions
        .filter((data) => data.action === 'open_recommendation' && typeof data.recommendation === 'string')
        .map((data) => data.recommendation as string)
    )
  ]
  const data = asRecord(award.data)
  const experiment = asRecord(data.railway_experiment)
  const values = asRecord(data.kpis)
  const selected = Array.isArray(experiment.kpis) ? experiment.kpis.map(String) : []
  const kpiValues = selected.length
    ? Object.fromEntries(selected.map((kpi) => [kpi, values[kpi] ?? null]))
    : Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'best'))
  return {
    applied_recommendation: typeof data.title === 'string' ? data.title : null,
    applied_rank: typeof experiment.chosen_rank === 'number' ? experiment.chosen_rank : null,
    mode: typeof experiment.mode === 'string' ? experiment.mode : null,
    selected_kpis: selected,
    kpi_values: kpiValues,
    threshold: typeof experiment.threshold === 'number' ? experiment.threshold : null,
    recommendations_viewed: viewed.length,
    viewed_recommendations: viewed,
    kpi_changes: count(KPI_CHANGE_ACTIONS),
    threshold_changes: count(['set_threshold']),
    rejected_count: count(['reject_recommendation'])
  }
}

type StructuredEvent = StoredTrace & {
  interactions: StoredTrace[]
  decisions: Decision[]
  /** Mean decision time over this event's decisions. null when the user didn't choose a solution. */
  decision_time_ms: number | null
  /** Mean human decision time over this event's decisions. null when none could be measured. */
  human_decision_time_ms: number | null
}

type StructuredTrace = StoredTrace | StructuredEvent

type SessionKpis = {
  /** Total session duration in ms (endedAt − startedAt) */
  total_session_time_ms: number
  /** Number of applied recommendations, i.e. decisions the times below are taken over. */
  decision_count: number
  /**
   * Mean / sample standard deviation of the decision time, over every decision
   * of the session rather than over every event - an event the operator never
   * acted on says nothing about how long they take to decide. The mean is null
   * without decisions, the standard deviation with fewer than two.
   */
  avg_decision_time_ms: number | null
  std_decision_time_ms: number | null
  /** Same as above for the human decision time, over the decisions where it could be measured. */
  avg_human_decision_time_ms: number | null
  std_human_decision_time_ms: number | null
}

function isStructuredEvent(t: StructuredTrace): t is StructuredEvent {
  return 'interactions' in t
}

/**
 * Split an event's interactions into ask-for-help -> apply cycles. A new
 * ASKFORHELP restarts the cycle, so an ask the operator never acted on is not
 * counted against the next one, and the human time runs from the
 * recommendations that were on screen when they applied.
 */
function computeDecisions(interactions: StoredTrace[]): Decision[] {
  const decisions: Decision[] = []
  let askedAt: string | undefined
  let shownAt: string | undefined
  let shown: string[] = []
  // The operator's actions in the current cycle
  let cycle: StoredTrace[] = []
  for (const interaction of interactions) {
    if (interaction.step === 'ASKFORHELP') {
      askedAt = interaction.date
      shownAt = undefined
      shown = []
      cycle = []
    } else if (interaction.step === 'FEEDBACK' && askedAt) {
      cycle.push(interaction)
    } else if (interaction.step === 'RECOMMENDATIONS' && askedAt) {
      shownAt = interaction.date
      shown = recommendationTitles(interaction.data)
    } else if (interaction.step === 'AWARD' && askedAt) {
      const appliedTime = new Date(interaction.date).getTime()
      decisions.push({
        asked_at: askedAt,
        shown_at: shownAt ?? null,
        applied_at: interaction.date,
        decision_time_ms: appliedTime - new Date(askedAt).getTime(),
        human_decision_time_ms: shownAt ? appliedTime - new Date(shownAt).getTime() : null,
        do_nothing: asRecord(interaction.data).do_nothing === true,
        recommendations_shown: shown,
        ...(interaction.use_case === 'Railway' && { railway: railwayDecision(cycle, interaction) })
      })
      askedAt = undefined
      shownAt = undefined
      shown = []
      cycle = []
    }
  }
  return decisions
}

/** Titles listed by a RECOMMENDATIONS trace */
function recommendationTitles(data: unknown): string[] {
  const list = asRecord(data).recommendations
  return Array.isArray(list) ? list.map((title) => safeValue(title)) : []
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

/** Sample standard deviation (n - 1): the session is a sample of how the operator decides. */
function standardDeviation(values: number[]): number | null {
  const average = mean(values)
  if (average === null || values.length < 2) return null
  const squares = values.reduce((sum, value) => sum + (value - average) ** 2, 0)
  return Math.sqrt(squares / (values.length - 1))
}

function humanTimes(decisions: Decision[]): number[] {
  return decisions
    .map((decision) => decision.human_decision_time_ms)
    .filter((time): time is number => time !== null)
}

/** Map legacy event_type values to human-readable labels for export. */
function normalizeEventType(eventType: string): string {
  if (eventType === 'KPI') return 'Overload'
  return eventType
}

function buildStructuredTraces(recorded: StoredTrace[]): StructuredTrace[] {
  // Traces are saved as their snapshots finish loading, not in the order they
  // happened: an ASKFORHELP can land before the EVENT recorded with it. Sort by
  // when they happened, the EVENT first on a tie, so it opens the group.
  const flat = [...recorded].sort(
    (a, b) =>
      new Date(a.date).getTime() - new Date(b.date).getTime() ||
      Number(b.step === 'EVENT') - Number(a.step === 'EVENT')
  )
  // Index: card_id → structured event entry
  const eventByCardId: Record<string, StructuredEvent> = {}
  const result: StructuredTrace[] = []

  // Pointer to the currently "active" interaction group
  let currentEvent: StructuredEvent | undefined

  for (const trace of flat) {
    if (trace.step === 'EVENT') {
      const structured: StructuredEvent = {
        ...trace,
        interactions: [],
        decisions: [],
        decision_time_ms: null,
        human_decision_time_ms: null
      }
      const data = trace.data as Record<string, unknown> | undefined
      const cardId = data?.card_id as string | undefined
      if (cardId) eventByCardId[cardId] = structured
      result.push(structured)
      // Don't change currentEvent here – EVENTs are async / independent
      continue
    }

    if (trace.step === 'ASKFORHELP') {
      // Resolve the parent EVENT via the card id stored in data.id
      const data = trace.data as Record<string, unknown> | undefined
      const cardId = data?.id as string | undefined
      const parent = cardId ? eventByCardId[cardId] : undefined
      if (parent) {
        currentEvent = parent
        currentEvent.interactions.push(trace)
      } else {
        // Orphan ASKFORHELP – keep at top level
        currentEvent = undefined
        result.push(trace)
      }
      continue
    }

    // FEEDBACK / AWARD / anything else → attach to current group if open
    if (currentEvent) {
      currentEvent.interactions.push(trace)
    } else {
      result.push(trace)
    }
  }

  // Compute per-event decision time KPIs
  for (const entry of result) {
    if (isStructuredEvent(entry)) {
      entry.decisions = computeDecisions(entry.interactions)
      entry.decision_time_ms = mean(entry.decisions.map((decision) => decision.decision_time_ms))
      entry.human_decision_time_ms = mean(humanTimes(entry.decisions))
    }
  }

  return result
}

function escapeCsv(value: unknown): string {
  const normalized = typeof value === 'string' ? value : JSON.stringify(value)
  return `"${(normalized ?? '').replace(/"/g, '""')}"`
}

function buildCsv(session: TraceSession, endedAt: string) {
  const header = [
    'session_id',
    'user_login',
    'session_started_at',
    'session_ended_at',
    'trace_date',
    'use_case',
    'step',
    'data'
  ]

  const rows = session.traces.map((trace) =>
    [
      session.sessionId,
      session.userLogin ?? '',
      session.startedAt,
      endedAt,
      trace.date,
      trace.use_case,
      trace.step,
      trace.data
    ]
      .map((item) => escapeCsv(item))
      .join(',')
  )

  return [header.join(','), ...rows].join('\n')
}

function formatMs(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1000) return ms + ' ms'
  const totalSec = Math.round(ms / 1000)
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return min > 0 ? min + 'm ' + sec + 's' : sec + 's'
}

/** "mean ± std" for the KPI boxes; the ± part only once there are two values to spread. */
function formatMeanStd(average: number | null, std: number | null): string {
  if (average === null) return formatMs(null)
  return std === null ? formatMs(Math.round(average)) : formatMs(Math.round(average)) + ' &plusmn; ' + formatMs(Math.round(std))
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, { timeZone: EXPORT_TIME_ZONE })
  } catch {
    return iso
  }
}

function stepBadge(step: string): string {
  const colors: Record<string, string> = {
    EVENT: '#2563eb',
    ASKFORHELP: '#d97706',
    FEEDBACK: '#7c3aed',
    RECOMMENDATIONS: '#0ea5e9',
    REWIND: '#475569',
    AWARD: '#059669',
    SOLUTION: '#0891b2'
  }
  const bg = colors[step] || '#6b7280'
  return '<span style="display:inline-block;padding:2px 8px;border-radius:4px;color:#fff;font-size:12px;font-weight:600;background:' + bg + '">' + escapeHtml(step) + '</span>'
}

function feedbackLabel(data: unknown): string {
  if (!data || typeof data !== 'object') return ''
  const d = data as Record<string, unknown>
  const action = typeof d.action === 'string' ? d.action : ''
  const rec = typeof d.recommendation === 'string' ? d.recommendation : ''
  if (action === 'confirm_recommendation') return '<span style="color:#059669">&#10003; Confirmed</span> — ' + escapeHtml(rec)
  if (action === 'downvote_recommendation') return '<span style="color:#dc2626">&#10007; Downvoted</span> — ' + escapeHtml(rec)
  if (action === 'dismiss_kpi') return '<span style="color:#6b7280">Dismissed KPI</span>'
  const railway = railwayFeedbackLabel(action, d, rec)
  if (railway) return railway
  return escapeHtml(action) + (rec ? ' — ' + escapeHtml(rec) : '')
}

/** Railway's recommendations panel: what the operator did, in a line */
function railwayFeedbackLabel(action: string, d: Record<string, unknown>, rec: string): string {
  const v = (value: unknown) => escapeHtml(safeValue(value))
  const rank = d.rank ? ' (rank ' + v(d.rank) + ')' : ''
  const exp = asRecord(d.railway_experiment)
  const kpis = Array.isArray(exp.kpis) && exp.kpis.length ? ' &rarr; KPIs: ' + exp.kpis.map(v).join(' &gt; ') : ''
  const grey = (text: string) => '<span style="color:#6b7280">' + text + '</span>'
  switch (action) {
    case 'open_recommendation':
      return '&#128065; Opened — ' + escapeHtml(rec) + rank
    case 'close_recommendation':
      return grey('Closed — ' + escapeHtml(rec) + rank)
    case 'reject_recommendation':
      return '<span style="color:#dc2626">&#128078; Rejected</span> — ' + escapeHtml(rec) + rank
    case 'restore_rejected_recommendations':
      return 'Restored rejected recommendations: ' + (Array.isArray(d.recommendations) ? d.recommendations.map(v).join(', ') : '')
    case 'add_kpi':
      return 'Added KPI <b>' + v(d.kpi) + '</b>' + kpis
    case 'remove_kpi':
      return 'Removed KPI <b>' + v(d.kpi) + '</b>' + (kpis || ' &rarr; no KPI left')
    case 'move_kpi_up':
    case 'move_kpi_down':
      return 'Moved KPI <b>' + v(d.kpi) + '</b> ' + (action === 'move_kpi_up' ? 'up' : 'down') + kpis
    case 'select_kpi':
      return 'Selected KPI <b>' + v(d.kpi) + '</b>' + (d.previous_kpi ? ' (was ' + v(d.previous_kpi) + ')' : '')
    case 'set_threshold':
      return 'Threshold set to <b>' + v(d.threshold) + '</b>' + (d.previous_threshold != null ? ' (was ' + v(d.previous_threshold) + ')' : '')
    case 'no_recommendation_under_threshold':
      return '<span style="color:#d97706">No recommendation under the threshold ' + v(exp.threshold) + '</span>'
    case 'reset_threshold':
      return 'Threshold reset to the maximum <b>' + v(d.threshold) + '</b>'
    case 'cancel_apply':
      return grey('Cancelled applying — ' + escapeHtml(rec) + rank)
  }
  return ''
}

/** Railway: how the operator got to the recommendation they applied, in a few lines */
function railwayDecisionHtml(railway: RailwayDecision, prefix: string): string {
  const v = (value: unknown) => escapeHtml(safeValue(value))
  const line = (text: string) => '<div style="font-size:13px">' + prefix + text + '</div>'
  const values = Object.entries(railway.kpi_values).map(([kpi, value]) => v(kpi) + ' = <b>' + v(value) + '</b>')
  let html = line(
    '&#10003; Applied: <b>' + v(railway.applied_recommendation) + '</b>' +
      (railway.applied_rank ? ' (rank ' + v(railway.applied_rank) + ')' : '')
  )
  if (values.length) html += line('KPI values' + (railway.selected_kpis.length ? '' : ' (no KPI chosen)') + ': ' + values.join(', '))
  if (railway.threshold !== null) html += line('Threshold when applying: <b>' + v(railway.threshold) + '</b>')
  html += line(
    'Recommendations viewed: <b>' + railway.recommendations_viewed + '</b>' +
      ' &middot; KPI changes: <b>' + railway.kpi_changes + '</b>' +
      ' &middot; Threshold changes: <b>' + railway.threshold_changes + '</b>' +
      ' &middot; Rejected: <b>' + railway.rejected_count + '</b>'
  )
  return html
}

/** The recommendations sent to the operator, as a numbered list of titles */
function recommendationsHtml(data: unknown): string {
  const titles = recommendationTitles(data)
  if (!titles.length) return ''
  const items = titles.map((title) => '<li>' + escapeHtml(title) + '</li>').join('')
  return '<div style="margin-top:2px;font-size:13px">' + titles.length + ' recommendation' + (titles.length > 1 ? 's' : '') + ' sent:<ol style="margin:2px 0 0 18px;padding:0">' + items + '</ol></div>'
}

function rewindLabel(data: unknown): string {
  const d = asRecord(data)
  return (
    '&#8630; Back to the decision point of step <b>' + escapeHtml(safeValue(d.decision_step)) + '</b>' +
    ' &middot; trial ' + escapeHtml(safeValue(d.from_trial)) + ' abandoned, trial ' +
    escapeHtml(safeValue(d.to_trial)) + ' starts'
  )
}

/** One metric of a trial, as a table cell: the load as a percentage, game over in red. */
function trialMetricsCells(metrics: TrialMetrics): string {
  const cell = (value: string) => '<td style="padding:4px 8px;border-top:1px solid #e5e7eb;text-align:center">' + value + '</td>'
  return (
    cell(String(metrics.steps)) +
    cell((metrics.max_rho * 100).toFixed(1) + ' %') +
    cell(String(metrics.overload_steps)) +
    cell(String(metrics.max_lines_disconnected)) +
    cell(metrics.game_over ? '<b style="color:#dc2626">step ' + escapeHtml(safeValue(metrics.game_over_step)) + '</b>' : 'no')
  )
}

/**
 * PowerGrid trials, one table per decision point the operator went back to:
 * what each recommendation led to over its own branch (until the operator went
 * back or decided again) and over the same fixed horizon for all.
 */
function trialsHtml(trials: PowerGridTrials | undefined, traces: StoredTrace[]): string {
  const decisions = trials?.decisions.filter((decision) => decision.trials.length > 1) ?? []
  if (!decisions.length) return ''
  // The recommendation's title is known to the UI only: from the AWARD traces
  const titles: Record<string, string> = {}
  for (const trace of traces) {
    const d = asRecord(trace.data)
    if (trace.step === 'AWARD' && d.decision_step !== undefined && d.trial !== undefined)
      titles[d.decision_step + '/' + d.trial] = typeof d.title === 'string' ? d.title : ''
  }
  const ended: Record<string, string> = { running: 'kept', next_decision: 'kept', rewind: 'abandoned' }
  const head = (label: string, span = 1) => '<th colspan="' + span + '" style="padding:4px 8px;font-size:12px;color:#6b7280;font-weight:600">' + label + '</th>'
  const metricHeads = head('Steps') + head('Max load') + head('Overload steps') + head('Lines out (max)') + head('Game over')
  let html = '<h2>Trials by decision point</h2>'
  for (const decision of decisions) {
    html += '<div class="card">'
    html += '<h3>Decision point at step ' + decision.step + ' <span class="tag">' + decision.trials.length + ' trials</span></h3>'
    if (decision.trigger.length) html += '<div style="font-size:13px;color:#6b7280;margin-bottom:8px">' + escapeHtml(decision.trigger.join(' · ')) + '</div>'
    html += '<div style="overflow-x:auto"><table style="border-collapse:collapse;font-size:13px;width:100%">'
    html += '<tr>' + head('') + head('') + head('') + head('Branch (until going back or deciding again)', 5) + head('Fixed horizon: ' + trials!.horizon_steps + ' steps', 5) + '</tr>'
    html += '<tr>' + head('Trial') + head('Recommendation') + head('Outcome') + metricHeads + metricHeads + '</tr>'
    for (const trial of decision.trials) {
      const title = titles[decision.step + '/' + trial.trial] || trial.recommendation.summary.split('\n')[0]
      const outcome = ended[trial.ended_by] ?? trial.ended_by
      html += '<tr>'
      html += '<td style="padding:4px 8px;border-top:1px solid #e5e7eb;text-align:center"><b>' + trial.trial + '</b></td>'
      html += '<td style="padding:4px 8px;border-top:1px solid #e5e7eb">' + escapeHtml(safeValue(title)) + (trial.recommendation.is_do_nothing ? ' <span class="tag">Do nothing</span>' : '') + '</td>'
      html += '<td style="padding:4px 8px;border-top:1px solid #e5e7eb;color:' + (outcome === 'abandoned' ? '#6b7280' : '#059669') + '">' + escapeHtml(outcome) + '</td>'
      html += trialMetricsCells(trial.branch) + trialMetricsCells(trial.horizon)
      html += '</tr>'
    }
    html += '</table></div></div>'
  }
  return html
}

/** Max character length for a single value rendered in the HTML summary. */
const MAX_VALUE_LENGTH = 200

/** Return a safe, human-readable representation of a value, truncating if too large. */
function safeValue(val: unknown): string {
  if (val === null || val === undefined) return ''
  const str = typeof val === 'string' ? val : JSON.stringify(val)
  if (str.length <= MAX_VALUE_LENGTH) return str
  return str.slice(0, MAX_VALUE_LENGTH) + '\u2026 [truncated]'
}

/** Returns true when a value looks like encrypted / binary blob data. */
function isLargeBlob(val: unknown): boolean {
  if (val === null || val === undefined) return false
  const str = typeof val === 'string' ? val : JSON.stringify(val)
  return str.length > MAX_VALUE_LENGTH
}

/**
 * Build an `<img>` source from a raw base64 payload.
 *
 * The PowerGrid simulator renders its observation snapshots as SVG since the
 * zoom feature landed (`plt.savefig(..., format="svg")`), while older sessions
 * still carry PNG. A `data:image/png` URI holding SVG bytes renders as a broken
 * image, so the media type is sniffed from the payload instead of assumed.
 */
function imageDataUri(base64: string): string {
  if (base64.startsWith('data:')) return base64
  let head = ''
  try {
    // 64 chars is a whole number of base64 quanta, so a prefix decodes cleanly
    head = atob(base64.slice(0, 64)).trimStart()
  } catch {
    // Undecodable on its own - fall back to PNG, the historical format
  }
  const isSvg =
    head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<!DOCTYPE svg')
  return 'data:' + (isSvg ? 'image/svg+xml' : 'image/png') + ';base64,' + base64
}

function eventMetadataHtml(data: unknown): string {
  if (!data || typeof data !== 'object') return ''
  const d = data as Record<string, unknown>
  const meta = d.metadata as Record<string, unknown> | undefined
  if (!meta) return ''
  const rows: string[] = []
  const keys = Object.keys(meta)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    const val = meta[key]
    if (key === 'event_context' && isLargeBlob(val) && typeof val === 'string') {
      const src = imageDataUri(val)
      rows.push('<tr><td style="padding:2px 10px 2px 0;color:#6b7280;font-size:13px;vertical-align:top">' + escapeHtml(key) + '</td><td><img src="' + src + '" style="width:600px;max-width:100%;border-radius:4px;margin-top:4px;cursor:zoom-in" alt="event context image" onclick="this.style.width=this.style.width===\'100%\'?\'600px\':\'100%\'"></td></tr>')
    } else if (isLargeBlob(val)) {
      rows.push('<tr><td style="padding:2px 10px 2px 0;color:#6b7280;font-size:13px">' + escapeHtml(key) + '</td><td style="font-size:13px;color:#9ca3af;font-style:italic">[large data omitted]</td></tr>')
    } else {
      rows.push('<tr><td style="padding:2px 10px 2px 0;color:#6b7280;font-size:13px">' + escapeHtml(key) + '</td><td style="font-size:13px">' + escapeHtml(safeValue(val)) + '</td></tr>')
    }
  }
  return '<table style="margin:4px 0 0 16px">' + rows.join('') + '</table>'
}

/**
 * The observation is ~65 arrays of floats: useful to have, unreadable inline.
 * Render it folded so the event card stays scannable.
 */
function observationHtml(data: unknown): string {
  const observation = asRecord(data).observation
  if (!observation || typeof observation !== 'object') return ''
  const fields = Object.keys(observation as Record<string, unknown>).length
  return (
    '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:13px;color:#6b7280">Grid observation (' +
    fields +
    ' fields)</summary><pre style="max-height:400px;overflow:auto;background:#f9fafb;border:1px solid #e5e7eb;border-radius:4px;padding:8px;font-size:11px;white-space:pre-wrap;word-break:break-all">' +
    escapeHtml(JSON.stringify(observation, null, 2)) +
    '</pre></details>'
  )
}

function cognitiveSnapshotHtml(data: unknown): string {
  if (!data || typeof data !== 'object') return ''
  const d = data as Record<string, unknown>
  const snapshot = readCognitiveSnapshot(d.cognitive_snapshot)
  if (!snapshot) return ''

  const { cognitive_performance: cp, stress_state: ss, cognitive_performance_explainability: cpExp, stress_explainability: ssExp, task_capacity: tc, task_capacity_explainability: tcExp, error } = snapshot

  let html = '<div style="margin:8px 0;padding:8px 12px;background:#f0f4ff;border-left:3px solid #6366f1;border-radius:4px;font-size:13px">'
  html += '<div style="font-weight:600;color:#4338ca;margin-bottom:6px">&#129504; User\'s cognitive informations </div>'

  if (error) {
    html += '<div style="color:#dc2626;font-size:12px">&#9888; ' + escapeHtml(error) + '</div>'
    html += '</div>'
    return html
  }

  if (cp) {
    html += '<div style="margin-bottom:3px"><span style="color:#6b7280">Cognitive Performance:</span> <b>' + escapeHtml(cp.value) + '</b> <span style="color:#9ca3af;font-size:11px">' + escapeHtml(cp.timestamp) + '</span></div>'
  } else {
    html += '<div style="margin-bottom:3px;color:#9ca3af">Cognitive Performance: —</div>'
  }
  if (ss) {
    const stressed = ss.value === '1'
    const stressLabel = stressed
      ? '<span style="color:#dc2626;font-weight:600">&#9888; Stressed</span>'
      : '<span style="color:#059669;font-weight:600">&#10003; Not stressed</span>'
    html += '<div style="margin-bottom:3px"><span style="color:#6b7280">Stress State:</span> ' + stressLabel + ' <span style="color:#9ca3af;font-size:11px">' + escapeHtml(ss.timestamp) + '</span></div>'
  } else {
    html += '<div style="margin-bottom:3px;color:#9ca3af">Stress State: —</div>'
  }
  if (cpExp) {
    html += '<div style="margin-bottom:3px"><span style="color:#6b7280">Cognitive Performance Explainability:</span> ' + escapeHtml(cpExp.value) + '</div>'
  } else {
    html += '<div style="margin-bottom:3px;color:#9ca3af">Cognitive Performance Explainability: —</div>'
  }
  if (ssExp) {
    html += '<div style="margin-bottom:3px"><span style="color:#6b7280">Stress Explainability:</span> ' + escapeHtml(ssExp.value) + '</div>'
  } else {
    html += '<div style="margin-bottom:3px;color:#9ca3af">Stress Explainability: —</div>'
  }
  // Sessions recorded before Task Capacity existed have none
  if (tc) {
    html += '<div style="margin-bottom:3px"><span style="color:#6b7280">Task Capacity:</span> <b>' + escapeHtml(tc.value) + '</b> <span style="color:#9ca3af;font-size:11px">' + escapeHtml(tc.timestamp) + '</span></div>'
  } else {
    html += '<div style="margin-bottom:3px;color:#9ca3af">Task Capacity: —</div>'
  }
  if (tcExp) {
    html += '<div><span style="color:#6b7280">Task Capacity Explainability:</span> ' + escapeHtml(tcExp.value) + '</div>'
  } else {
    html += '<div style="color:#9ca3af">Task Capacity Explainability: —</div>'
  }
  html += '</div>'
  return html
}

function awardHtml(trace: StoredTrace): string {
  const d = trace.data as Record<string, unknown> | undefined
  if (!d) return ''
  const title = typeof d.title === 'string' ? d.title : ''
  const desc = typeof d.description === 'string' ? d.description : ''
  const kpis = d.kpis as Record<string, unknown> | undefined
  let html = '<div style="margin:6px 0 6px 16px;padding:8px 12px;background:#ecfdf5;border-left:3px solid #059669;border-radius:4px">'
  html += '<strong style="color:#059669">' + escapeHtml(safeValue(title)) + '</strong>'
  if (typeof d.agent_name === 'string') html += '<div style="font-size:12px;color:#6b7280;margin-top:2px">Agent: <b>' + escapeHtml(d.agent_name) + '</b></div>'
  if (desc) html += '<div style="font-size:13px;color:#374151;margin-top:2px">' + escapeHtml(safeValue(desc)) + '</div>'
  if (kpis) {
    html += '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px">'
    const kpiKeys = Object.keys(kpis)
    for (let i = 0; i < kpiKeys.length; i++) {
      const kpiVal = kpis[kpiKeys[i]]
      if (isLargeBlob(kpiVal)) continue // skip encrypted / oversized KPI values
      html += '<span style="font-size:12px;background:#d1fae5;padding:2px 6px;border-radius:3px"><b>' + escapeHtml(kpiKeys[i]) + ':</b> ' + escapeHtml(safeValue(kpiVal)) + '</span>'
    }
    html += '</div>'
  }
  html += '</div>'
  return html
}

function buildHtmlSummary(
  session: TraceSession,
  endedAt: string,
  structured: StructuredTrace[],
  kpis: SessionKpis
): string {
  const events = structured.filter(isStructuredEvent)

  // --- Session header ---
  let html = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  html += '<title>Session Summary — ' + escapeHtml(session.userLogin ?? 'unknown') + '</title>'
  html += '<style>'
  html += 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:0;padding:24px;background:#f9fafb;color:#111827}'
  html += '.card{background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:20px;margin-bottom:16px;box-shadow:0 1px 3px rgba(0,0,0,.06)}'
  html += '.kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:16px 0}'
  html += '.kpi-box{background:#f0f9ff;border:1px solid #bfdbfe;border-radius:6px;padding:12px;text-align:center}'
  html += '.kpi-box .value{font-size:24px;font-weight:700;color:#1d4ed8}'
  html += '.kpi-box .label{font-size:12px;color:#6b7280;margin-top:4px}'
  html += '.timeline{border-left:2px solid #d1d5db;margin-left:12px;padding-left:16px}'
  html += '.tl-item{position:relative;margin-bottom:10px;padding:4px 0}'
  html += '.tl-item::before{content:"";position:absolute;left:-22px;top:8px;width:10px;height:10px;border-radius:50%;background:#d1d5db;border:2px solid #fff}'
  html += '.tl-item.ask::before{background:#d97706}'
  html += '.tl-item.feedback::before{background:#7c3aed}'
  html += '.tl-item.award::before{background:#059669}'
  html += '.time{font-size:11px;color:#9ca3af}'
  html += 'h1{margin:0 0 4px 0;font-size:22px}'
  html += 'h2{margin:24px 0 8px 0;font-size:18px;color:#374151}'
  html += 'h3{margin:0 0 6px 0;font-size:15px}'
  html += '.tag{display:inline-block;padding:1px 6px;border-radius:3px;font-size:12px;background:#e5e7eb;color:#374151;margin-right:4px}'
  html += '.no-solution{color:#dc2626;font-style:italic;font-size:13px}'
  html += '.copy-btn{margin-left:6px;padding:1px 8px;border:1px solid #d1d5db;border-radius:4px;background:#fff;color:#374151;font-size:11px;font-family:inherit;cursor:pointer;vertical-align:middle}'
  html += '.copy-btn:hover{background:#f3f4f6}'
  html += '.copy-btn.copied{border-color:#059669;color:#059669}'
  html += '@media print{body{padding:12px}.card{box-shadow:none;break-inside:avoid}.copy-btn{display:none}}'
  html += '</style></head><body>'

  // Header
  html += '<div class="card">'
  html += '<h1>Session Summary</h1>'
  // The session id is what ties this report to the survey answers and the JSON
  // export, so it is made copyable rather than retyped by hand.
  html += '<div style="color:#6b7280;font-size:14px">User: <b>' + escapeHtml(session.userLogin ?? 'unknown') + '</b> &middot; Session: <span style="font-family:monospace;font-size:12px">' + escapeHtml(session.sessionId) + '</span>'
  html += '<button type="button" class="copy-btn" data-copy="' + escapeHtml(session.sessionId) + '" onclick="copyValue(this)" title="Copy the session id">Copy</button></div>'
  html += '<div style="color:#6b7280;font-size:13px;margin-top:4px">' + formatTime(session.startedAt) + ' &rarr; ' + formatTime(endedAt) + '</div>'
  if (session.agentChoice) html += '<div style="color:#6b7280;font-size:13px;margin-top:4px">Agents: <b>' + escapeHtml(session.agentChoice.names.join(' + ')) + '</b></div>'
  if (session.railwayMode) {
    const conditionTime = session.railwayModeChosenAt
      ? ' &middot; time in this condition: <b>' + formatMs(new Date(endedAt).getTime() - new Date(session.railwayModeChosenAt).getTime()) + '</b>'
      : ''
    html += '<div style="color:#6b7280;font-size:13px;margin-top:4px">Railway mode: <b>' + escapeHtml(session.railwayMode) + '</b>' + conditionTime + '</div>'
  }
  html += '</div>'

  // KPIs
  html += '<div class="kpi-grid">'
  html += '<div class="kpi-box"><div class="value">' + formatMs(kpis.total_session_time_ms) + '</div><div class="label">Total Session Time</div></div>'
  html += '<div class="kpi-box"><div class="value">' + String(events.length) + '</div><div class="label">Events Handled</div></div>'

  // Events where an agent's recommendation was applied - doing nothing instead is a decision, not assistance
  const resolved = events.filter(function (e) { return e.decisions.some(function (d) { return !d.do_nothing }) })
  html += '<div class="kpi-box"><div class="value">' + resolved.length + ' / ' + events.length + '</div><div class="label">Assistance relevance</div></div>'
  const decisionCount = ' (' + kpis.decision_count + ' decision' + (kpis.decision_count === 1 ? '' : 's') + ')'
  html += '<div class="kpi-box"><div class="value">' + formatMeanStd(kpis.avg_decision_time_ms, kpis.std_decision_time_ms) + '</div><div class="label">Average Total Decision Time' + decisionCount + '</div></div>'
  html += '<div class="kpi-box"><div class="value">' + formatMeanStd(kpis.avg_human_decision_time_ms, kpis.std_human_decision_time_ms) + '</div><div class="label">Average Human Response Time' + decisionCount + '</div></div>'
  html += '</div>'

  html += trialsHtml(session.powergridTrials, session.traces)

  // Per-event details
  html += '<h2>Event Details</h2>'
  for (let ei = 0; ei < events.length; ei++) {
    const evt = events[ei]
    const d = evt.data as Record<string, unknown> | undefined
    const meta = (d?.metadata ?? {}) as Record<string, unknown>
    const eventType = typeof meta.event_type === 'string' ? normalizeEventType(meta.event_type) : 'Unknown'
    const eventId = typeof meta.id_event === 'string' ? meta.id_event : String(meta.id_event ?? '')
    const eventTitle = typeof d?.title === 'string' ? d.title : ''
    const eventSummary = typeof d?.summary === 'string' ? d.summary : ''

    html += '<div class="card">'
    html += '<h3>' + stepBadge('EVENT') + ' Event #' + (ei + 1)
    if (eventId) html += ' <span class="tag">ID: ' + escapeHtml(eventId) + '</span>'
    if (typeof d?.occurrence === 'number') html += ' <span class="tag">Occurrence #' + d.occurrence + '</span>'
    html += ' <span class="tag">' + escapeHtml(eventType) + '</span>'
    html += '</h3>'
    if (eventTitle) html += '<div style="font-size:15px;font-weight:600;margin:4px 0">' + escapeHtml(eventTitle) + '</div>'
    if (eventSummary) html += '<div style="font-size:13px;color:#6b7280;margin-bottom:4px">' + escapeHtml(eventSummary) + '</div>'
    html += '<div class="time">' + formatTime(evt.date) + '</div>'
    html += eventMetadataHtml(evt.data)
    html += observationHtml(evt.data)
    html += cognitiveSnapshotHtml(evt.data)

    // Decision time, one line per applied recommendation
    if (evt.decisions.length > 0) {
      for (let di = 0; di < evt.decisions.length; di++) {
        const decision = evt.decisions[di]
        const prefix = evt.decisions.length > 1 ? 'Decision ' + (di + 1) + ' &middot; ' : ''
        const choice = decision.do_nothing ? ' <span class="tag">Do nothing</span>' : ''
        html += '<div style="margin-top:8px;font-size:13px">' + prefix + '&#9201; Total Decision Time: <b>' + formatMs(decision.decision_time_ms) + '</b>' + choice + '</div>'
        if (decision.human_decision_time_ms !== null) {
          html += '<div style="font-size:13px">' + prefix + '&#128100; Human Response Time: <b>' + formatMs(decision.human_decision_time_ms) + '</b></div>'
        }
        if (decision.railway) html += railwayDecisionHtml(decision.railway, prefix)
      }
    } else {
      html += '<div class="no-solution" style="margin-top:8px">No solution selected</div>'
    }

    // Timeline of interactions
    if (evt.interactions.length > 0) {
      html += '<div style="margin-top:10px;font-size:13px;color:#6b7280;font-weight:600">Interactions</div>'
      html += '<div class="timeline">'
      for (let ii = 0; ii < evt.interactions.length; ii++) {
        const inter = evt.interactions[ii]
        const cls = inter.step === 'ASKFORHELP' ? 'ask' : inter.step === 'FEEDBACK' ? 'feedback' : inter.step === 'AWARD' ? 'award' : ''
        html += '<div class="tl-item ' + cls + '">'
        html += stepBadge(inter.step) + ' <span class="time">' + formatTime(inter.date) + '</span>'
        if (inter.step === 'FEEDBACK') {
          html += '<div style="margin-top:2px;font-size:13px">' + feedbackLabel(inter.data) + '</div>'
        } else if (inter.step === 'RECOMMENDATIONS') {
          html += recommendationsHtml(inter.data)
        } else if (inter.step === 'REWIND') {
          html += '<div style="margin-top:2px;font-size:13px">' + rewindLabel(inter.data) + '</div>'
        } else if (inter.step === 'AWARD') {
          html += awardHtml(inter)
        }
        html += cognitiveSnapshotHtml(inter.data)
        html += '</div>'
      }
      html += '</div>'
    }

    html += '</div>'
  }

  // Inline so the report keeps working as a standalone file. `execCommand` is
  // the fallback for the downloaded copy: opened from file://, some browsers
  // refuse the async clipboard API.
  html += '<script>'
  html += 'function copyValue(btn){'
  html += 'var text=btn.getAttribute("data-copy");'
  html += 'var mark=function(){btn.textContent="Copied";btn.className="copy-btn copied";'
  html += 'setTimeout(function(){btn.textContent="Copy";btn.className="copy-btn"},1500)};'
  html += 'if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(text).then(mark,function(){legacyCopy(text,mark)})}'
  html += 'else{legacyCopy(text,mark)}}'
  html += 'function legacyCopy(text,done){'
  html += 'var area=document.createElement("textarea");area.value=text;'
  html += 'area.style.position="fixed";area.style.opacity="0";document.body.appendChild(area);'
  html += 'area.select();try{if(document.execCommand("copy"))done()}catch(e){}area.remove()}'
  html += '</' + 'script>'

  html += '</body></html>'
  return html
}

/** Show an already-built report in a new tab. */
function openSummaryTab(url: string) {
  // <a target="_blank"> rather than window.open(): survives popup blockers
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.target = '_blank'
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

/**
 * Report held back by `openSummary: false`, waiting for the operator to say
 * whether they want to see it. Object URLs live as long as the document, so it
 * survives the client-side navigation to /survey - but not a reload, which is
 * harmless: the same report was downloaded as a file.
 */
let deferredSummaryUrl: string | undefined

/** True while a report is waiting to be shown. */
export function hasDeferredSummary(): boolean {
  return !!deferredSummaryUrl
}

/** Show the held-back report, if there is one. */
export function openDeferredSummary(): void {
  if (!deferredSummaryUrl) return
  openSummaryTab(deferredSummaryUrl)
  // Not revoked: the tab that was just opened is still reading from it.
  deferredSummaryUrl = undefined
}

/** Drop the held-back report unseen, freeing the blob it holds. */
export function dropDeferredSummary(): void {
  if (!deferredSummaryUrl) return
  URL.revokeObjectURL(deferredSummaryUrl)
  deferredSummaryUrl = undefined
}

/** Grace period before a download's object URL is released. */
const REVOKE_DELAY_MS = 60_000

function download(content: string, mimeType: string, fileName: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Revoked on a timer rather than inline: the browser reads the blob
  // asynchronously, *after* the click returns, so revoking in the same task can
  // cancel the download before it starts. The small JSON usually wins that race
  // and the HTML report - megabytes of base64 screenshots - loses it.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
}

function sessionFileName(session: TraceSession, extension: 'json' | 'csv' | 'html') {
  const started = exportTime(session.startedAt).replace(/:/g, '-').replace('.', '-')
  const user = session.userLogin ?? 'unknown'
  return `historic-session-${user}-${started}.${extension}`
}

/**
 * Id of the session currently being recorded, if any. Read before `logout()`
 * clears the session, so the post-logout survey can be tagged with it.
 */
export function currentTraceSessionId(): string | undefined {
  return loadSession()?.sessionId
}

/** The agents chosen for this session, if the operator has chosen yet. */
export function sessionAgentChoice(): AgentChoice | undefined {
  return loadSession()?.agentChoice
}

export function setSessionAgentChoice(choice: AgentChoice) {
  const session = loadSession() ?? createSession()
  session.agentChoice = choice
  saveSession(session)
}

/** The Railway recommendation mode chosen for this session, if the operator has chosen yet. */
export function sessionRailwayMode(): RailwayMode | undefined {
  return loadSession()?.railwayMode
}

export function setSessionRailwayMode(mode: RailwayMode) {
  const session = loadSession() ?? createSession()
  session.railwayMode = mode
  session.railwayModeChosenAt = new Date().toISOString()
  saveSession(session)
}

/** PowerGrid: keeps the trials as the simulator measures them, for the export. */
export function setSessionPowerGridTrials(trials: PowerGridTrials) {
  const session = loadSession()
  if (!session) return
  session.powergridTrials = trials
  saveSession(session)
}

export function startTraceSession(userLogin?: string) {
  saveSession(createSession(userLogin))
}

export async function recordTraceForSession(
  trace: { step: SessionStep; use_case: Trace['use_case']; data: unknown; date?: string }
) {
  const session = loadSession() ?? createSession()

  if (trace.step === 'EVENT') {
    // Skip pre-existing cards from the initial SSE sync.
    // Compare publishDate (real wall-clock time) against session start.
    // start_date is simulation time and can be in the future, so it's not reliable.
    const traceData = trace.data as Record<string, unknown> | undefined
    const pubDate = traceData?.publish_date as string | undefined
    if (pubDate) {
      const cardPublishTime = new Date(pubDate).getTime()
      const sessionTime = new Date(session.startedAt).getTime()
      if (cardPublishTime < sessionTime) return
    }

    // The same card arrives again on every update and on every snapshot replay
    // (reload, re-subscription); only one thing makes it a new event: being
    // published again after an applied recommendation resolved it. Comparing
    // publish dates, not arrival, also catches a re-publish sent while no
    // subscription was open - the replay that follows carries its date.
    const key = eventKey(trace.data)
    if (key) {
      const occurrences = session.traces.filter(
        (item) => item.step === 'EVENT' && eventKey(item.data) === key
      ).length
      if (occurrences > 0) {
        const resolvedAt = session.resolvedAt?.[key]
        if (!pubDate || !resolvedAt || new Date(pubDate) <= new Date(resolvedAt)) return
        // Claimed before the awaits below, so a second update of the same card
        // arriving meanwhile is not taken for yet another occurrence
        delete session.resolvedAt![key]
        saveSession(session)
        trace = { ...trace, data: { ...asRecord(trace.data), occurrence: occurrences + 1 } }
      }
    }
  }

  // Snapshot the context observation alongside the event, so the export says
  // what the grid actually looked like and not just which card was raised.
  let baseData = trace.data
  if (trace.step === 'EVENT') {
    const observation = await currentObservation(trace.use_case)
    if (observation !== undefined) baseData = { ...asRecord(trace.data), observation }
  }

  // Enrich trace data with the latest cognitive snapshot — but only when the
  // operator has consented. Without consent, nothing is fetched or recorded.
  // On API failure the snapshot contains an `error` field.
  let enrichedData: unknown = baseData
  if (hasCognitiveConsent()) {
    try {
      const cognitiveSnapshot = compactCognitiveSnapshot(await fetchCognitiveSnapshot())
      enrichedData = { ...asRecord(baseData), cognitive_snapshot: cognitiveSnapshot }
    } catch (err: unknown) {
      // Should not happen (fetchCognitiveSnapshot never throws), but guard anyway
      const message = err instanceof Error ? err.message : String(err)
      enrichedData = {
        ...asRecord(baseData),
        cognitive_snapshot: {
          cognitive_performance: null,
          stress_state: null,
          cognitive_performance_explainability: null,
          stress_explainability: null,
          task_capacity: null,
          task_capacity_explainability: null,
          error: `Failed to get cognitive factors: ${message}`
        }
      }
    }
  }

  // Re-read: other traces may have been recorded while the snapshots above
  // were fetched, and saving the copy loaded at the start would drop them
  const latest = loadSession() ?? session
  latest.traces.push({
    date: trace.date ? String(trace.date) : new Date().toISOString(),
    use_case: trace.use_case,
    step: trace.step,
    data: enrichedData
  })
  saveSession(latest)
}

/**
 * Record that the operator's applied recommendation resolved this version of
 * the card, so the card being published again afterwards is a new event.
 */
export function markEventResolved(cardId: string, publishDate: number | string) {
  const session = loadSession()
  const key = eventKey({ card_id: cardId })
  if (!session || !key) return
  session.resolvedAt = { ...session.resolvedAt, [key]: new Date(publishDate).toISOString() }
  saveSession(session)
}

export function exportTraceSession(format: ExportFormat = 'json', options: ExportOptions = {}) {
  const force = options.force ?? false
  const session = loadSession() ?? (force ? createSession(options.userLogin) : undefined)
  if (!session) return
  if (!force && session.traces.length === 0) return

  const endedAt = new Date().toISOString()

  if (format === 'csv') {
    const csv = buildCsv(session, endedAt)
    download(csv, 'text/csv;charset=utf-8', sessionFileName(session, 'csv'))
    return
  }

  const structured = buildStructuredTraces(session.traces)

  // Normalize event_type in metadata for JSON export (e.g. 'KPI' → 'Overload')
  for (let i = 0; i < structured.length; i++) {
    const t = structured[i]
    if (t.step === 'EVENT') {
      const d = t.data as Record<string, unknown> | undefined
      const meta = d?.metadata as Record<string, unknown> | undefined
      if (meta && typeof meta.event_type === 'string') {
        meta.event_type = normalizeEventType(meta.event_type)
      }
    }
  }

  // --- Session-level KPIs ---
  const totalSessionTimeMs = new Date(endedAt).getTime() - new Date(session.startedAt).getTime()
  const events = structured.filter(isStructuredEvent)
  const decisions = events.flatMap((evt) => evt.decisions)
  const decisionTimes = decisions.map((decision) => decision.decision_time_ms)
  const humanDecisionTimes = humanTimes(decisions)
  const kpis: SessionKpis = {
    total_session_time_ms: totalSessionTimeMs,
    decision_count: decisions.length,
    avg_decision_time_ms: mean(decisionTimes),
    std_decision_time_ms: standardDeviation(decisionTimes),
    avg_human_decision_time_ms: mean(humanDecisionTimes),
    std_human_decision_time_ms: standardDeviation(humanDecisionTimes)
  }

  // Build HTML summary before replacing event_context so the image is preserved in the HTML
  const summaryHtml = buildHtmlSummary(session, endedAt, structured, kpis)

  // Replace base64 event_context in metadata with a placeholder for the JSON export
  for (let i = 0; i < structured.length; i++) {
    const t = structured[i]
    if (t.step === 'EVENT') {
      const d = t.data as Record<string, unknown> | undefined
      const meta = d?.metadata as Record<string, unknown> | undefined
      if (meta && typeof meta.event_context === 'string' && isLargeBlob(meta.event_context)) {
        meta.event_context = 'base64 image, refer to the html file'
      }
    }
  }

  const json = JSON.stringify(
    {
      sessionId: session.sessionId,
      userLogin: session.userLogin,
      startedAt: session.startedAt,
      endedAt,
      ...(session.agentChoice && { agents: session.agentChoice.names }),
      ...(session.railwayMode && { railwayMode: session.railwayMode }),
      ...(session.railwayModeChosenAt && {
        railwayCondition: {
          mode: session.railwayMode,
          chosen_at: session.railwayModeChosenAt,
          time_ms: new Date(endedAt).getTime() - new Date(session.railwayModeChosenAt).getTime()
        }
      }),
      ...(session.powergridTrials?.decisions.length && { trials: session.powergridTrials }),
      kpis,
      traces: structured
    },
    // Times in French local time rather than UTC (see exportTime)
    (_key, value) => (typeof value === 'string' && UTC_ISO.test(value) ? exportTime(value) : value),
    2
  )
  download(json, 'application/json;charset=utf-8', sessionFileName(session, 'json'))

  // A report from an earlier export was never claimed: it will not be now.
  dropDeferredSummary()
  const summaryBlob = new Blob([summaryHtml], { type: 'text/html;charset=utf-8' })
  const summaryUrl = URL.createObjectURL(summaryBlob)
  if (options.openSummary ?? true) openSummaryTab(summaryUrl)
  else deferredSummaryUrl = summaryUrl

  // The HTML file is written whether or not the report is ever opened
  download(summaryHtml, 'text/html;charset=utf-8', sessionFileName(session, 'html'))
}

export function clearTraceSession() {
  localStorage.removeItem(STORAGE_KEY)
}
