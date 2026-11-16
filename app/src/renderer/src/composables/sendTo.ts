import { onScopeDispose, shallowRef, watch } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'
import type { BlobRef, ProjectRow, RecipeInfo, RecipeInputSpec, WorkflowDef } from '@/api/types'
import { NO_PROJECT } from '@/api/types'
import { fits, followUps, prefillQuery, PREFILL_PREFIX } from './followUp'
import { isBlobType } from './flows'

export type SendTarget = 'recipe' | 'restyle' | 'audit' | 'pack' | 'gallery' | 'import' | 'flow'

/** What the caller has in hand; each destination only shows when the fields it needs are present. */
export interface SendSource {
  projectId?: string
  /** First image/file feeds recipe suggestions and Restyle's style reference. */
  blobs?: BlobRef[]
  batchBlobs?: BlobRef[]
  batchSkipped?: number
  runId?: string
  versionIds?: string[]
  /** Steps whose assets Pack preselects. */
  stepIds?: string[]
  /** Project folder on disk (Audit/Restyle) and files inside it, relative. */
  folder?: string
  files?: string[]
  /** Absolute paths of files outside the Library that "Nhập vào thư viện" copies in. */
  importPaths?: string[]
  /** Blobs already in the store that "Nhập vào thư viện" turns into versions (gate candidates). */
  importBlobs?: BlobRef[]
  /** Hide destinations that would point back at the screen the menu sits on. */
  omit?: SendTarget[]
}

export interface SendItem {
  id: string
  target: SendTarget
  label: string
  hint?: string
  notice?: string
  to?: { path: string; query: LocationQueryRaw }
}

const MAX_RECIPES = 4
const MAX_FLOWS = 4
export const MAX_BATCH_SEND = 50
const IMAGE_EXT = /\.(png|jpe?g|webp)$/i
/** Joins scan-relative paths onto the folder using the folder's own separator. */
export function absolutePaths(root: string, rels: string[]): string[] {
  const sep = root.includes('\\') ? '\\' : '/'
  const base = root.replace(/[\\/]+$/, '')
  return rels.filter((r) => IMAGE_EXT.test(r)).map((r) => `${base}${sep}${r.replace(/[\\/]+/g, sep)}`)
}
const globOf = (rel: string): string => rel.replace(/[,*?[\]]/g, '?')

/** Flows with a blob input that accepts `b`, paired with that input's name (required inputs first). */
export function flowTargets(flows: WorkflowDef[], b: BlobRef): Array<[WorkflowDef, string]> {
  const out: Array<[WorkflowDef, string]> = []
  for (const def of flows) {
    const blobs = Object.entries(def.inputs ?? {}).filter(([, sp]) => isBlobType(sp.type))
    const pick = blobs.find(([, sp]) => sp.required !== false && fits(sp as RecipeInputSpec, b)) ?? blobs.find(([, sp]) => fits(sp as RecipeInputSpec, b))
    if (pick) out.push([def, pick[0]])
  }
  return out.sort((a, c) => a[0].title.localeCompare(c[0].title, 'vi'))
}

const isImageInput = (t: string): boolean => t === 'image' || t === 'images'

export function batchFlowTargets(flows: WorkflowDef[], blobs: BlobRef[]): Array<[WorkflowDef, string]> {
  const out: Array<[WorkflowDef, string]> = []
  for (const def of flows) {
    const pick = Object.entries(def.inputs ?? {}).find(([, sp]) => isImageInput(sp.type))
    if (pick && blobs.every((b) => fits(pick[1] as RecipeInputSpec, b))) out.push([def, pick[0]])
  }
  return out.sort((a, c) => a[0].title.localeCompare(c[0].title, 'vi'))
}

export function batchRecipeTargets(recipes: RecipeInfo[], blobs: BlobRef[]): RecipeInfo[] {
  const per = blobs.map((b) => followUps(recipes, b, {}).filter((f) => !f.missing.length))
  return per[0]
    ?.map((f) => f.recipe)
    .filter((r) => {
      const name = Object.entries(r.inputs).find(([, sp]) => sp.type === 'image' || sp.type === 'mesh')?.[0]
      return !!name && per.every((list) => list.some((f) => f.recipe.id === r.id && !!f.prefill[name]?.length))
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'vi')) ?? []
}

