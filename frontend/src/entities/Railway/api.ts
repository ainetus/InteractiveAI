import http from '@/plugins/http'
import type { Action } from '@/types/entities'

/**
 * What the Railway simulator receives when the operator applies a
 * recommendation: its action, the event it answers and, in the human
 * experiment, how the recommendations were presented when it was chosen.
 */
export type TransportPlanRequest = Partial<Action<'Railway'>> & {
  event_id: string
  recommendation?: string
  experiment?: {
    mode: string
    kpi: string | null
    /** KPI mode: the chosen KPIs, most important first */
    kpis: string[]
    threshold: number | null
  }
}

/**
 * Human experiments only (VITE_RAILWAY_SESSION_EVENTS): tells the simulator an
 * operator's session has its first context, so it starts the session's
 * scenario, in the operator's language (`lang`: 'en' or 'fr').
 * A real simulator publishes its incidents on its own and has no
 * such endpoint. Silent: there is nothing for the operator to do about a failure.
 */
/**
 * Asks the mock simulator for the session's incidents. `user` is the operator's
 * login: the simulator may give some accounts (e.g. a training one) only part
 * of its scenarios.
 */
export function startExperimentSession(sessionId: string, lang: string, user?: string) {
  return http.post<{ message: string; published: boolean }>(
    import.meta.env.VITE_RAILWAY_SIMU + '/experiment/start',
    { session_id: sessionId, lang, user },
    { _silent: true }
  )
}

/**
 * Tells the mock simulator what the operator did on an event (`id_event` of the
 * simulator, i.e. the card's `metadata.id_event`), so that its storyline moves on.
 */
export function notifyExperimentAction(sessionId: string, action: ExperimentAction, idEvent: string) {
  return http.post<{ message: string; handled: boolean }>(
    import.meta.env.VITE_RAILWAY_SIMU + '/experiment/action',
    { session_id: sessionId, action, id_event: idEvent },
    { _silent: true }
  )
}

/** ask_help: the operator asked the assistant for help; apply: they applied a recommendation */
export type ExperimentAction = 'ask_help' | 'apply'

export function applyRecommendation(data: TransportPlanRequest) {
  return http.post<{ message: string }>(
    import.meta.env.VITE_RAILWAY_SIMU + '/transport_plan',
    data
  )
}
