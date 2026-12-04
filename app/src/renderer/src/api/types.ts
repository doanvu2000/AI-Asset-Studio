export type Lane = 'gpu' | 'blender' | 'cloud' | 'cpu' | 'none'

export type StepStatus =
  | 'pending'
  | 'ready'
  | 'waiting_resource'
  | 'running'
  | 'awaiting_human'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'cached'
  | 'skipped'

export const STEP_TERMINAL: ReadonlySet<StepStatus> = new Set(['succeeded', 'failed', 'cancelled', 'cached', 'skipped'])
export const STEP_DONE_OK: ReadonlySet<StepStatus> = new Set(['succeeded', 'cached', 'skipped'])

export type RunStatus = 'running' | 'awaiting_human' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted'
export const RUN_ACTIVE: ReadonlySet<RunStatus> = new Set(['running', 'awaiting_human'])

export type VersionStatus = 'draft' | 'approved' | 'rejected'

export interface BlobRef {
  hash: string
  mime: string
  size: number
  width?: number | null
  height?: number | null
  name?: string | null
}

export type Outputs = Record<string, BlobRef[]>

export interface StepErrorInfo {
  code: string
  message: string
  detail?: unknown
  retryable?: boolean
}

export interface RunRow {
  id: string
  project_id: string
  recipe_id: string
  recipe_hash: string
  title: string
  inputs: Record<string, unknown>
  params: Record<string, unknown>
  status: RunStatus
  error: string | null
  created_at: number
  ended_at: number | null
  // Only on GET /runs: latest image output, for list thumbnails.
  preview_hash?: string | null
}

export interface StepMeta {
  /** Seed the step actually ran with (a -1 seed resolved to the drawn number). */
  seed_used?: number
  waiting_for?: Lane | string
  /** `allow_fail` step that failed on purpose: status is skipped, `warning` says why. */
  allowed_failure?: boolean
  warning?: string
  [k: string]: unknown
}

export interface StepRow {
  id: string
  run_id: string
  key: string
  kind: string
  lane: Lane
  status: StepStatus
  attempt: number
  deps: string[]
  params: Record<string, unknown>
  inputs: Outputs
  outputs: Outputs
  cache_key: string | null
  error: StepErrorInfo | null
  progress: number | null
  meta: StepMeta
  order: number
  started_at: number | null
  ended_at: number | null
}

export interface VersionRow {
  id: string
  project_id: string
  asset_name: string
  run_id: string
  step_id: string
  blob: BlobRef
  status: VersionStatus
  created_at: number
  /** Heuristic quality score computed by core when the version is recorded; null for non-images / not scored. */
  qa?: QaResult | null
  /** Version this one was edited from (region edit); absent on versions made straight from a recipe. */
  parent_id?: string | null
}

export interface RegionEditBody {
  /** base64 PNG, white = area to edit */
  mask: string
  prompt: string
  feather?: number
}

export type QaPartKey = 'alpha' | 'framing' | 'empty' | 'consistency' | 'palette'

export interface QaPart {
  key: QaPartKey
  label: string
  score: number
  weight: number
  detail: string
  [extra: string]: unknown
}

export interface QaResult {
  version: number
  /** 0–100; null when the image is opaque (nothing to judge). */
  score: number | null
  parts?: QaPart[]
  issues?: string[]
  cells?: number
  normal?: boolean | null
  pixel?: boolean | null
  skipped?: string
  note?: string
}

export interface QaRecomputeResult {
  updated: number
  skipped: number
  total: number
  cancelled?: boolean
}

export type EventType =
  | 'scan.progress'
  | 'project.auto_export'
  | 'run.created'
  | 'run.updated'
  | 'step.updated'
  | 'step.progress'
  | 'step.log'
  | 'step.preview'
  | 'gate.awaiting'
  | 'version.updated'
  | 'resource.updated'
  | 'project.updated'
  | 'agent.activity'
  | 'workflow.updated'
  | 'gpu.updated'

/** A step holding or waiting for the GPU lane; core/studio_core/engine/gpu.py. */
export interface GpuSlot {
  run_id: string
  step_id: string
  step_key: string
  /** gpu, or another lane a yield pauses (blender renders on the same card). */
  lane: Lane
  kind: string
  title: string
  recipe_id: string
  priority: number
  waiting_s: number | null
}

