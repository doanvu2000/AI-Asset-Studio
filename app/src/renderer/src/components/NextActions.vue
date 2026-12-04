<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, type Component } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { ChevronRight, CircleCheck, ListChecks, Package, ScanSearch, TriangleAlert, Workflow } from '@lucide/vue'
import type { FlowBatchSummary, NextActions } from '@/api/types'
import PackDialog from '@/components/PackDialog.vue'
import { useGates } from '@/stores/gates'
import { useRecipes } from '@/stores/recipes'
import { useRuns } from '@/stores/runs'
import { useProjects } from '@/stores/projects'
import { api, useConnection } from '@/stores/connection'

interface Row {
  key: string
  icon: Component
  tone: 'human' | 'danger' | 'accent' | 'muted'
  text: string
  sub?: string
  label: string
  to?: RouteLocationRaw
  act?: () => void
}

const MAX_ROWS = 6
const DAY_S = 86400
const REFRESH_MS = 2500

const gates = useGates()
const runs = useRuns()
const recipes = useRecipes()
const projects = useProjects()
const conn = useConnection()
const router = useRouter()

const remote = ref<NextActions | null>(null)
const batches = ref<FlowBatchSummary[]>([])
const loaded = ref(false)
const packFor = ref<string | null>(null)
const clock = ref(Date.now() / 1000)

function runTitle(runId: string): string {
  const r = runs.runs.get(runId)
  if (!r) return 'Lượt chạy'
  return r.title || recipes.byId(r.recipe_id)?.name || 'Lượt chạy'
}

const gateRow = computed<Row | null>(() => {
  const n = gates.count
  if (!n) return null
  const latest = gates.list.reduce((a, b) => (b.since > a.since ? b : a), gates.list[0]!)
  return {
    key: 'gates',
    icon: ListChecks,
    tone: 'human',
    text: `${n} cổng duyệt đang chờ bạn`,
    sub: `Mới nhất: ${runTitle(latest.runId)}`,
    label: 'Duyệt',
    to: n === 1 ? { path: '/gates', query: { step: latest.stepId } } : '/gates'
  }
})

const failedRow = computed<Row | null>(() => {
  const since = clock.value - DAY_S
  const failed = runs.runList.filter((r) => r.status === 'failed' && (r.ended_at ?? r.created_at) > since)
  if (!failed.length) return null
  const latest = failed.reduce((a, b) => ((b.ended_at ?? b.created_at) > (a.ended_at ?? a.created_at) ? b : a), failed[0]!)
  return {
    key: 'failed',
    icon: TriangleAlert,
    tone: 'danger',
    text: `${failed.length} lượt chạy lỗi trong 24 giờ qua`,
    sub: `Mới nhất: ${runTitle(latest.id)}`,
    label: 'Xem lỗi',
    to: `/runs/${latest.id}`
  }
})

const packRows = computed<Row[]>(() =>
  (remote.value?.unpacked ?? []).map((p) => ({
    key: `pack-${p.project_id}`,
    icon: Package,
    tone: 'accent',
    text: `${p.name}: ${p.approved} asset đã duyệt, chưa đóng gói`,
    sub: p.last_pack_at ? 'Có asset duyệt sau lần đóng gói gần nhất' : 'Chưa đóng gói lần nào',
    label: 'Đóng gói',
    act: () => (packFor.value = p.project_id)
  }))
)

const auditRows = computed<Row[]>(() =>
  (remote.value?.stale_audits ?? []).map((a) => {
    const days = a.last_audit_at ? Math.floor((clock.value - a.last_audit_at) / DAY_S) : null
    return {
      key: `audit-${a.project_id}`,
      icon: ScanSearch,
      tone: 'accent',
      text: days === null ? `${a.name}: thư mục xuất chưa audit` : `${a.name}: audit lần cuối ${days} ngày trước`,
      sub: a.folder,
      label: 'Audit',
      to: { path: '/audit', query: { folder: a.folder, scan: '1' } }
    } satisfies Row
  })
)

const batchRows = computed<Row[]>(() =>
  batches.value
    .filter((b) => (b.status === 'failed' || b.status === 'running') && clock.value - b.created_at < 7 * DAY_S)
    .map((b) => {
      const bad = b.counts.failed ?? 0
      const done = b.counts.succeeded ?? 0
      return {
        key: `batch-${b.id}`,
        icon: Workflow,
        tone: bad ? 'danger' : 'muted',
        text: bad ? `Flow batch "${b.title || b.id}": ${bad}/${b.total} lượt lỗi` : `Flow batch "${b.title || b.id}" đang chạy ${done}/${b.total}`,
        label: bad ? 'Xem và chạy lại' : 'Theo dõi',
        to: `/flows/batches/${b.id}`
      } satisfies Row
    })
)

