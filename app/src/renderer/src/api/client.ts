import type { RestyleApplyResult, RestyleBackup, RestyleScan, RestyleUndoResult } from './restyleTypes'
import type { AuditBackup, AuditFix, AuditFixResult, AuditReport } from './auditTypes'
import type {
  ApiErrorBody,
  BatchCreateBody,
  BlobRef,
  ExportPreset,
  FitReport,
  HardwareInfo,
  GddProposal,
  ManifestFormat,
  ManifestRow,
  ManifestView,
  ProjectQaFixResult,
  ProjectQaReport,
  StyleBibleEdit,
  StyleBibleView,
  StyleDriftReport,
  StyleRestyleResult,
  DuplicatesReport,
  PackBody,
  AtlasBody,
  AtlasResult,
  PackListing,
  AiCredits,
  PackResult,
  MoreLikePlan,
  SimilarIndexStatus,
  SimilarQuery,
  SimilarResult,
  ProjectCreateBody,
  ProjectPatchBody,
  ProjectRow,
  ProjectSummary,
  ProjectWithSummary,
  ToolKey,
  ToolPaths,
  KindInfo,
  RecipeDetail,
  RecipeDoc,
  RecipeIssue,
  SavedRecipe,
  ValidateResult,
  GateResolution,
  RecipeInfo,
  ResourceHealth,
  RunDetail,
  RunRow,
  RunStatus,
  StartRunBody,
  StatsOverview,
  StatsQuery,
  StepRow,
  RegionEditBody,
  VersionRow,
  VersionStatus,
  QaRecomputeResult,
  SetupJob,
  SetupPlan,
  SetupStartBody,
  ImportToLibraryBody,
  ImportToLibraryResult
} from './types'
import type { FlowValidateResult, SavedWorkflow, WorkflowDef, WorkflowRunDetail, WorkflowRunRow } from './types'
import type { CoreDiagnostics, ShaderPresetInfo } from '../../../preload/types'
import type { AgentActivitySnapshot, GpuState } from './types'
import type { RunPreset, RunPresetBody, RunPresetPatch } from './runPresets'
import type { FlowBatchBody, FlowBatchDetail, FlowBatchSummary, NextActions, GddPlan, GddPlanBody, GddStartBody, GddStartResult } from './types'
import type { EnginePreviewBody, EnginePreviewJob, OpenInEngineResult, PreviewEngine, PreviewEngines } from './enginePreview'
import type { HitVfx, StepHits } from './hitFx'
import { devlog } from '@/composables/devlog'

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly issues: RecipeIssue[] = [],
    readonly detail: Record<string, unknown> = {}
  ) {
    super(message)
  }
}

export interface ListRunsQuery {
  limit?: number
  before?: number
  status?: RunStatus
  batch_id?: string
  batched?: boolean
  project_id?: string
  recipe_id?: string
}

export interface VersionsQuery {
  run_id?: string
  status?: VersionStatus
  project_id?: string
  limit?: number
  offset?: number
}