export interface GpuState {
  yielding: boolean
  /** Epoch seconds the yield ends on its own. */
  until: number | null
  /** ComfyUI was asked to unload its models during this yield. */
  freed: boolean
  running: GpuSlot[]
  /** In grant order. */
  queued: GpuSlot[]
  comfy_status: string | null
  comfy_loaded: boolean | null
}

/** An MCP client (Claude Code, Codex…) driving the studio; core/studio_core/api/agent.py. */
export type AgentPhase = 'connect' | 'disconnect' | 'start' | 'end' | 'error' | 'wait'

export interface AgentActivity {
  session: string
  client: string
  client_version: string
  phase: AgentPhase
  tool: string | null
  summary: string
  detail: string
  run_id: string | null
  step_id: string | null
  seconds: number | null
  ts: number
}

export interface AgentSession {
  session: string
  client: string
  client_version: string
  connected_at: number
  last_seen: number
  connected: boolean
  active: boolean
  calls: number
  last_run_id?: string
  current?: { tool: string | null; summary: string; run_id: string | null; since: number; detail?: string }
}

export interface AgentActivitySnapshot {
  sessions: AgentSession[]
  events: AgentActivity[]
}

export interface StudioEvent<T = Record<string, unknown>> {
  seq: number
  ts: number
  type: EventType
  run_id: string | null
  step_id: string | null
  data: T
}

export interface RunUpdatedData {
  id?: string
  status: RunStatus
  error: string | null
  ended_at: number | null
}

export interface ProgressData {
  value: number
  max: number
  label?: string | null
  node?: string | null
}

export interface LogData {
  level: string
  msg: string
}

export interface PreviewData {
  mime: string
  b64: string
}

export interface GateAwaitingData {
  kind: 'pick' | 'approve'
  // pick: 0 means "at least one"; approve gates always send 0.
  k?: number
  candidates: BlobRef[]
}

export type ResourceState = 'down' | 'starting' | 'up' | 'busy' | 'error'

export interface ResourceHealth {
  name: string
  status: ResourceState
  detail: {
    vram_free_mb?: number
    vram_total_mb?: number
    version?: string
    pid?: number
    managed?: boolean
    message?: string
    [k: string]: unknown
  }
}

export type RecipeInputType = 'preset' | 'text' | 'int' | 'float' | 'bool' | 'image' | 'images' | 'mesh' | 'file' | 'video' | 'enum' | 'select' | string

export interface RecipeInputSpec {
  type: RecipeInputType
  default?: unknown
  label?: string
  min?: number
  max?: number
  step?: number
  options?: Array<string | number>
  help?: string
  required?: boolean
  multiline?: boolean
  /** `file` inputs: allowed extensions without the dot. */
  ext?: string[]
  /** `file` inputs: 'atlas_pages' = a Spine atlas plus the page images it names, uploaded as one list;
   *  'aseprite_sheet' = a .aseprite file, or an Aseprite JSON sheet plus the PNG it names. */
  siblings?: string
}

export interface RecipeStepInfo {
  id: string
  kind: string
  lane: Lane
  deps?: string[]
  map?: string | null
}

export interface RecipeInfo {
  id: string
  name: string
  description: string
  inputs: Record<string, RecipeInputSpec>
  steps: RecipeStepInfo[]
  hash: string
  source?: RecipeSource
  /** Engines and formats the recipe's steps can export: unity | godot | spine | glb | fbx | audio. */
  exports?: string[]
  /** A blob hash, or `file` when the core serves a shipped demo image at /recipes/{id}/preview. */
  preview?: string | null
  /** Output names of the recipe, in document order. */
  outputs?: string[]
  /** Default follow-up runs (`$meta.then` entry shape), e.g. 8-dir → Spine. */
  then?: { recipe_id: string; map?: Record<string, string>; inputs?: Record<string, unknown>; title?: string }[]
}

export interface GateResolution {
  picked?: string[] | null
  approved?: boolean | null
}

export interface RunDetail {
  run: RunRow
  steps: StepRow[]
}

export interface ApiErrorBody {
  error: { code: string; message: string; issues?: RecipeIssue[]; detail?: Record<string, unknown> }
}

export interface StartRunBody {
  recipe_id: string
  inputs: Record<string, unknown>
  params?: Record<string, Record<string, unknown>>
  title?: string
  project_id?: string
  no_cache?: boolean
}

