<!--
  SPDX-License-Identifier: MPL-2.0

  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at https://mozilla.org/MPL/2.0/.
-->
<template>
  <template v-if="steps.length > 1">
    <div class="flex flex-center-x">
      <Button color="secondary" data-projection @click="open = true">
        {{ $t('Railway.projection.show') }}
      </Button>
    </div>
    <Teleport to="body">
      <Modal v-if="open" type="info" @close="open = false">
        <div class="railway-projection">
          <h2>{{ $t('Railway.projection.title') }}</h2>
          <p>{{ $t('Railway.projection.description') }}</p>
          <select v-model="kpi" name="kpi" aria-label="KPI">
            <option v-for="row of rows" :key="row.key" :value="row.key">
              {{
                row.train
                  ? `${$t('Railway.kpis.delay')} – ${row.train}`
                  : $t(`Railway.kpis.${row.key}`)
              }}
            </option>
          </select>
          <!-- pointer or arrow keys pick the step the table below reads out -->
          <svg
            :viewBox="`0 0 ${W} ${H}`"
            role="img"
            tabindex="0"
            :aria-label="$t('Railway.projection.description')"
            @pointermove="onPointer"
            @pointerleave="picked = undefined"
            @keydown.left.prevent="pick(index - 1)"
            @keydown.right.prevent="pick(index + 1)">
            <g v-for="tick of yTicks" :key="`y${tick}`" class="tick">
              <line :x1="ML" :x2="W - MR" :y1="y(tick)" :y2="y(tick)" />
              <text :x="ML - 6" :y="y(tick)" text-anchor="end" dominant-baseline="central">
                {{ tick }}
              </text>
            </g>
            <text
              v-for="tick of x.ticks(6)"
              :key="`x${tick}`"
              :x="x(tick)"
              :y="H - MB + 16"
              text-anchor="middle">
              {{ tick }}
            </text>
            <text :x="(ML + W - MR) / 2" :y="H - 4" text-anchor="middle">
              {{ $t('Railway.zwl.step') }}
            </text>
            <line class="pick" :x1="x(steps[index])" :x2="x(steps[index])" :y1="MT" :y2="H - MB" />
            <polyline
              v-for="(line, i) of lines"
              :key="i"
              class="plan"
              :points="line.map((value, j) => `${x(steps[j])},${y(value)}`).join(' ')"
              v-bind="style(i)" />
          </svg>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>{{ $t('Railway.status.step', { step: steps[index] }) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(recommendation, i) of recommendations"
                :key="recommendation.title"
                :class="{ active: selected?.title === recommendation.title }">
                <td>
                  <svg class="key" viewBox="0 0 28 8">
                    <line class="plan" x1="1" x2="27" y1="4" y2="4" v-bind="style(i)" />
                  </svg>
                  R{{ i }}: {{ recommendation.title }}
                </td>
                <td>{{ lines[i][index] }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Modal>
    </Teleport>
  </template>
</template>
<script setup lang="ts">
import { scaleLinear } from 'd3'
import { computed, ref } from 'vue'

import Button from '@/components/atoms/Button.vue'
import Modal from '@/components/atoms/Modal.vue'
import type { Recommendation } from '@/types/services'
import { clamp } from '@/utils/utils'

import { kpiRows, projectionLines } from '../kpis'

/**
 * "Show KPI projections": how a KPI develops under each of an agent's plans (A3S), step by step to
 * the end of the run, in a popup. Renders nothing for the scripted options, which have end values
 * only.
 */
const props = defineProps<{
  recommendations: Recommendation<'Railway'>[]
  selected?: Recommendation<'Railway'>
}>()

// drawing units; the SVG scales to the popup
const W = 440
const H = 220
const ML = 34 // room for the values
const MR = 10
const MT = 8
const MB = 36 // room for the steps and their title

// One colour and dash per plan, R0 first. No colour of a train (colors.ts), and the dashes keep
// lines apart that run on top of each other, as plans do until they differ.
const PLANS = [
  { stroke: '#e8690c', 'stroke-dasharray': undefined },
  { stroke: '#b5179e', 'stroke-dasharray': '9 7' },
  { stroke: '#7d6000', 'stroke-dasharray': '2 7' }
]
const style = (index: number) => PLANS[index % PLANS.length]

const open = ref(false)
const kpi = ref('delay')
const picked = ref<number>() // index into `steps`; none: the last step, the plan's outcome

const rows = computed(() => kpiRows(props.recommendations.map((r) => r.kpis)))
const projection = computed(() => projectionLines(props.recommendations, kpi.value))
const steps = computed(() => projection.value.steps)
const lines = computed(() => projection.value.lines)
const index = computed(() => picked.value ?? steps.value.length - 1)

const x = computed(() =>
  scaleLinear()
    .domain([steps.value[0], steps.value[steps.value.length - 1]])
    .range([ML, W - MR])
)
const y = computed(() => {
  const values = lines.value.flat()
  // delays start at 0; without any delay the axis still needs a height
  return scaleLinear()
    .domain([Math.min(...values), Math.max(1, ...values)])
    .nice(4)
    .range([H - MB, MT])
})
const yTicks = computed(() => y.value.ticks(4).filter(Number.isInteger))

function pick(i: number) {
  picked.value = clamp(i, steps.value.length - 1)
}

function onPointer(event: PointerEvent) {
  const box = (event.currentTarget as SVGElement).getBoundingClientRect()
  const step = Math.round(x.value.invert(((event.clientX - box.left) / box.width) * W))
  pick(step - steps.value[0])
}
</script>
<style lang="scss">
.railway-projection {
  width: calc(var(--unit) * 56);
  max-width: 100%;
  margin-bottom: var(--spacing-1);
  h2,
  p {
    margin: 0 0 var(--spacing-1);
  }
  p,
  text {
    color: var(--color-grey-600);
    fill: var(--color-grey-600);
    font-size: 0.8rem;
  }
  svg {
    display: block;
    width: 100%;
    margin: var(--spacing-1) 0;
  }
  .tick line {
    stroke: var(--color-grey-300);
  }
  .pick {
    stroke: var(--color-grey-600);
  }
  .plan {
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  table {
    width: 100%;
    font-variant-numeric: tabular-nums;
  }
  .key {
    display: inline-block;
    width: 28px;
    margin: 0 var(--spacing-1) 0 0;
    vertical-align: middle;
  }
  th {
    font-weight: normal;
    color: var(--color-grey-600);
  }
  th,
  td {
    padding: 2px 0;
    text-align: left;
  }
  th:last-child,
  td:last-child {
    text-align: right;
  }
  td:last-child,
  .active {
    font-weight: 700;
  }
}
</style>