export interface StudioApi {
  health(): Promise<{ ok: boolean; version: string }>
  resources(): Promise<ResourceHealth[]>
  startResource(name: string): Promise<ResourceHealth>
  /** `force` stops a tool even while it is busy (core answers 409 resource_busy otherwise). */
  stopResource(name: string, force?: boolean): Promise<ResourceHealth>
  recipes(): Promise<RecipeInfo[]>
  startRun(body: StartRunBody): Promise<{ run_id: string }>
  listRuns(q?: ListRunsQuery): Promise<RunRow[]>
  getRun(id: string): Promise<RunDetail>
  cancelRun(id: string): Promise<void>
  rerunRun(id: string, seed?: 'new' | 'same'): Promise<{ run_id: string }>
  cancelScan(body: { job?: string; kind?: 'audit' | 'restyle' | 'qa' | 'audit_fix' | 'project_qa' }): Promise<unknown>
  listRunPresets(recipeId: string, projectId?: string): Promise<RunPreset[]>
  saveRunPreset(body: RunPresetBody): Promise<RunPreset>
  updateRunPreset(id: string, patch: RunPresetPatch): Promise<RunPreset>
  deleteRunPreset(id: string): Promise<void>
  /** `keep`: on a regenerate, candidate hashes the step reuses instead of redrawing (storyboard frames). */
  retryStep(stepId: string, keep?: string[]): Promise<void>
  gates(): Promise<StepRow[]>
  resolveGate(stepId: string, res: GateResolution): Promise<void>
  uploadBlob(file: File): Promise<BlobRef>
  blobInfo(hash: string): Promise<BlobRef>
  versions(q?: VersionsQuery): Promise<VersionRow[]>
  setVersionStatus(id: string, action: 'approve' | 'reject'): Promise<VersionRow>
  /** Starts the region-edit run on one image version; the finished draft version has `parent_id` = `id`. */
  regionEdit(id: string, body: RegionEditBody): Promise<{ run_id: string; parent_version: string }>
  blobUrl(hash: string): string
  thumbUrl(hash: string, size?: number): string
  recipePreviewUrl(id: string): string
  kinds(): Promise<KindInfo[]>
  getRecipe(id: string): Promise<RecipeDetail>
  validateRecipe(body: RecipeBody): Promise<ValidateResult>
  saveRecipe(id: string, body: RecipeBody): Promise<SavedRecipe>
  deleteRecipe(id: string): Promise<{ ok: boolean; restored_builtin: boolean }>
  startBatch(body: BatchCreateBody): Promise<{ batch_id: string; run_ids: string[] }>
  /** Vietnamese texts → English via Claude (others pass through), same order; cached per text in the core. */
  translate(texts: string[]): Promise<{ texts: string[] }>
  presets(): Promise<ExportPreset[]>
  savePreset(p: ExportPreset): Promise<ExportPreset>
  deletePreset(id: string): Promise<void>
  toolPaths(versions?: boolean): Promise<ToolPaths>
  saveToolPaths(paths: Partial<Record<ToolKey, string>>): Promise<ToolPaths>
  diagnostics(): Promise<CoreDiagnostics>
  agentActivity(limit?: number): Promise<AgentActivitySnapshot>
  shaderCatalog(): Promise<ShaderPresetInfo[]>
  /** Copies existing absolute-path files into the Library as versions of a project (approved by default). */
  importToLibrary(body: ImportToLibraryBody): Promise<ImportToLibraryResult>
  projects(q?: { archived?: boolean }): Promise<ProjectWithSummary[]>
  getProject(id: string): Promise<ProjectRow>
  createProject(body: ProjectCreateBody): Promise<ProjectRow>
  /** `style` replaces the whole style object. */
  patchProject(id: string, body: ProjectPatchBody): Promise<ProjectRow>
  archiveProject(id: string): Promise<ProjectRow>
  projectSummary(id: string): Promise<ProjectSummary>
  getManifest(projectId: string): Promise<ManifestView>
  putManifest(projectId: string, rows: ManifestRow[]): Promise<ManifestView>
  /** Claude reads the GDD and proposes rows (≤ 30); nothing is saved. */
  manifestFromGdd(projectId: string, text: string, limit?: number): Promise<GddProposal>
  /** row_ids omitted = every row not run yet or failed; one batch, each row with its own recipe. */
  runManifest(projectId: string, rowIds?: string[]): Promise<ManifestView>
  exportManifest(projectId: string, format: ManifestFormat): Promise<string>
  importManifest(projectId: string, format: ManifestFormat, text: string, append: boolean): Promise<ManifestView>
  /** Last saved project consistency report (empty `assets` when never run). */
  getProjectQa(projectId: string): Promise<ProjectQaReport>
  runProjectQa(projectId: string, body?: { only_approved?: boolean; vision?: boolean; model?: string }): Promise<ProjectQaReport>
  /** Starts the fix recipe (Klein edit) on one asset; instructions default to the report's suggestion. */
  fixProjectQa(projectId: string, versionId: string, instructions?: string): Promise<ProjectQaFixResult>
  getStyleBible(projectId: string): Promise<StyleBibleView>
  /** Measures the approved assets; vision (default true) lets Claude write the prompt suffix/negative. */
  buildStyleBible(projectId: string, body?: { vision?: boolean; model?: string }): Promise<StyleBibleView>
  editStyleBible(projectId: string, body: StyleBibleEdit): Promise<StyleBibleView>
  /** Locks the project style to a finished style-lock run (its anchors become the style refs). */
  lockStyleFromRun(projectId: string, runId: string): Promise<StyleBibleView>
  /** Recent assets scored against the locked style, worst first; 409 until a style is locked. */
  getStyleDrift(projectId: string, limit?: number): Promise<StyleDriftReport>
  /** Starts the runs behind these assets/runs again so the project's current style applies. */
  restyleProjectAssets(projectId: string, body: { version_ids?: string[]; run_ids?: string[] }): Promise<StyleRestyleResult>
  /** Cost/time per recipe + per-day totals + most expensive step kinds for one period. */
  statsOverview(q?: StatsQuery): Promise<StatsOverview>
  /** Scores Library versions that have no QA yet (or all of them with `missing_only: false`). */
  recomputeQa(body?: { run_id?: string; project_id?: string; missing_only?: boolean; limit?: number }): Promise<QaRecomputeResult>
  recomputeVersionQa(id: string): Promise<VersionRow>
  /** What one-click setup would install; dirs default to the core's suggestion. */
  setupPlan(dirs?: { tools_dir?: string; models_dir?: string }): Promise<{ plan: SetupPlan; job: SetupJob | null }>
  setupJob(): Promise<SetupJob | null>
  startSetup(body: SetupStartBody): Promise<SetupJob>
  cancelSetup(): Promise<SetupJob | null>
  claudeLogin(): Promise<void>
  /** Attack tracks of a sprite sheet with detected impact frame/point, for binding a hit VFX. */
  stepHits(stepId: string): Promise<StepHits>
  /** Finished VFX flipbooks in the library, newest first. */
  hitVfxLibrary(): Promise<{ vfx: HitVfx[] }>
  enginePreviewEngines(): Promise<PreviewEngines>
  /** Exports the step for the engine, then opens it in Godot/Unity in the background; poll enginePreviewJob. */
  startEnginePreview(stepId: string, body: EnginePreviewBody): Promise<EnginePreviewJob>
  enginePreviewJob(jobId: string): Promise<EnginePreviewJob>
  cancelEnginePreview(jobId: string): Promise<EnginePreviewJob>
  /** Playable scene: export it and open the engine's editor on it (Godot project / staged Unity project). */
  openInEngine(stepId: string, engine: PreviewEngine): Promise<OpenInEngineResult>
  /** Library assets most like a blob or version (the query itself is left out). */
  similarAssets(target: { blob?: string; version_id?: string }, q?: SimilarQuery): Promise<SimilarResult>
  /** Same search from an image file or a text description (text needs the CLIP model). */
  similarSearch(query: { file?: File; text?: string }, q?: SimilarQuery): Promise<SimilarResult>
  moreLike(target: { blob?: string; version_id?: string }): Promise<MoreLikePlan>
  projectDuplicates(projectId: string, q?: { threshold?: number; only_approved?: boolean }): Promise<DuplicatesReport>
  /** Packs built so far, the next auto version and the approved assets a pack would include. */
  projectPacks(projectId: string): Promise<PackListing>
  /** AI usage disclosure (markdown) and model license warnings of the project's approved assets. */
  projectAiCredits(projectId: string): Promise<AiCredits>
  /** Writes the Unity package / Godot addon + zip to local disk only. */
  buildPack(projectId: string, body: PackBody): Promise<PackResult>
  /** Trimmed texture atlas of the given steps' sprites, written under the app's export folder. */
  buildAtlas(body: AtlasBody): Promise<AtlasResult>
  /** Read-only scan of a game project folder for the restyle-folder recipe (kinds, edit units, time estimate). */
  restyleScan(body: { folder: string; include?: string; exclude?: string }): Promise<RestyleScan>
  /** Overwrites the folder's PNGs with an approved restyle run (zip backup first; .meta/.import untouched). */
  restyleApply(runId: string): Promise<RestyleApplyResult>
  restyleUndo(backupId: string, force?: boolean): Promise<RestyleUndoResult>
  restyleBackups(runId?: string): Promise<{ backups: RestyleBackup[] }>
  /** Read-only audit of a Unity / Godot / Flutter project folder (texture budget, duplicates, unreferenced, meshes, audio, pubspec assets). */
  audit(body: { path: string; engine?: 'auto' | 'unity' | 'godot' | 'flutter'; tri_budget?: number; duplicates?: boolean }): Promise<AuditReport>
  /** Importer-only fixes from the last audit (dry_run plans them; zip backup + undo). */
  auditFix(body: { path: string; actions: AuditFix[]; dry_run: boolean; plan_id?: string }): Promise<AuditFixResult>
  auditUndo(backupId: string, force?: boolean): Promise<{ backup_id: string; restored: string[]; conflicts: { rel: string; why: string }[] }>
  auditBackups(path?: string): Promise<{ backups: AuditBackup[] }>
  similarStatus(): Promise<SimilarIndexStatus>
  reindexSimilar(body?: { project_id?: string; force?: boolean }): Promise<SimilarIndexStatus>
  flows(): Promise<WorkflowDef[]>
  getFlow(id: string): Promise<WorkflowDef>
  /** 409 when a user workflow with this id exists; 400 `invalid` carries `detail.issues`. */
  createFlow(def: WorkflowDef): Promise<SavedWorkflow>
  saveFlow(def: WorkflowDef): Promise<SavedWorkflow>
  deleteFlow(id: string): Promise<{ ok: boolean; restored_builtin: boolean }>
  /** Checks the unsaved definition when given, else the stored one. */
  validateFlow(id: string, def?: WorkflowDef): Promise<FlowValidateResult>
  startFlowRun(id: string, body: { inputs: Record<string, unknown>; project_id?: string; title?: string }): Promise<WorkflowRunRow>
  flowRuns(q?: { workflow_id?: string; project_id?: string; limit?: number }): Promise<WorkflowRunRow[]>
  flowRun(id: string): Promise<WorkflowRunDetail>
  retryFlowNode(runId: string, nodeId: string): Promise<WorkflowRunRow>
  cancelFlowRun(runId: string): Promise<WorkflowRunRow>
  /** One workflow run per item (max 200); `shared_params` are inputs every item gets unless it sets its own. */
  startFlowBatch(body: FlowBatchBody): Promise<FlowBatchDetail>
  flowBatches(limit?: number): Promise<FlowBatchSummary[]>
  nextActions(): Promise<NextActions>
  flowBatch(id: string): Promise<FlowBatchDetail>
  cancelFlowBatch(id: string): Promise<FlowBatchDetail>
  retryFailedFlowBatch(id: string): Promise<FlowBatchDetail>
  /** GDD text → Claude → asset plan (workflow or recipe per item); nothing runs until gddStart. */
  gddPlan(body: GddPlanBody): Promise<GddPlan>
  gddStart(planId: string, body: GddStartBody): Promise<GddStartResult>
  gpu(): Promise<GpuState>
  hardware(): Promise<HardwareInfo>
  /** Per recipe/workflow verdict (green/yellow/red) for this machine, plus packs worth installing. */
  fit(): Promise<FitReport>
  /** New GPU steps wait, running ones finish, then ComfyUI unloads its models; ends on its own after `minutes`. */
  yieldGpu(minutes: number): Promise<GpuState>
  resumeGpu(): Promise<GpuState>
  /** `position: 0` moves the run to the front of the GPU queue; 404 when it is not waiting. */
  prioritizeGpu(runId: string, body: { delta: number } | { position: number }): Promise<GpuState>
}

