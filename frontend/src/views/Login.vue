<template>
  <form @submit.prevent="login">
    <Avatar :size="300" />
    <input
      v-model="username"
      type="text"
      autofocus
      autocomplete="username"
      class="cab-input mb-2"
      :placeholder="$t('input.placeholder.username')" />
    <input
      v-model="password"
      autocomplete="current-password"
      type="password"
      class="cab-input mb-2"
      :placeholder="$t('input.placeholder.password')" />
    <!-- Only here: switching during a session would leave the events already received in the other language -->
    <LanguageSwitch class="mb-2" />
    <Button type="submit">{{ $t('button.login') }}</Button>
  </form>
</template>
<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

import Avatar from '@/components/atoms/Avatar.vue'
import Button from '@/components/atoms/Button.vue'
import LanguageSwitch from '@/components/molecules/LanguageSwitch.vue'
import router from '@/router'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { consentPending, setCognitiveConsent } from '@/utils/consent'

const authStore = useAuthStore()
const appStore = useAppStore()
const { t } = useI18n()

const username = ref('')
const password = ref('')

async function login() {
  await authStore.login(username.value, password.value)
  // Ask the operator whether cognitive/stress data may be collected. Default to
  // "no consent" until they explicitly accept, so nothing is collected in the
  // gap before they answer.
  setCognitiveConsent(false)
  consentPending.value = true
  appStore.addModal({
    data: t('modal.consent.cognitive'),
    type: 'choice',
    labels: { yes: t('modal.consent.accept'), no: t('modal.consent.decline') },
    callback: (success: boolean) => {
      setCognitiveConsent(success)
      consentPending.value = false
    }
  })
  router.push('/')
}
</script>
<style scoped>
form {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
</style>
