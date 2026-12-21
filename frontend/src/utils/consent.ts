/**
 * User consent for collecting and using cognitive/stress data.
 *
 * The operator is asked at login whether the platform may fetch their
 * cognitive and stress state. When consent is NOT given, cognitive data must
 * not be fetched, recorded in session traces, or sent to the AI agent.
 *
 * Backed by localStorage (single source of truth) so it can be read from both
 * Pinia stores and plain utility modules without creating circular imports.
 * The default — no stored value — is treated as "no consent", the safe default.
 */

import { ref } from 'vue'

const CONSENT_KEY = 'cognitiveConsent'

/**
 * True while the consent question asked at login is waiting for an answer.
 * The session's other start-up popups (e.g. Railway's mode choice) wait for it,
 * so that consent is always asked first. Not persisted: a reload drops the
 * pending modal along with it, leaving the "no consent" default.
 */
export const consentPending = ref(false)

/** Record the operator's consent decision. */
export function setCognitiveConsent(value: boolean): void {
  localStorage.setItem(CONSENT_KEY, value ? 'true' : 'false')
}

/** True only when the operator has explicitly consented. */
export function hasCognitiveConsent(): boolean {
  return localStorage.getItem(CONSENT_KEY) === 'true'
}

/** Forget any previous decision (e.g. on logout) so the next login re-asks. */
export function clearCognitiveConsent(): void {
  consentPending.value = false
  localStorage.removeItem(CONSENT_KEY)
}