export type RecipeSource = 'builtin' | 'user' | 'override'

// 'image[]' etc.; '*' in a port map means the step passes through whatever it receives.
export type PortType = string

export interface ParamSpec extends RecipeInputSpec {
  multiline?: boolean
  advanced?: boolean
  code?: boolean
  node?: boolean
}

export interface KindInfo {
  kind: string
  lane: Lane
  label: string
  in: Record<string, PortType> | null
  out: Record<string, PortType> | null
  params: Record<string, ParamSpec>
  free_params: boolean
}

export type Binding = string | string[]

export interface RecipeStepDoc {
  id: string
  kind: string
  in?: Record<string, Binding>
  params?: Record<string, unknown>
  map?: string | null
  map_param?: string | null
}

export interface RecipeDoc {
  id: string
  name?: string
  description?: string
  inputs?: Record<string, RecipeInputSpec>
  steps: RecipeStepDoc[]
  outputs?: Record<string, string>
  ui?: { positions?: Record<string, [number, number]> }
  [k: string]: unknown
}

export interface RecipeDetail {
  info: RecipeInfo
  source: RecipeSource
  has_builtin: boolean
  yaml: string
  doc: RecipeDoc
}

export interface RecipeIssue {
  level: 'error' | 'warning'
  step: string | null
  field: string | null
  message: string
}

export interface ValidateResult {
  ok: boolean
  issues: RecipeIssue[]
  info: RecipeInfo | null
}

export interface SavedRecipe {
  info: RecipeInfo
  source: RecipeSource
  has_builtin: boolean
  issues?: RecipeIssue[]
}

export type Compass = 'S' | 'SW' | 'W' | 'NW' | 'N' | 'NE' | 'E' | 'SE'

export interface ExportPreset {
  id: string
  name: string
  description: string
  dir_order: Compass[]
  dir_labels: Partial<Record<Compass, string>>
  file_pattern: string
  layout: 'row' | 'column' | 'grid'
  cols: number
  padding: number
  pivot_origin: 'top_left' | 'bottom_left'
  builtin: boolean
}

export interface BatchItem {
  inputs: Record<string, unknown>
  title?: string
  /** Overrides the batch's recipe_id for this item. */
  recipe_id?: string
  meta?: Record<string, unknown>
}

export interface BatchCreateBody {
  recipe_id: string
  items: BatchItem[]
  inputs?: Record<string, unknown>
  title?: string
  project_id?: string
  params?: Record<string, Record<string, unknown>>
}

export interface RunMeta {
  source?: string
  batch_id?: string
  batch_index?: number
  batch_total?: number
  batch_title?: string
  [k: string]: unknown
}

export const NO_PROJECT = 'default'

export interface PixelStyle {
  size?: number | null
  palette?: string | null
  colors?: number | null
  outline?: string | null
  dither?: string | null
}

/** Locked look of a project, English text; the core fills it into recipe inputs the user left empty. */
export interface ProjectStyle {
  prompt_prefix: string
  prompt_suffix: string
  negative: string
  preset: string | null
  pixel: PixelStyle | null
  palette_image: string | null
  reference_image: string | null
  inputs: Record<string, unknown>
  notes: string
}

export type EngineTarget = 'flutter' | 'android' | 'ios' | 'unity' | 'godot' | 'none'

export interface ProjectRow {
  id: string
  name: string
  description: string
  /** Approved versions are exported to auto_export_dir for engine_target. */
  auto_export: boolean
  auto_export_dir: string
  style: ProjectStyle
  created_at: number
  updated_at: number
  archived: boolean
  engine_target: EngineTarget
}

export interface ProjectSummary {
  project_id: string
  runs: Partial<Record<RunStatus, number>>
  runs_total: number
  versions: Partial<Record<VersionStatus, number>>
  approved_versions: number
  last_activity: number | null
  cover_hash: string | null
}

export interface ProjectWithSummary extends ProjectRow {
  summary?: ProjectSummary
}

export interface ProjectCreateBody {
  name: string
  description?: string
  style?: Partial<ProjectStyle>
  engine_target?: EngineTarget
}

export interface ProjectPatchBody {
  name?: string
  description?: string
  auto_export?: boolean
  auto_export_dir?: string
  style?: ProjectStyle
  archived?: boolean
  engine_target?: EngineTarget
}

