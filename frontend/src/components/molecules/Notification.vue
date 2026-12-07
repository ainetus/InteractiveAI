<template>
  <Card :orientation class="cab-notification" :color="criticalityToColor(criticality)">
    <template #outer>
      <aside><slot name="outer"></slot></aside>
    </template>
    <header>
      <b><slot name="title"></slot></b>
      <aside><slot name="severity"></slot></aside>
    </header>
    <main><slot></slot></main>
    <footer><slot name="actions"></slot></footer>
  </Card>
</template>
<script setup lang="ts">
import type { Criticality } from '@/types/cards'
import { criticalityToColor } from '@/utils/utils'

import Card from '../atoms/Card.vue'

withDefaults(
  defineProps<{
    orientation?: 'left' | 'right' | 'top' | 'bottom'
    criticality: Criticality
  }>(),
  { orientation: 'left' }
)
</script>
<style lang="scss">
.cab-notification {
  scroll-snap-align: start;

  header {
    color: var(--color-card);
    display: flex;
    justify-content: space-between;
    align-items: center;
    aside {
      display: flex;
      align-items: center;
      font-size: 0.75rem;
    }
  }
  main {
    font-size: 0.875rem;
  }

  footer {
    display: flex;
    gap: var(--spacing-1);
  }
}

// An event of a branch the operator went back from (NotificationTreeNode sets
// `abandoned`): still there to be seen, but plainly out of play
.cab-notification.abandoned {
  opacity: 0.55;
  filter: grayscale(1);
  cursor: default;
  .cab-card-inner {
    border-style: dashed;
  }
}

// The incident being handled (NotificationTreeNode sets `active`): stands out
// from the others, so the operator still knows which one is open. The outline
// is drawn inside the card, the scrolling list would clip it otherwise.
.cab-notification.active {
  outline: calc(var(--unit) * 0.75) solid var(--color-primary);
  outline-offset: calc(var(--unit) * -0.75);
  .cab-card-inner {
    --color-card-inner: color-mix(in srgb, var(--color-primary), var(--color-grey-100) 82%);
  }
}
</style>