const groups = computed<Row[][]>(() => [[gateRow.value], [failedRow.value], packRows.value, auditRows.value, batchRows.value].map((g) => g.filter((r): r is Row => !!r)))
const all = computed<Row[]>(() => groups.value.flat())
const rows = computed<Row[]>(() => {
  const first = new Set(groups.value.map((g) => g[0]).filter((r): r is Row => !!r))
  const room = Math.max(0, MAX_ROWS - first.size)
  const rest = all.value.filter((r) => !first.has(r)).slice(0, room)
  const keep = new Set([...first, ...rest])
  return all.value.filter((r) => keep.has(r))
})
const hidden = computed(() => all.value.length - rows.value.length)
const showEmpty = computed(() => !rows.value.length && (loaded.value || !conn.transport))

let seq = 0
async function refresh(): Promise<void> {
  if (!conn.transport) return
  const mine = ++seq
  clock.value = Date.now() / 1000
  const [a, b] = await Promise.allSettled([api().nextActions(), api().flowBatches(20)])
  if (mine !== seq) return
  if (a.status === 'fulfilled') remote.value = a.value
  if (b.status === 'fulfilled') batches.value = b.value
  loaded.value = true
}

let timer: ReturnType<typeof setTimeout> | undefined
function later(): void {
  clearTimeout(timer)
  timer = setTimeout(() => void refresh(), REFRESH_MS)
}

watch(
  () => conn.transport,
  (t) => {
    if (t) void refresh()
  },
  { immediate: true }
)
watch(
  () => [runs.runList.length, runs.runningRuns.length, gates.count, projects.list.reduce((n, p) => n + (projects.summaryOf(p.id)?.approved_versions ?? 0), 0)].join(':'),
  later
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  seq++
})

function go(r: Row): void {
  if (r.act) r.act()
  else if (r.to) void router.push(r.to)
}
</script>

<template>
  <section class="sec" aria-labelledby="sec-next">
    <div class="sec-head">
      <h2 id="sec-next" class="section-label">
        Việc tiếp theo <span v-if="all.length" class="num count">{{ all.length }}</span>
      </h2>
    </div>
    <div v-if="rows.length" v-auto-animate class="list card">
      <div v-for="r in rows" :key="r.key" class="row" :class="r.tone">
        <span class="ic"><component :is="r.icon" :size="18" /></span>
        <span class="txt">
          <span class="headline t">{{ r.text }}</span>
          <span v-if="r.sub" class="caption s">{{ r.sub }}</span>
        </span>
        <button type="button" class="btn go" @click="go(r)">{{ r.label }} <ChevronRight :size="14" /></button>
      </div>
      <p v-if="hidden > 0" class="more caption">và <span class="num">{{ hidden }}</span> việc khác</p>
    </div>
    <p v-else-if="showEmpty" class="empty callout"><CircleCheck :size="16" /> Không có việc gì đang chờ</p>
    <div v-else class="skel" aria-hidden="true" />
    <PackDialog v-if="packFor" :open="true" :project-id="packFor" @close="packFor = null" />
  </section>
</template>

<style scoped>
.sec {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--sp-3);
}
.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sec-head .section-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.count {
  min-width: 18px;
  height: 18px;
  padding: 0 6px;
  border-radius: 9px;
  display: inline-grid;
  place-items: center;
  font-size: var(--fs-caption);
  color: var(--text-2);
  background: var(--bg-active);
}
.list {
  display: grid;
  overflow: hidden;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  padding: var(--sp-2) var(--sp-4);
}
.row + .row {
  border-top: 1px solid var(--hair-soft);
}
.ic {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  color: var(--text-2);
  background: var(--bg-sunken);
}
.human .ic {
  color: var(--st-human);
}
.danger .ic {
  color: var(--st-fail);
}
.accent .ic {
  color: var(--accent);
}
.txt {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 1px;
}
.t,
.s {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.go {
  flex: none;
  gap: 4px;
}
.more {
  padding: var(--sp-2) var(--sp-4);
  border-top: 1px solid var(--hair-soft);
}
.empty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 2px 0;
}
.skel {
  height: 58px;
  border-radius: var(--r-md);
  background: var(--bg-sunken);
}
</style>
