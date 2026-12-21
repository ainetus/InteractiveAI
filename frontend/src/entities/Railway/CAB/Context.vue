<template>
  <Context
    :tabs="[
      $t('cab.tab.map')
    ]">
    <Map
      v-if="appStore.tab.context === 0"
      :tile-layers="[
  'http://{s}.tile.osm.org/{z}/{x}/{y}.png',
  'https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png'
]"
 />
  </Context>
</template>
<script setup lang="ts">
import { computed, onBeforeMount, onUnmounted, ref, watchEffect } from 'vue'

import Context from '@/components/organisms/CAB/Context.vue'
import Map from '@/components/organisms/Map.vue'
import { sessionContextArrived } from '@/entities/Railway/sessionEvents'
import type { Railway } from '@/entities/Railway/types'
import { useAppStore } from '@/stores/app'
import { useCardsStore } from '@/stores/cards'
import { useMapStore } from '@/stores/components/map'
import { useServicesStore } from '@/stores/services'
import type { Card } from '@/types/cards'
import { criticalityToColor } from '@/utils/utils'

const servicesStore = useServicesStore()
const mapStore = useMapStore()
const cardsStore = useCardsStore()
const appStore = useAppStore()

/**
 * The incidents in progress: still in the notifications (neither ended nor
 * deleted) and not resolved by an applied recommendation. Only their trains
 * are shown on the map.
 */
const incidents = computed(() =>
  cardsStore.cards('Railway').filter((card) => card.data.criticality !== 'ND')
)

/** Trains of the latest context, all of them: filtered when drawn */
const trains = ref<Railway['Context']['trains']>([])

watchEffect(() => {
  mapStore.removeCategoryWaypoint('EVENT')
  for (const train of incidents.value)
    if (train.data.metadata.latitude && train.data.metadata.longitude)
      mapStore.addWaypoint({
        // Also the marker's tooltip; the train tells apart two incidents of the same type
        id: `${train.data.metadata.event_type} · ${train.data.metadata.id_train}`,
        lat: train.data.metadata.latitude,
        lng: train.data.metadata.longitude,
        category: 'EVENT',
        options: {
          stroke: true,
          radius: 8,
          color: `var(--color-${criticalityToColor(train.data.criticality)})`,
          fillColor: `var(--color-${criticalityToColor(train.data.criticality)})`,
          weight: 16,
          opacity: 0.5
        }
      })
})

// Redrawn when a context comes and when an incident starts or ends
watchEffect(() => {
  // Not a Map: the name is the map component's here
  const byTrain: Record<string, Card<'Railway'>> = {}
  for (const card of incidents.value) byTrain[card.data.metadata.id_train] = card
  mapStore.resetContextWaypoints()
  for (const train of trains.value) {
    const incident = byTrain[train.id_train]
    if (!incident) continue
    mapStore.addContextWaypoint({
      lat: train.latitude,
      lng: train.longitude,
      id: train.id_train,
      severity: incident.severity
    })
  }
})

onBeforeMount(async () => {
  await servicesStore.getContext('Railway', (context) => {
    trains.value = context.data.trains
    sessionContextArrived()
  })
})

onUnmounted(() => {
  servicesStore.stopContext()
})
</script>
