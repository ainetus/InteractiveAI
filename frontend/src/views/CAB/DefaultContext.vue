<!--
  SPDX-License-Identifier: MPL-2.0

  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at https://mozilla.org/MPL/2.0/.
-->
<template>
  <Context :tabs="[$t('cab.tab.context')]">
    {{ servicesStore.context('PowerGrid') }}
  </Context>
</template>
<script setup lang="ts">
import { onBeforeMount, onUnmounted } from 'vue'

import Context from '@/components/organisms/CAB/Context.vue'
import { useServicesStore } from '@/stores/services'

const servicesStore = useServicesStore()


onBeforeMount(async () => {
  await servicesStore.getContext()
})

onUnmounted(() => {
  servicesStore.stopContext()
})
</script>