/** Status of an asset-list row, from its last run (core engine/manifest.row_status). */
export type ManifestStatus = 'todo' | 'running' | 'review' | 'approved' | 'failed'

export interface ManifestRow {
  id: string
  name: string
  recipe_id: string
  inputs: Record<string, unknown>
  notes: string
  run_id: string | null
}

export interface ManifestRowView extends ManifestRow {
  status: ManifestStatus
  run_status: RunStatus | null
}

export interface ManifestView {
  project_id: string
  rows: ManifestRowView[]
  counts: Partial<Record<ManifestStatus, number>>
  updated_at: number | null
  added?: string[]
  batch_id?: string
  run_ids?: string[]
  dropped?: string[]
}

export interface GddProposal {
  rows: ManifestRow[]
  dropped: string[]
  cost_usd?: number | null
}

export type ManifestFormat = 'csv' | 'yaml'

export interface GddPlanItem {
  id: string
  name: string
  kind: 'flow' | 'recipe'
  target_id: string
  inputs: Record<string, unknown>
  notes: string
  /** Required inputs still empty (usually files the owner has to attach); such an item cannot start. */
  missing: string[]
}

export interface GddPlan {
  id: string
  project_id: string
  items: GddPlanItem[]
  dropped: string[]
  cost_usd?: number | null
  model?: string | null
}

export interface GddPlanBody {
  text?: string
  blob_id?: string
  project_id?: string
  limit?: number
}

export interface GddStartBody {
  items?: GddPlanItem[]
  project_id?: string
  title?: string
}

export interface GddStartResult {
  plan_id: string
  project_id: string
  flow_batch_ids: string[]
  recipe_batch_id: string | null
  run_ids: string[]
}

export type ToolKey = 'comfy_dir' | 'comfy_python' | 'comfy_models_dir' | 'comfy_workflows_dir' | 'blender_exe' | 'codex_exe' | 'claude_exe' | 'ffmpeg_exe' | 'godot_exe' | 'unity_exe' | 'unity_project'

export interface ToolPath {
  key: ToolKey
  label: string
  kind: 'dir' | 'file'
  path: string
  exists: boolean
  ok: boolean
  version: string | null
  detail: string | null
}

export interface ToolPaths {
  tools: ToolPath[]
  settings_file: string
}

export interface DurationStats {
  avg: number | null
  p50: number | null
  p90: number | null
}

export interface RunStatsCore {
  runs: number
  succeeded: number
  failed: number
  cancelled: number
  interrupted: number
  active: number
  /** (failed + interrupted) / (succeeded + failed + interrupted); cancelled runs are excluded. */
  failure_rate: number | null
  cost_usd: number
  avg_cost_usd: number
  runs_with_cost: number
  /** Succeeded runs only, wall time minus time waiting at human gates. */
  duration_s: DurationStats
  wall_avg_s: number | null
  work_s: number
  gpu_s: number
  cache_hit_ratio: number | null
  last_run_at: number | null
}

export interface RecipeStats extends RunStatsCore {
  recipe_id: string
}

export interface StepKindStats {
  kind: string
  steps: number
  failed: number
  cached: number
  cost_usd: number
  total_s: number
  avg_s: number | null
}

export interface DailyStats {
  day: string
  runs: number
  succeeded: number
  failed: number
  cost_usd: number
  work_s: number
  duration_avg_s: number | null
}

export interface StatsQuery {
  since?: number
  until?: number
  project_id?: string
  days?: number
  tz_offset_s?: number
}

export interface StatsOverview {
  since: number | null
  until: number | null
  project_id: string | null
  totals: RunStatsCore
  recipes: RecipeStats[]
  steps: StepKindStats[]
  /** `since`/`until`: local-midnight bounds of the bars; the totals cover the same span when a period is set. */
  daily: { days: DailyStats[]; tz_offset_s: number; since: number; until: number }
}

export interface SetupPack {
  id: string
  label: string
  detail: string
  required: boolean
  files: number
  size: number
  missing_size: number
  installed: boolean
}

export type FitLevel = 'green' | 'yellow' | 'red'

