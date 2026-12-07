import http from '@/plugins/http'
import type { Action } from '@/types/entities'

export async function applyRecommendation(data: Action<'PowerGrid'>) {
  const base = import.meta.env.VITE_POWERGRID_SIMU
  const url = base + '/api/v1/recommendations'
  // Debug logging: confirm the apply action is actually sent to the simulator, and what is sent.
  // NB: the axios instance prepends baseURL (VITE_API), which is empty in standalone => same-origin.
  console.info(
    `[PowerGrid][apply] POST ${url}  (axios baseURL="${import.meta.env.VITE_API ?? ''}", VITE_POWERGRID_SIMU="${base ?? ''}")`
  )
  console.info('[PowerGrid][apply] payload sent to simulator:', data)
  try {
    const res = await http.post<{ message: string }>(url, data)
    const raw: unknown = res.data
    const looksLikeHtml = typeof raw === 'string' && /<!doctype html|<html/i.test(raw)
    const body =
      typeof raw === 'string' && raw.length > 300 ? raw.slice(0, 300) + '… (truncated)' : res.data
    console.info(`[PowerGrid][apply] simulator responded HTTP ${res.status}:`, body)
    if (looksLikeHtml)
      console.warn(
        '[PowerGrid][apply] ⚠ Response is the SPA index.html, NOT a simulator reply. The request ' +
          'fell through to the nginx SPA fallback — there is no /powergrid-simu/ proxy in the running ' +
          'nginx config, so the action never reached the simulator.'
      )
    return res
  } catch (err) {
    const e = err as { response?: { status?: number; data?: unknown }; message?: string }
    console.error(
      '[PowerGrid][apply] request FAILED — HTTP',
      e.response?.status ?? '(no response / network error)',
      e.response?.data ?? e.message ?? err
    )
    throw err
  }
}

/** The decision point the operator can go back to, if any (see the simulator's branching) */
export type RewindStatus = {
  available: boolean
  decision: null | {
    decision: number
    step: number
    context_date: string
    trigger: string[]
    /** Trials made so far at this decision point; the last one is running */
    trials: number
  }
}

/** What a trial led to, over its own branch or over the fixed horizon */
export type TrialMetrics = {
  steps: number
  max_rho: number
  overload_steps: number
  max_lines_disconnected: number
  game_over: boolean
  game_over_step: number | null
  last_step: number | null
}

export type PowerGridTrials = {
  horizon_steps: number
  decisions: {
    decision: number
    step: number
    context_date: string
    trigger: string[]
    status: string
    trials: {
      trial: number
      recommendation: { summary: string; is_do_nothing: boolean }
      applied_at: string
      ended_by: 'running' | 'rewind' | 'next_decision'
      incidents: number
      branch: TrialMetrics
      horizon: TrialMetrics
    }[]
  }[]
}

const simulator = () => import.meta.env.VITE_POWERGRID_SIMU

/** False when the frontend is built without the PowerGrid simulator */
export function hasSimulator() {
  const base = simulator()
  return !!base && base !== 'false'
}

/**
 * A read polled every few seconds: plain fetch rather than the http client,
 * whose every request blinks the navbar's request indicator and whose errors
 * open a modal - a simulator that is not running is not the operator's problem.
 * undefined when it cannot be read.
 */
async function poll<T>(path: string): Promise<T | undefined> {
  try {
    const response = await fetch(simulator() + path, { signal: AbortSignal.timeout(4000) })
    return response.ok ? ((await response.json()) as T) : undefined
  } catch {
    return undefined
  }
}

export function getRewindStatus() {
  return poll<RewindStatus>('/api/v1/rewind')
}

export function getTrials() {
  return poll<PowerGridTrials>('/api/v1/trials')
}

/** Back to the last decision point where a recommendation was applied */
export function rewind() {
  return http.post<RewindStatus & { message: string }>(simulator() + '/api/v1/rewind')
}