export type RecipeBody = { yaml: string } | { doc: RecipeDoc }

function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v))
  const s = q.toString()
  return s ? `?${s}` : ''
}

const TIMEOUT_MS = 20_000
// Uploads, Claude translation and batch fan-out legitimately take longer than a plain read.
const SLOW_TIMEOUT_MS = 180_000
// The core gives Claude 240 s for a GDD.
const GDD_TIMEOUT_MS = 260_000

export function createHttpApi(baseUrl: string, token: string): StudioApi {
  const auth = { Authorization: `Bearer ${token}` }

  async function call<T>(method: string, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<T> {
    let res: Response
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: body instanceof FormData ? auth : { ...auth, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs)
      })
    } catch (e) {
      const err = e as Error
      devlog('warn', `api ${method} ${path} → network: ${err.message}`)
      if (err.name === 'TimeoutError') throw new ApiError('timeout', 'Core phản hồi quá lâu, thử lại sau', 0)
      throw new ApiError('network', 'Không kết nối được tới core', 0)
    }
    if (!res.ok) {
      let code = `http_${res.status}`
      let message = res.statusText || 'Lỗi không rõ'
      let issues: RecipeIssue[] = []
      let detail: Record<string, unknown> = {}
      try {
        const err = (await res.json()) as ApiErrorBody
        code = err.error?.code ?? code
        message = err.error?.message ?? message
        issues = err.error?.issues ?? []
        detail = err.error?.detail ?? {}
      } catch {
        /* non-JSON error body */
      }
      devlog('warn', `api ${method} ${path} → ${res.status} ${code}: ${message}`)
      throw new ApiError(code, message, res.status, issues, detail)
    }
    if (res.status === 204) return undefined as T
    try {
      return (await res.json()) as T
    } catch (e) {
      // The abort signal also covers the body stream, so a slow body surfaces here, not in fetch().
      if ((e as Error).name === 'TimeoutError') throw new ApiError('timeout', 'Core phản hồi quá lâu, thử lại sau', 0)
      throw new ApiError('bad_response', 'Core trả về dữ liệu không đọc được', res.status)
    }
  }

  const enc = encodeURIComponent
  return {
    health: () => call('GET', '/api/health'),
    resources: () => call('GET', '/api/resources'),
    startResource: (name) => call('POST', `/api/resources/${enc(name)}/start`, undefined, SLOW_TIMEOUT_MS),
    stopResource: (name, force) => call('POST', `/api/resources/${enc(name)}/stop${force ? '?force=true' : ''}`, undefined, SLOW_TIMEOUT_MS),
    recipes: () => call('GET', '/api/recipes'),
    startRun: (body) => call('POST', '/api/runs', body, SLOW_TIMEOUT_MS),
    listRuns: (q = {}) =>
      call(
        'GET',
        `/api/runs${query({ limit: q.limit, before: q.before, status: q.status, batch_id: q.batch_id, batched: q.batched ? 'true' : undefined, project_id: q.project_id, recipe_id: q.recipe_id })}`,
        undefined,
        q.batched || (q.limit ?? 0) > 500 ? SLOW_TIMEOUT_MS : TIMEOUT_MS
      ),
    getRun: (id) => call('GET', `/api/runs/${enc(id)}`),
    cancelRun: (id) => call('POST', `/api/runs/${enc(id)}/cancel`),
    cancelScan: (body) => call('POST', '/api/scans/cancel', body),
    rerunRun: (id, seed = 'new') => call('POST', `/api/runs/${enc(id)}/rerun`, { seed }, SLOW_TIMEOUT_MS),
    listRunPresets: (recipeId, projectId) =>
      call('GET', `/api/presets/runs${query({ recipe_id: recipeId, project_id: projectId })}`),
    saveRunPreset: (body) => call('POST', '/api/presets/runs', body),
    updateRunPreset: (id, patch) => call('PATCH', `/api/presets/runs/${enc(id)}`, patch),
    deleteRunPreset: async (id) => void (await call('DELETE', `/api/presets/runs/${enc(id)}`)),
    retryStep: (id, keep) => call('POST', `/api/steps/${enc(id)}/retry`, keep?.length ? { keep } : undefined),
    gates: () => call('GET', '/api/gates'),
    resolveGate: (id, res) => call('POST', `/api/gates/${enc(id)}`, res),
    uploadBlob(file) {
      const fd = new FormData()
      fd.append('file', file, file.name)
      return call('POST', '/api/blobs', fd, SLOW_TIMEOUT_MS)
    },
    blobInfo: (hash) => call('GET', `/api/blobs/${enc(hash)}/info`),
    versions: (q = {}) => call('GET', `/api/versions${query({ run_id: q.run_id, status: q.status, project_id: q.project_id, limit: q.limit, offset: q.offset })}`),
    setVersionStatus: (id, action) => call('POST', `/api/versions/${enc(id)}/${action}`),
    regionEdit: (id, body) => call('POST', `/api/versions/${enc(id)}/region-edit`, body),
    blobUrl: (hash) => `${baseUrl}/api/blobs/${enc(hash)}?t=${enc(token)}`,
    recipePreviewUrl: (id) => `${baseUrl}/api/recipes/${enc(id)}/preview?t=${enc(token)}`,
    thumbUrl: (hash, size = 256) => `${baseUrl}/api/blobs/${enc(hash)}/thumb?size=${size}&t=${enc(token)}`,
    kinds: () => call('GET', '/api/kinds'),
    getRecipe: (id) => call('GET', `/api/recipes/${enc(id)}`),
    validateRecipe: (body) => call('POST', '/api/recipes/validate', body),
    saveRecipe: (id, body) => call('PUT', `/api/recipes/${enc(id)}`, body),
    deleteRecipe: (id) => call('DELETE', `/api/recipes/${enc(id)}`),
    startBatch: (body) => call('POST', '/api/batches', body, SLOW_TIMEOUT_MS),
    translate: (texts) => call('POST', '/api/translate', { texts }, SLOW_TIMEOUT_MS),
    presets: () => call('GET', '/api/presets'),
    savePreset: (p) => call('PUT', `/api/presets/${enc(p.id)}`, p),
    deletePreset: (id) => call('DELETE', `/api/presets/${enc(id)}`),
    toolPaths: (versions = true) => call('GET', `/api/settings/tools${query({ versions: versions ? undefined : 'false' })}`, undefined, SLOW_TIMEOUT_MS),
    saveToolPaths: (paths) => call('PUT', '/api/settings/tools', { paths }),
    diagnostics: () => call('GET', '/api/diagnostics', undefined, SLOW_TIMEOUT_MS),
    agentActivity: (limit) => call('GET', `/api/agent/activity${query({ limit })}`),
    shaderCatalog: () => call('GET', '/api/shaders'),
    importToLibrary: (body) => call('POST', '/api/library/import', body, SLOW_TIMEOUT_MS),
    setupPlan: (dirs = {}) => call('GET', `/api/setup${query(dirs)}`, undefined, SLOW_TIMEOUT_MS),
    setupJob: () => call('GET', '/api/setup/job'),
    startSetup: (body) => call('POST', '/api/setup/start', body),
    cancelSetup: () => call('POST', '/api/setup/cancel'),
    claudeLogin: async () => {
      await call('POST', '/api/setup/claude-login')
    },
    projects: (q = {}) => call('GET', `/api/projects${query({ archived: q.archived ? 'true' : 'false', summary: 'true' })}`),
    getProject: (id) => call('GET', `/api/projects/${enc(id)}`),
    createProject: (body) => call('POST', '/api/projects', body),
    patchProject: (id, body) => call('PATCH', `/api/projects/${enc(id)}`, body),
    archiveProject: (id) => call('DELETE', `/api/projects/${enc(id)}`),
    projectSummary: (id) => call('GET', `/api/projects/${enc(id)}/summary`),
    getManifest: (id) => call('GET', `/api/projects/${enc(id)}/manifest`),
    putManifest: (id, rows) => call('PUT', `/api/projects/${enc(id)}/manifest`, { rows }),
    manifestFromGdd: (id, text, limit) => call('POST', `/api/projects/${enc(id)}/manifest/from-gdd`, { text, limit }, GDD_TIMEOUT_MS),
    runManifest: (id, rowIds) => call('POST', `/api/projects/${enc(id)}/manifest/run`, rowIds ? { row_ids: rowIds } : {}, SLOW_TIMEOUT_MS),
    async exportManifest(id, format) {
      const res = await fetch(`${baseUrl}/api/projects/${enc(id)}/manifest/export?format=${format}`, { headers: auth, signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!res.ok) throw new ApiError(`http_${res.status}`, res.statusText || 'Không xuất được danh sách', res.status)
      return res.text()
    },
    importManifest: (id, format, text, append) => call('POST', `/api/projects/${enc(id)}/manifest/import`, { format, text, append }),
    getProjectQa: (id) => call('GET', `/api/projects/${enc(id)}/qa`),
    runProjectQa: (id, body = {}) => call('POST', `/api/projects/${enc(id)}/qa`, body, GDD_TIMEOUT_MS),
    fixProjectQa: (id, versionId, instructions) => call('POST', `/api/projects/${enc(id)}/qa/fix`, { version_id: versionId, instructions }),
    getStyleBible: (id) => call('GET', `/api/projects/${enc(id)}/style`),
    buildStyleBible: (id, body = {}) => call('POST', `/api/projects/${enc(id)}/style/build`, body, GDD_TIMEOUT_MS),
    editStyleBible: (id, body) => call('POST', `/api/projects/${enc(id)}/style`, body),
    lockStyleFromRun: (id, runId) => call('POST', `/api/projects/${enc(id)}/style/from-run`, { run_id: runId }),
    getStyleDrift: (id, limit) => call('GET', `/api/projects/${enc(id)}/style/drift${query({ limit })}`, undefined, GDD_TIMEOUT_MS),
    restyleProjectAssets: (id, body) => call('POST', `/api/projects/${enc(id)}/style/restyle`, body),
    statsOverview: (q = {}) =>
      call('GET', `/api/stats/overview${query({ since: q.since, until: q.until, project_id: q.project_id, days: q.days, tz_offset_s: q.tz_offset_s })}`),
    recomputeQa: (body = {}) => call('POST', '/api/qa/recompute', body, SLOW_TIMEOUT_MS),
    recomputeVersionQa: (id) => call('POST', `/api/qa/versions/${enc(id)}`, undefined, SLOW_TIMEOUT_MS),
    stepHits: (stepId) => call('GET', `/api/steps/${enc(stepId)}/hits`),
    hitVfxLibrary: () => call('GET', '/api/hitfx/vfx'),
    enginePreviewEngines: () => call('GET', '/api/engine-preview'),
    startEnginePreview: (stepId, body) => call('POST', `/api/steps/${enc(stepId)}/engine-preview`, body, SLOW_TIMEOUT_MS),
    enginePreviewJob: (jobId) => call('GET', `/api/engine-preview/jobs/${enc(jobId)}`),
    cancelEnginePreview: (jobId) => call('POST', `/api/engine-preview/jobs/${enc(jobId)}/cancel`),
    openInEngine: (stepId, engine) => call('POST', `/api/steps/${enc(stepId)}/open-in-engine`, { engine }, SLOW_TIMEOUT_MS),
    similarAssets: (target, q = {}) =>
      call(
        'GET',
        `/api/search/similar${query({ ...target, k: q.k, project_id: q.project_id, only_approved: q.only_approved ? 'true' : undefined })}`,
        undefined,
        SLOW_TIMEOUT_MS
      ),
    similarSearch(search, q = {}) {
      const fd = new FormData()
      if (search.file) fd.append('file', search.file, search.file.name)
      if (search.text) fd.append('text', search.text)
      if (q.k) fd.append('k', String(q.k))
      if (q.project_id) fd.append('project_id', q.project_id)
      if (q.only_approved) fd.append('only_approved', 'true')
      return call('POST', '/api/search/similar', fd, SLOW_TIMEOUT_MS)
    },
    moreLike: (target) => call('GET', `/api/search/more-like${query(target)}`),
    projectDuplicates: (id, q = {}) =>
      call('GET', `/api/projects/${enc(id)}/duplicates${query({ threshold: q.threshold, only_approved: q.only_approved ? 'true' : undefined })}`, undefined, SLOW_TIMEOUT_MS),
    projectPacks: (id) => call('GET', `/api/projects/${enc(id)}/packs`),
    projectAiCredits: (id) => call('GET', `/api/projects/${enc(id)}/ai-credits`),
    buildPack: (id, body) => call('POST', `/api/projects/${enc(id)}/pack`, body, SLOW_TIMEOUT_MS),
    buildAtlas: (body) => call('POST', '/api/atlas', body, SLOW_TIMEOUT_MS),
    restyleScan: (body) => call('POST', '/api/restyle/scan', body, SLOW_TIMEOUT_MS),
    restyleApply: (runId) => call('POST', '/api/restyle/apply', { run_id: runId }, SLOW_TIMEOUT_MS),
    restyleUndo: (backupId, force = false) => call('POST', '/api/restyle/undo', { backup_id: backupId, force }, SLOW_TIMEOUT_MS),
    restyleBackups: (runId) => call('GET', `/api/restyle/backups${query({ run_id: runId })}`),
    audit: (body) => call('POST', '/api/audit', body, SLOW_TIMEOUT_MS),
    auditFix: (body) => call('POST', '/api/audit/fix', body, SLOW_TIMEOUT_MS),
    auditUndo: (backupId, force = false) => call('POST', '/api/audit/undo', { backup_id: backupId, force }, SLOW_TIMEOUT_MS),
    auditBackups: (path) => call('GET', `/api/audit/backups${query({ path })}`),
    similarStatus: () => call('GET', '/api/search/status'),
    reindexSimilar: (body = {}) => call('POST', '/api/search/reindex', body),
    flows: () => call('GET', '/api/flows'),
    getFlow: (id) => call('GET', `/api/flows/${enc(id)}`),
    createFlow: (def) => call('POST', '/api/flows', def),
    saveFlow: (def) => call('PUT', `/api/flows/${enc(def.id)}`, def),
    deleteFlow: (id) => call('DELETE', `/api/flows/${enc(id)}`),
    validateFlow: (id, def) => call('POST', `/api/flows/${enc(id)}/validate`, def),
    startFlowRun: (id, body) => call('POST', `/api/flows/${enc(id)}/runs`, body, SLOW_TIMEOUT_MS),
    flowRuns: (q = {}) => call('GET', `/api/flow-runs${query({ workflow_id: q.workflow_id, project_id: q.project_id, limit: q.limit })}`),
    flowRun: (id) => call('GET', `/api/flow-runs/${enc(id)}`),
    retryFlowNode: (runId, nodeId) => call('POST', `/api/flow-runs/${enc(runId)}/nodes/${enc(nodeId)}/retry`),
    cancelFlowRun: (runId) => call('POST', `/api/flow-runs/${enc(runId)}/cancel`),
    startFlowBatch: (body) => call('POST', '/api/flow-batches', body, SLOW_TIMEOUT_MS),
    flowBatches: (limit) => call('GET', `/api/flow-batches${query({ limit })}`),
    nextActions: () => call('GET', '/api/next-actions'),
    flowBatch: (id) => call('GET', `/api/flow-batches/${enc(id)}`),
    cancelFlowBatch: (id) => call('POST', `/api/flow-batches/${enc(id)}/cancel`, undefined, SLOW_TIMEOUT_MS),
    retryFailedFlowBatch: (id) => call('POST', `/api/flow-batches/${enc(id)}/retry-failed`, undefined, SLOW_TIMEOUT_MS),
    gddPlan: (body) => call('POST', '/api/gdd/plan', body, GDD_TIMEOUT_MS),
    gddStart: (planId, body) => call('POST', `/api/gdd/plan/${enc(planId)}/start`, body, SLOW_TIMEOUT_MS),
    gpu: () => call('GET', '/api/gpu'),
    hardware: () => call('GET', '/api/hardware'),
    fit: () => call('GET', '/api/fit', undefined, SLOW_TIMEOUT_MS),
    yieldGpu: (minutes) => call('POST', '/api/gpu/yield', { minutes }),
    resumeGpu: () => call('POST', '/api/gpu/resume'),
    prioritizeGpu: (runId, body) => call('POST', `/api/gpu/queue/${enc(runId)}/priority`, body)
  }
}