export interface HardwareInfo {
  gpu: { name: string; vram_total_mb: number; vram_free_mb: number | null; driver: string | null; ok: boolean } | null
  ram_total_mb: number
  ram_free_mb: number | null
  cpu_threads: number
  disk_free_mb: number | null
  tier: 'low' | 'mid' | 'high'
}

export interface FitEntry {
  level: FitLevel
  reasons: string[]
  needs?: { vram_gb?: number; ram_gb?: number; lanes?: Lane[]; packs?: string[] }
  missing_packs?: string[]
}

export interface FitPackAdvice {
  id: string
  label: string
  level: FitLevel
  reason: string
  installed: boolean
  size_mb: number
}

export interface FitReport {
  hardware: HardwareInfo
  recipes: Record<string, FitEntry>
  flows: Record<string, FitEntry>
  recommend: { packs: FitPackAdvice[]; lane_limits?: Partial<Record<Lane, number>>; notes?: string[] }
}

export interface SetupComponent {
  installed: boolean
  path: string
  version?: string
  size?: number
}

export interface SetupPlan {
  tools_dir: string
  models_dir: string
  free: { tools: number | null; models: number | null }
  gpu: { name: string | null; driver: number | null; vram_gb: number | null; problem: string | null }
  packs: SetupPack[]
  components: { comfyui: SetupComponent; blender: SetupComponent; claude: SetupComponent }
}

export type SetupItemState = 'pending' | 'running' | 'done' | 'skipped' | 'error' | 'cancelled'

export interface SetupItem {
  id: string
  label: string
  state: SetupItemState
  detail: string
  done: number
  total: number
}

export interface SetupJob {
  state: 'running' | 'done' | 'error' | 'cancelled'
  error: string | null
  started: number
  finished: number | null
  items: SetupItem[]
  bytes_done: number
  bytes_total: number
  speed: number
  tools_dir: string
  models_dir: string
}

export interface SetupStartBody {
  tools_dir: string
  models_dir: string
  packs: string[]
  blender: boolean
  claude: boolean
}

/** Project-wide consistency QA (core engine/project_qa.py). */
export type ProjectQaKey = 'palette' | 'scale' | 'outline' | 'light'
export type ProjectQaGrade = 'ok' | 'warn' | 'bad' | 'skip'

export interface ProjectQaIssue {
  key: ProjectQaKey
  label: string
  severity: 'warn' | 'bad'
  message: string
  /** English Klein edit instruction. */
  fix: string
}

export interface ProjectQaFix {
  recipe_id: string
  title: string
  inputs: Record<string, unknown>
}

export interface ProjectQaAsset {
  version_id: string
  run_id: string
  asset_name: string
  status: VersionStatus
  blob: BlobRef
  colors: string[]
  score: number | null
  grade: ProjectQaGrade
  parts: Partial<Record<ProjectQaKey, { score: number; [k: string]: unknown }>>
  issues: ProjectQaIssue[]
  note: string
  fix?: ProjectQaFix | null
  vision_note?: string
}

export interface ProjectQaReport {
  project_id: string
  created_at: number | null
  assets: ProjectQaAsset[]
  summary: { total: number; scored: number; score: number | null; flagged: number; counts: Record<ProjectQaGrade, number> } | null
  reference?: {
    palette: string[]
    palette_source: string
    fill_median: number | null
    outlined: boolean | null
    outline_median: number | null
    light: number | null
    light_label: string | null
  }
  vision?: { summary?: string; cost_usd?: number | null; model?: string; error?: { code: string; message: string } }
  only_approved?: boolean
}

export interface ProjectQaFixResult {
  run_id: string
  recipe_id: string
  inputs: Record<string, unknown>
  title: string
}

/** Project style bible (core engine/style_bible.py): measured from approved assets, injected into new runs. */
export interface StyleBibleRef {
  hash: string
  version_id: string
  asset_name: string
}

export interface StyleBible {
  version: number
  active: boolean
  palette: string[]
  outlined: boolean | null
  outline_weight: number | null
  light_angle: number | null
  light_label: string | null
  pixel_art: boolean
  refs: StyleBibleRef[]
  suffix: string
  negative: string
  summary: string
  source_count: number
  built_at: number | null
  updated_at: number | null
  edited: boolean
  cost_usd: number | null
  model: string | null
  vision_error: string | null
  /** Set when the bible was locked from a style-lock run (POST style/from-run). */
  lock?: StyleLockSource | null
}

