import {
  type ExperimentAction,
  notifyExperimentAction,
  startExperimentSession
} from '@/entities/Railway/api'
import { currentLanguage } from '@/plugins/i18n'
import { useAuthStore } from '@/stores/auth'
import type { Card } from '@/types/cards'
import { currentTraceSessionId, sessionRailwayMode } from '@/utils/traceSessionExport'
import { getRootCard } from '@/utils/utils'

/**
 * Human experiments only, off unless the build sets VITE_RAILWAY_SESSION_EVENTS=true:
 * asks the simulator to start the session's scenario once both
 *  - a context has arrived in this session (the simulator is running), and
 *  - the operator has chosen how recommendations are presented (the mode,
 *    see ModeChoice.vue), so that no incident comes in while the choice
 *    popup is still open.
 * Whichever comes last triggers it. The incidents have to come after the
 * login, as the session export leaves out the cards that were there before
 * it. A real simulator publishes its incidents on its own, so production
 * builds never call this.
 *
 * Asked once per session, even if it fails: a simulator without the endpoint
 * must not be hit again on every context.
 */

/** The session whose scenario was requested; kept across reloads, replaced by a new login */
const SESSION_EVENTS_KEY = 'railway-session-events'

/** The trace session in which a context arrived (reset by a reload: the next context sets it again) */
let contextSession: string | undefined

/** Railway Context.vue: a context arrived. */
export function sessionContextArrived() {
  contextSession = currentTraceSessionId()
  startSessionEvents()
}

/** Railway Assistant.vue: the session's mode is chosen (or set for the account). */
export function sessionModeChosen() {
  startSessionEvents()
}

function startSessionEvents() {
  if (import.meta.env.VITE_RAILWAY_SESSION_EVENTS !== 'true') return
  const sessionId = currentTraceSessionId()
  const simulator = import.meta.env.VITE_RAILWAY_SIMU
  if (!sessionId || !simulator || simulator === 'false') return
  if (contextSession !== sessionId || !sessionRailwayMode()) return
  if (localStorage.getItem(SESSION_EVENTS_KEY) === sessionId) return
  localStorage.setItem(SESSION_EVENTS_KEY, sessionId)
  startExperimentSession(sessionId, currentLanguage(), useAuthStore().user?.userData.login).catch(() => {
    // Ignored: the operator can't act on it, and `railway_mock_simulator.py publish` can
  })
}

/**
 * Railway Assistant.vue: the operator asked for help on an event, or applied a
 * recommendation to it. The mock simulator plays some sessions as a storyline
 * whose next events depend on these actions (see railway_mock_simulator.py).
 * Experiment builds only, like the session start; failures are ignored.
 */
export function sessionAction(action: ExperimentAction, card: Card<'Railway'>) {
  if (import.meta.env.VITE_RAILWAY_SESSION_EVENTS !== 'true') return
  const sessionId = currentTraceSessionId()
  const simulator = import.meta.env.VITE_RAILWAY_SIMU
  const idEvent = (getRootCard(card) as Card<'Railway'>).data.metadata.id_event
  if (!sessionId || !simulator || simulator === 'false' || !idEvent) return
  notifyExperimentAction(sessionId, action, String(idEvent)).catch(() => {})
}