export function sendItems(src: SendSource, recipes: RecipeInfo[], project?: ProjectRow, flows: WorkflowDef[] = []): SendItem[] {
  const out: SendItem[] = []
  const pid = src.projectId && src.projectId !== NO_PROJECT ? src.projectId : undefined
  const skip = new Set(src.omit)
  const first = src.blobs?.[0]
  const images = [...new Map((src.batchBlobs ?? []).filter((b) => b.mime.startsWith('image/')).map((b) => [b.hash, b])).values()]
  if (first && images.length < 2 && !skip.has('recipe'))
    for (const f of followUps(recipes, first, {}).filter((x) => !x.missing.length).slice(0, MAX_RECIPES))
      out.push({ id: `recipe-${f.recipe.id}`, target: 'recipe', label: f.recipe.name, hint: 'Tạo mới', to: { path: '/new', query: prefillQuery(f.recipe.id, f.prefill, pid) } })

  if (first && !skip.has('flow')) {
    const query = (name: string): LocationQueryRaw => ({ [`${PREFILL_PREFIX}${name}`]: first.hash, project: pid })
    for (const [def, name] of flowTargets(flows, first).slice(0, MAX_FLOWS))
      out.push({ id: `flow-${def.id}`, target: 'flow', label: `Chạy flow: ${def.title}`, hint: 'Chuỗi tự động', to: { path: `/flows/${encodeURIComponent(def.id)}/run`, query: query(name) } })
  }

  if (images.length >= 2) {
    const used = images.slice(0, MAX_BATCH_SEND)
    const n = used.length
    const notes: string[] = []
    if (images.length > used.length) notes.push(`Chỉ nhận ${MAX_BATCH_SEND} ảnh đầu trong ${images.length} ảnh`)
    if (src.batchSkipped) notes.push(`Bỏ ${src.batchSkipped} asset không phải ảnh`)
    const notice = notes.length ? notes.join(', ') : undefined
    const hint = `${n} ảnh${src.batchSkipped ? `, bỏ ${src.batchSkipped} file` : ''}`
    const hashes = used.map((b) => b.hash).join(',')
    if (!skip.has('recipe'))
      for (const r of batchRecipeTargets(recipes, used).slice(0, MAX_RECIPES))
        out.push({ id: `recipe-batch-${r.id}`, target: 'recipe', label: `Chạy recipe cho ${n} ảnh: ${r.name}`, hint, notice, to: { path: '/new', query: { recipe: r.id, mode: 'batch', batch: hashes, project: pid } } })
    if (!skip.has('flow'))
      for (const [def] of batchFlowTargets(flows, used).slice(0, MAX_FLOWS))
        out.push({ id: `flow-batch-${def.id}`, target: 'flow', label: `Chạy flow cho ${n} ảnh: ${def.title}`, hint, notice, to: { path: `/flows/${encodeURIComponent(def.id)}/run`, query: { batch: hashes, project: pid } } })
  }

  const folder = src.folder ?? (project?.auto_export_dir || undefined)
  const rels = (src.files ?? []).filter((r) => IMAGE_EXT.test(r))
  if (!skip.has('restyle')) {
    const query: LocationQueryRaw = { project: pid }
    if (src.folder) {
      query.folder = src.folder
      if (rels.length) query.include = rels.map(globOf).join(',')
      query.scan = '1'
      out.push({ id: 'restyle', target: 'restyle', label: 'Restyle', hint: rels.length ? `${rels.length} ảnh đã chọn` : 'cả thư mục', to: { path: '/restyle', query } })
    } else if (first?.mime.startsWith('image/')) {
      query.ref = first.hash
      out.push({ id: 'restyle', target: 'restyle', label: 'Restyle', hint: 'làm ảnh style tham chiếu', to: { path: '/restyle', query } })
    } else if (pid) out.push({ id: 'restyle', target: 'restyle', label: 'Restyle', hint: 'dùng style dự án', to: { path: '/restyle', query } })
  }
  if (folder && !skip.has('audit'))
    out.push({ id: 'audit', target: 'audit', label: 'Kiểm tra project', hint: src.folder ? undefined : 'thư mục xuất của dự án', to: { path: '/audit', query: { folder, scan: '1' } } })
  if (src.stepIds?.length && pid && !skip.has('pack')) out.push({ id: 'pack', target: 'pack', label: 'Đóng gói asset pack', hint: `${src.stepIds.length} asset` })
  const importCount = (src.importPaths?.length ?? 0) + (src.importBlobs?.length ?? 0)
  if (importCount && !skip.has('import'))
    out.push({ id: 'import', target: 'import', label: 'Nhập vào thư viện', hint: importCount === 1 && src.importBlobs?.[0]?.name ? src.importBlobs[0].name : `${importCount} file` })
  if ((pid || src.runId || src.versionIds?.length) && !skip.has('gallery')) {
    const query: LocationQueryRaw = { project: pid, run: src.runId, focus: src.versionIds?.[0] }
    out.push({ id: 'gallery', target: 'gallery', label: 'Thư viện', hint: src.versionIds?.length ? 'làm nổi bản này' : src.runId ? 'bản của lượt chạy' : 'lọc theo dự án', to: { path: '/gallery', query } })
  }
  return out
}