export interface StyleLockSource {
  run_id: string
  locked_at: number
  recipe_id: string
  palette: string[]
}

export interface StyleDriftIssue {
  key: string
  label: string
  severity: 'warn' | 'bad'
  message: string
}

export interface StyleDriftAsset {
  version_id: string
  run_id: string
  asset_name: string
  status: VersionStatus
  blob: BlobRef
  score: number | null
  grade: 'ok' | 'warn' | 'bad' | 'skip'
  drifted: boolean
  note: string
  issues: StyleDriftIssue[]
}

export interface StyleDriftReport {
  project_id: string
  created_at: number
  assets: StyleDriftAsset[]
  summary: { total: number; scored: number; score: number | null; flagged: number }
  reference: { palette: string[]; source: string; run_id: string | null; locked_at: number | null }
}

export interface StyleRestyleResult {
  started: { source_run_id: string; run_id: string }[]
  skipped: { id: string; reason: string }[]
}

export interface StyleBibleView {
  project_id: string
  bible: StyleBible | null
}

export interface StyleBibleEdit {
  suffix?: string
  negative?: string
  active?: boolean
  refs?: string[]
}

/** `clip` = embedding cosine; `phash` = perceptual hash only (model not installed), score = 1 - distance/64. */
export type SimilarMode = 'clip' | 'phash'

export interface SimilarAsset {
  version_id: string
  run_id: string
  project_id: string
  asset_name: string
  status: VersionStatus
  blob: BlobRef
  created_at: number
  copies: number
}

export interface SimilarHit extends SimilarAsset {
  score: number
  phash_distance: number | null
}

export interface SimilarResult {
  query: { blob?: string; file?: string | null; text?: string }
  mode: SimilarMode
  model: string | null
  /** Assets still waiting for the background index (not in these results yet). */
  pending: number
  results: SimilarHit[]
}

export interface SimilarQuery {
  k?: number
  project_id?: string
  only_approved?: boolean
}

export type DuplicateKind = 'exact' | 'near' | 'similar'

export interface DuplicateGroup {
  kind: DuplicateKind
  members: SimilarAsset[]
  pairs: { a: string; b: string; kind: DuplicateKind; score: number | null; phash_distance: number | null }[]
}

export interface DuplicatesReport {
  project_id: string
  mode: SimilarMode
  model: string | null
  threshold: number
  checked: number
  pending: number
  groups: DuplicateGroup[]
}

/** Recipe + inputs for "Tạo thêm giống cái này" (the asset goes in `style_input` when there is one). */
export interface MoreLikePlan {
  recipe_id: string
  recipe_name: string
  inputs: Record<string, unknown>
  style_input: string | null
  mode: 'style_ref' | 'style_recipe' | 'same_recipe'
  source_recipe_id: string | null
  project_id: string | null
  title: string
  blob: string
}

export interface SimilarIndexStatus {
  model: string | null
  mode: SimilarMode
  indexed: number
  embedded: number
  pending: number
  failed: number
  queued?: number
  hint?: string
}

export type PackEngine = 'flutter' | 'android' | 'ios' | 'unity' | 'godot'
/** Engines with an atlas / texture-budget export (Flutter, Android and iOS take plain images). */
export type GameEngine = 'unity' | 'godot'
export type PackLicense = 'cc0' | 'cc-by-4.0' | 'proprietary'
/** Commercial use of the models behind an asset: restricted = conditional terms, unknown = not verified. */
export type PackCommercial = 'yes' | 'restricted' | 'unknown' | 'no'

export interface PackChanges {
  added: string[]
  updated: string[]
  removed: string[]
}

export interface PackRecord {
  version: string
  created_at: number
  engines: PackEngine[]
  license: PackLicense
  package: string
  changes: PackChanges
  commercial: PackCommercial
  dir: string
  zip: string | null
}

export interface PackCandidate {
  name: string
  step_id: string
  run_id: string
  recipe_id: string | null
  version_ids: string[]
  engine_ready: boolean
  engines: string[]
  preview_hash: string | null
}

export interface PackListing {
  project_id: string
  slug: string
  next_version: string
  default_dir: string
  packs: PackRecord[]
  assets: PackCandidate[]
  skipped: { name: string; step_id: string; reason: string }[]
  /** Asset names whose older approved re-runs are left out of the pack. */
  superseded?: string[]
}

