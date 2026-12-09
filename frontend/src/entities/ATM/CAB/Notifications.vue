<!--
  SPDX-License-Identifier: MPL-2.0

  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at https://mozilla.org/MPL/2.0/.
-->
<template>
  <Notifications
    entity="ATM"
    :sections="[
      {
        name: 'main',
        weight: 2,
        filter: (card) => FILTER.includes(card.data.criticality)
      },
      {
        name: 'sub',
        weight: 1,
        filter: (card) => !FILTER.includes(card.data.criticality)
      }
    ]"></Notifications>
</template>
<script setup lang="ts">
import Notifications from '@/components/organisms/CAB/Notifications.vue'
import type { Criticality } from '@/types/cards'

const FILTER: Criticality[] = ['HIGH', 'MEDIUM', 'LOW', 'ND']
</script>