export class SentFileMismatch extends Error {}

export interface RecentSend {
  target: SendTarget
  label: string
  source?: string
  to: { path: string; query: LocationQueryRaw }
  at: number
}

const RECENT_KEY = 'sendto:recent'
const RECENT_MAX = 8
// Destination views report a missing file long after the push, so only a send this recent can be blamed for it.
const BLAME_MS = 15000
const recentKey = (to: RecentSend['to']): string => JSON.stringify([to.path, to.query])

function readRecent(): RecentSend[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((r): r is RecentSend => !!r && typeof r.label === 'string' && typeof r.at === 'number' && typeof r.to?.path === 'string' && r.to.path.startsWith('/') && typeof r.to.query === 'object' && r.to.query !== null)
      .slice(0, RECENT_MAX)
  } catch {
    return []
  }
}

/** Newest first. Only destinations with a route are kept: the Pack and Import dialogs have none to replay. */
export const recentSends = shallowRef<RecentSend[]>(readRecent())
let blamed: { key: string; at: number } | null = null

function saveRecent(list: RecentSend[]): void {
  recentSends.value = list
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {
    // storage unavailable: the in-memory list still works for this session
  }
}

export function markSent(to: RecentSend['to']): void {
  blamed = { key: recentKey(to), at: Date.now() }
}

export function recordRecent(item: SendItem, source?: string): void {
  if (!item.to) return
  const to = JSON.parse(JSON.stringify(item.to)) as RecentSend['to']
  const key = recentKey(to)
  markSent(to)
  saveRecent([{ target: item.target, label: item.label, source: source || undefined, to, at: Date.now() }, ...recentSends.value.filter((r) => recentKey(r.to) !== key)].slice(0, RECENT_MAX))
}

/** Replaying a recent send from the palette moves it back to the top. */
export function replayRecent(to: RecentSend['to']): void {
  const key = recentKey(to)
  const hit = recentSends.value.find((r) => recentKey(r.to) === key)
  markSent(to)
  if (hit) saveRecent([{ ...hit, at: Date.now() }, ...recentSends.value.filter((r) => r !== hit)])
}

export function removeRecent(to: RecentSend['to']): void {
  const key = recentKey(to)
  if (recentSends.value.some((r) => recentKey(r.to) === key)) saveRecent(recentSends.value.filter((r) => recentKey(r.to) !== key))
}

/** Core/IPC errors for a stale or garbage blob hash are English; a link can outlive the file, so show one VN line. */
export function sentFileError(e: unknown): string {
  if (blamed && Date.now() - blamed.at < BLAME_MS) {
    const key = blamed.key
    blamed = null
    saveRecent(recentSends.value.filter((r) => recentKey(r.to) !== key))
  }
  return e instanceof SentFileMismatch ? e.message : 'Tệp gửi sang không còn trong kho'
}

/**
 * Reads one-shot query keys (a menu elsewhere sent us here), hands them over and strips them from the URL so Back and
 * reload do not replay them. Also fires when the view is already mounted and only the query changes.
 */
export function useQueryPrefill(keys: string[], apply: (q: Record<string, string>) => void): void {
  const route = useRoute()
  const router = useRouter()
  // A trailing `*` takes every query key with that prefix (`input.*`), since input names depend on the target.
  const matched = (): string[] => keys.flatMap((k) => (k.endsWith('*') ? Object.keys(route.query).filter((q) => q.startsWith(k.slice(0, -1))) : [k]))
  const stop = watch(
    () => matched().map((k) => route.query[k]).join('\u0000'),
    () => {
      const got: Record<string, string> = {}
      const rest = { ...route.query }
      for (const k of matched()) {
        const v = route.query[k]
        const s = Array.isArray(v) ? v[0] : v
        if (typeof s === 'string' && s) got[k] = s
        delete rest[k]
      }
      if (!Object.keys(got).length) return
      apply(got)
      void router.replace({ query: rest })
    },
    { immediate: true }
  )
  onScopeDispose(stop)
}