export interface PackBody {
  engines: PackEngine[]
  license: PackLicense
  version?: string
  /** Approved version ids; omitted = every approved version of the project. */
  include?: string[]
  author?: string
  org?: string
  description?: string
  /** Absolute folder; omitted = <data>/packs. */
  out_dir?: string
  zip?: boolean
  /** Unity/Godot only: Android/iOS texture budget (ASTC/ETC2, max size, mipmaps per asset type). */
  mobile?: boolean
  /** Android package of AssetStudioAssets.kt (engines includes android). */
  package?: string
  /** Flutter: density images as lossless WebP instead of PNG. */
  webp?: boolean
  /** Flutter: also write flutter/demo/, a runnable Flame project (`flutter run`). */
  flutter_demo?: boolean
  /** Flutter/Android/iOS: theme code (ThemeData / MaterialTheme / SwiftUI) from the project's style bible. */
  theme?: boolean
  /** Shader presets for 2D sprites (Unity/Godot/Flutter files; Android AGSL 13+ / iOS Metal 17+ get the whole shader pack). */
  shaders?: string[]
  shader_params?: Record<string, Record<string, number | string>>
  /** One shared trimmed atlas of every 2D sprite, beside the per-asset exports. */
  atlas?: boolean
  atlas_max_size?: AtlasPageSize
  /** Models only (2D assets are left alone): "toon" adds the banded-ramp material + inverted-hull outline. */
  material_style?: 'pbr' | 'toon'
}

export type AtlasPageSize = 512 | 1024 | 2048 | 4096

export interface AtlasBytes {
  textures: number
  file_bytes: number
  /** RGBA32 in GPU memory, no compression. */
  gpu_bytes: number
}

export interface AtlasStats {
  sprites: number
  /** Identical images share one rect. */
  unique: number
  pages: number
  page_sizes: [number, number][]
  fill: number
  before: AtlasBytes
  after: AtlasBytes
}

export interface MobileBudgetRow {
  file: string
  kind: 'sprite' | 'ui' | 'texture' | 'tileset' | 'normal' | 'pixel'
  size: [number, number]
  import_size: [number, number]
  format: string
  file_bytes: number
  gpu_before: number
  gpu_after: number
}

export interface MobileBudget {
  engine: GameEngine
  rows: MobileBudgetRow[]
  totals: { files: number; file_bytes: number; gpu_before: number; gpu_after: number }
}

export interface AtlasBody {
  steps: { step_id: string; name?: string }[]
  name: string
  /** null = engine-neutral PNG + JSON only. */
  engine: GameEngine | null
  mobile?: boolean
  atlas_max_size?: AtlasPageSize
  atlas_padding?: number
  atlas_extrude?: number
  atlas_pot?: boolean
  atlas_trim?: boolean
  atlas_rotate?: boolean
}

export interface AtlasResult {
  dir: string
  name: string
  engine: GameEngine | null
  stats: AtlasStats
  files: string[]
  mobile: MobileBudget | null
  /** Asset names that had no 2D sprite to add. */
  skipped: string[]
}

export interface PackResult extends PackRecord {
  previous: string | null
  warnings: string[]
  provenance: { commercial: PackCommercial; non_commercial: string[]; restricted: string[]; unverified: string[] }
  items: { name: string; folder: string; commercial: PackCommercial }[]
  skipped: { name: string; step_id: string; reason: string }[]
  atlas?: (AtlasStats & { folder: string; name: string }) | null
  mobile?: Partial<Record<GameEngine, MobileBudget>>
  /** Per mobile target: assets with no export for it (3D, audio…) and the Android package used. */
  flutter?: PackTargetInfo
  android?: PackTargetInfo
  ios?: PackTargetInfo
}

export interface AiCredits {
  project_id: string
  markdown: string
  warnings: string[]
  summary: { pre_generated: boolean; live_generated: boolean; ai_assets: number; total_assets: number; human_approved: boolean; models: string[] }
}

export interface PackTargetInfo {
  dir: string
  skipped: string[]
  package?: string
}

export type WorkflowStatus = 'queued' | 'running' | 'awaiting_human' | 'succeeded' | 'failed' | 'cancelled'
export type WorkflowNodeStatus = 'pending' | 'running' | 'awaiting_human' | 'succeeded' | 'failed' | 'cancelled' | 'blocked'
export const WORKFLOW_ACTIVE: ReadonlySet<WorkflowStatus> = new Set(['queued', 'running', 'awaiting_human'])

