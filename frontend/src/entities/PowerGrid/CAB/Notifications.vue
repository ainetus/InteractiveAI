<template>
  <Notifications
    entity="PowerGrid"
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
    ]"
    :selection="
      (card) => {
        card.read = true
        // An abandoned trial's event is only there to be seen
        appStore._card =
          card.severity === 'INFORMATION' || card.data.metadata.branch_status === 'abandoned'
            ? undefined
            : card
      }
    ">
    <template #title="{ card }">
      {{ card.titleTranslated }}
      <span
        v-if="card.data.metadata.branch_status === 'abandoned'"
        class="powergrid-trial abandoned">
        {{ $t('PowerGrid.trial.abandoned', { trial: card.data.metadata.trial ?? 1 }) }}
      </span>
      <span v-else-if="(card.data.metadata.trial ?? 1) > 1" class="powergrid-trial">
        {{ $t('PowerGrid.trial.badge', { trial: card.data.metadata.trial }) }}
      </span>
    </template>
    <template #severity>Safety</template>
    <template #icon="{ card }">
      <Zap
        v-if="card.severity === 'ALARM'"
        :fill="`var(--color-${criticalityToColor(card.data.criticality)})`"
        :color="`var(--color-${criticalityToColor(card.data.criticality)})`"
        :height="16" />
      <SVG
        v-else
        src="/img/icons/toolbox.svg"
        :fill="`var(--color-${criticalityToColor(card.data.criticality)})`"
        :width="16"
        class="ml-1"></SVG>
    </template>
    <template #actions="{ card, deletion, hasBeenAcknowledged }">
      <Tooltip v-if="!hasBeenAcknowledged">
        <template #tooltip>{{ $t('card.actions.delete.tooltip') }}</template>
        <Button size="small" color="secondary" @click.stop="deletion(card)">
          <Inbox :height="12" />
        </Button>
      </Tooltip>
    </template>
  </Notifications>
</template>
<script setup lang="ts">
import { Inbox, Zap } from 'lucide-vue-next'

import Button from '@/components/atoms/Button.vue'
import SVG from '@/components/atoms/SVG.vue'
import Tooltip from '@/components/atoms/Tooltip.vue'
import Notifications from '@/components/organisms/CAB/Notifications.vue'
import { useAppStore } from '@/stores/app'
import type { Criticality } from '@/types/cards'
import { criticalityToColor } from '@/utils/utils'

const FILTER: Criticality[] = ['HIGH', 'MEDIUM', 'LOW', 'ND']

const appStore = useAppStore()
</script>
<style lang="scss">
.powergrid-trial {
  display: inline-block;
  margin-left: calc(var(--unit) * 0.5);
  padding: 0 calc(var(--unit) * 0.75);
  border-radius: var(--radius-circular);
  font-size: 0.75rem;
  font-weight: 600;
  vertical-align: middle;
  color: var(--color-text-inverted);
  background: var(--color-primary);

  &.abandoned {
    color: var(--color-text);
    background: var(--color-grey-300);
  }
}
</style>