export interface WorkflowInputSpec {
  type: string
  label?: string
  default?: unknown
  required?: boolean
}

export interface WorkflowNodeDef {
  id: string
  recipe_id: string
  title?: string
  inputs: Record<string, unknown>
  map: Record<string, string>
  params: Record<string, unknown>
}

export interface WorkflowDef {
  id: string
  title: string
  description: string
  inputs: Record<string, WorkflowInputSpec>
  nodes: WorkflowNodeDef[]
  tags: string[]
  preview?: string | null
  source?: RecipeSource
}

export interface FlowIssue {
  level: 'error' | 'warning'
  node: string | null
  field: string | null
  code: string
  params: Record<string, unknown>
  message: string
}

export interface FlowValidateResult {
  ok: boolean
  issues: FlowIssue[]
}

export interface SavedWorkflow extends WorkflowDef {
  issues?: FlowIssue[]
}

export interface WorkflowNodeState {
  status: WorkflowNodeStatus
  run_id: string | null
  error: string | null
  attempts: number
}

export interface WorkflowRunRow {
  id: string
  workflow_id: string
  title: string
  project_id: string
  status: WorkflowStatus
  def_snapshot: Partial<WorkflowDef>
  inputs: Record<string, unknown>
  nodes: Record<string, WorkflowNodeState>
  error: string | null
  created_at: number
  updated_at: number
  ended_at: number | null
  /** Set when the run belongs to a workflow batch. */
  batch_id?: string | null
}

export interface WorkflowChild {
  node_id: string
  recipe_id: string
  title: string
  status: WorkflowNodeStatus
  run_id: string | null
  error: string | null
  attempts: number
  /** 0..1 over the child run's steps; null until a child run exists. */
  progress: number | null
  preview: string | null
}

export interface WorkflowRunDetail extends WorkflowRunRow {
  children: WorkflowChild[]
}

export interface FlowBatchRun {
  id: string
  title: string
  status: WorkflowStatus
  error: string | null
  created_at: number
  ended_at: number | null
  nodes: Record<string, WorkflowNodeStatus>
}

export type FlowBatchStatus = 'running' | 'awaiting_human' | 'failed' | 'succeeded' | 'cancelled'

export interface FlowBatchSummary {
  id: string
  workflow_id: string
  title: string
  project_id: string
  created_at: number
  total: number
  counts: Partial<Record<WorkflowStatus, number>>
  status: FlowBatchStatus
}

export interface FlowBatchDetail extends FlowBatchSummary {
  runs: FlowBatchRun[]
  /** Only on retry-failed: how many failed nodes were restarted. */
  retried?: number
}

export interface NextActionPack {
  project_id: string
  name: string
  approved: number
  last_pack_at: number | null
  newest_approved_at: number
}

export interface NextActionAudit {
  project_id: string
  name: string
  folder: string
  last_audit_at: number | null
}

export interface NextActions {
  generated_at: number
  unpacked: NextActionPack[]
  stale_audits: NextActionAudit[]
}

export interface FlowBatchBody {
  flow_id: string
  items: { inputs: Record<string, unknown>; title?: string }[]
  shared_params?: Record<string, unknown>
  project_id?: string
  title?: string
}


export interface ImportToLibraryBody {
  paths?: string[]
  /** Blobs already in the store (e.g. a gate candidate); core checks them, no disk path involved. */
  hashes?: string[]
  project_id?: string
  asset_name?: string
  /** Default true: imported versions are marked approved. */
  approve?: boolean
  /** per_file: one asset per file named after its stem; single: all as versions of one asset. Core default: per_file for several files unless asset_name is set. */
  group?: ImportGroup
}

export type ImportGroup = 'per_file' | 'single'

export interface ImportedItem {
  run_id: string
  asset_name: string
  versions: ImportedVersion[]
}

export interface ImportedVersion {
  version_id: string
  status: VersionStatus
  asset_name: string
  name: string | null
  hash: string
  mime: string | null
}

export interface ImportToLibraryResult {
  run_id: string
  project_id: string
  versions: ImportedVersion[]
  group: ImportGroup
  items: ImportedItem[]
}
