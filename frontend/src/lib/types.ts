export type Role = 'admin' | 'clinician' | 'analyst'
export type RiskTier = 'low' | 'medium' | 'high'

export interface User {
  id: number
  email: string
  full_name: string
  role: Role
  is_active: boolean
  created_at: string
  last_login_at: string | null
}

export interface TokenOut {
  access_token: string
  token_type: string
  expires_in: number
  user: User
}

export interface ModelRef {
  id: number
  name: string
  version: string
  display_name: string
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  size: number
  pages: number
}

export interface Driver {
  feature: string
  label: string
  value: string
  contribution: number
  direction: 'increases' | 'decreases'
}

export interface Recommendation {
  code: string
  text: string
  priority: 'high' | 'medium' | 'low'
}

export interface Prediction {
  id: number | null
  patient_ref: string | null
  probability: number
  risk_tier: RiskTier
  threshold: number
  high_risk_min: number
  base_rate: number
  relative_risk: number
  percentile: number | null
  drivers: Driver[]
  shap_units: string
  recommendations: Recommendation[]
  model: ModelRef
  latency_ms: number
  created_at: string
}

export interface PredictionDetail extends Prediction {
  input: Record<string, string | number>
  source: string
  user_name: string | null
  batch_job_id: string | null
}

export interface PredictionListItem {
  id: number
  patient_ref: string | null
  probability: number
  risk_tier: RiskTier
  model: ModelRef
  source: string
  user_name: string | null
  top_driver: string | null
  age: string | null
  gender: string | null
  created_at: string
}

export interface WhatIfOut {
  base: Prediction
  scenario: Prediction
  delta: number
}

export type Encounter = Record<string, string | number>

export interface FieldOption {
  value: string | number
  label: string
}

export interface FieldSpec {
  name: string
  label: string
  type: 'select' | 'number' | 'text' | 'icd9' | 'med' | 'radio'
  step: string
  required: boolean
  default?: string | number | null
  min?: number | null
  max?: number | null
  options?: FieldOption[] | null
  help?: string | null
  advanced: boolean
}

export interface Icd9Option {
  code: string
  category: string
  group: string
  count: number
  description: string
}

export interface ExampleCase {
  key: string
  label: string
  expected_tier: RiskTier
  observed_outcome: string
  payload: Encounter
}

export interface BatchRowError {
  row: number
  field: string | null
  message: string
}

export interface BatchJob {
  id: string
  filename: string
  status: 'queued' | 'running' | 'done' | 'failed'
  total_rows: number
  scored_rows: number
  failed_rows: number
  progress: number
  errors: BatchRowError[]
  summary: {
    by_tier?: Record<RiskTier, number>
    mean_probability?: number | null
    high_risk_share?: number | null
    duration_seconds?: number
  }
  message: string | null
  model: ModelRef | null
  created_at: string
  finished_at: string | null
}

export interface PatientListItem {
  id: number
  patient_ref: string
  gender: string | null
  age_bracket: string | null
  n_predictions: number
  last_probability: number | null
  last_risk_tier: RiskTier | null
  last_assessed_at: string | null
}

export interface PatientDetail {
  id: number
  patient_ref: string
  gender: string | null
  age_bracket: string | null
  created_at: string
  predictions: PredictionListItem[]
  latest_input: Encounter | null
}

export interface TestMetrics {
  n: number
  positives: number
  base_rate: number
  roc_auc: number
  pr_auc: number
  brier: number
  log_loss: number
  lift_top_decile: number
  threshold: number
  tp: number
  fp: number
  tn: number
  fn: number
  recall: number
  specificity: number
  precision: number
  npv: number
  f1: number
  accuracy: number
  flagged_rate: number
  brier_uncalibrated?: number
}

export interface CvSummary {
  roc_auc_mean?: number
  roc_auc_std?: number
  pr_auc_mean?: number
  pr_auc_std?: number
  fold_roc_auc?: number[]
  fold_pr_auc?: number[]
}

export interface ModelVersion {
  id: number
  name: string
  version: string
  display_name: string
  algorithm: string
  is_active: boolean
  is_recommended: boolean
  threshold: number
  trained_at: string | null
  registered_at: string
  metrics_test: TestMetrics
  metrics_test_ci95: Record<string, number[]>
  cv: CvSummary
  risk_tiers: { low_max?: number; high_min?: number; low?: string; medium?: string; high?: string }
  hyperparameters: Record<string, unknown>
  training_seconds: number | null
}

export interface CompareRow {
  id: number | null
  name: string
  version: string
  display_name: string
  is_active: boolean
  cv_roc_auc_mean: number
  cv_roc_auc_std: number
  cv_pr_auc_mean: number
  cv_pr_auc_std: number
  threshold: number
  test: TestMetrics
  test_ci95: Record<string, number[]>
  training_seconds: number
}

export interface PairwiseTest {
  model_a: string
  model_b: string
  auc_diff: number
  ci95: number[]
  p_value: number
  significant_at_0_05: boolean
}

export interface Comparison {
  run_id: string
  selection_rule: string
  recommended: { name: string; version: string; id: number | null }
  models: CompareRow[]
  pairwise_auc_tests: PairwiseTest[]
  split: Record<string, number | string>
}

export interface Curves {
  roc: { fpr: number; tpr: number; threshold: number }[]
  pr: { recall: number; precision: number; threshold: number }[]
  calibration: { mean_predicted: number; observed_rate: number; count: number }[]
  calibration_raw: { mean_predicted: number; observed_rate: number; count: number }[]
  base_rate: number
}

export interface ThresholdRow {
  threshold: number
  tp: number
  fp: number
  tn: number
  fn: number
  recall: number
  specificity: number
  precision: number
  npv: number
  f1: number
  accuracy: number
  flagged_rate: number
}

export interface GlobalExplain {
  units: string
  n_rows: number
  importance: { feature: string; label: string; mean_abs_shap: number; mean_shap: number }[]
  odds_ratios?: { term: string; feature: string; coef: number; odds_ratio: number; kind: string }[]
  figures: string[]
}

export interface FairnessGroup {
  group: string
  n: number
  base_rate: number | null
  mean_predicted: number | null
  roc_auc: number | null
  recall: number
  fpr: number
  precision: number
  flagged_rate: number
  reliable: boolean
}

export interface FairnessAttr {
  groups: FairnessGroup[]
  equal_opportunity_gap: number | null
  fpr_gap: number | null
  auc_gap: number | null
}

export interface Fairness {
  threshold: number
  min_reliable_group_size: number
  attributes: Record<string, FairnessAttr>
  overall: { recall: number; precision: number; roc_auc: number; flagged_rate: number }
  model: ModelRef
}

export interface RateRow {
  group: string
  label: string
  n: number
  readmit_rate: number
}

export interface Eda {
  overview: { raw_encounters: number; raw_patients: number; encounters: number; patients: number; raw_columns: number; positive_rate: number; years: string; hospitals: number }
  class_balance_3way: { label: string; n: number; rate: number }[]
  class_balance_binary: { label: string; n: number }[]
  encounters_per_patient: { encounters: string; patients: number }[]
  by_age: RateRow[]
  by_gender: RateRow[]
  by_race: RateRow[]
  by_number_inpatient: RateRow[]
  by_number_emergency: RateRow[]
  by_time_in_hospital: RateRow[]
  by_num_medications: RateRow[]
  by_a1c: RateRow[]
  by_max_glu_serum: RateRow[]
  by_change: RateRow[]
  by_diabetes_med: RateRow[]
  by_insulin: RateRow[]
  by_discharge: RateRow[]
  by_admission_type: RateRow[]
  by_admission_source: RateRow[]
  by_primary_diagnosis: RateRow[]
  missingness: { column: string; missing_rate: number }[]
  numeric_summary: { feature: string; mean: number; median: number; std: number; min: number; max: number }[]
  correlation: { features: string[]; matrix: number[][] }
  univariate_tests: { feature: string; test: string; statistic: number; p_value: number; dof?: number; cramers_v?: number; mean_readmitted?: number; mean_not_readmitted?: number }[]
}

export interface Summary {
  window_days: number
  total: number
  total_all_time: number
  patients: number
  batch_jobs: number
  by_tier: Record<RiskTier, number>
  by_source: Record<string, number>
  high_risk_rate: number
  flagged_rate: number
  mean_probability: number
  avg_latency_ms: number | null
  daily: { date: string; low: number; medium: number; high: number; total: number }[]
  recent_high: PredictionListItem[]
  top_drivers: { feature: string; label: string; count: number; mean_contribution: number }[]
  active_model: (ModelRef & { roc_auc: number; pr_auc: number; brier: number; threshold: number }) | null
}

export interface About {
  dataset: { name: string; citation: string; url: string }
  cohort: Record<string, number> | null
  split: Record<string, number | string> | null
  active_model: ModelRef & { algorithm: string }
  intended_use: string
  limitations: string[]
  threshold_rationale: string
  risk_tiers: { low_max: number; high_min: number; low: string; medium: string; high: string }
  calibration: { method: string; slope: number; intercept: number }
  label_definition: string
  exclusions: string
}

export interface AuditEntry {
  id: number
  action: string
  entity: string | null
  entity_id: string | null
  meta: Record<string, unknown>
  ip: string | null
  user_email: string | null
  created_at: string
}

export interface SystemInfo {
  app_version: string
  environment: string
  python: string
  database: string
  registry_dir: string
  counts: Record<string, number>
  loaded_models: string[]
}

export interface Health {
  status: 'ok' | 'degraded'
  version: string
  environment: string
  database: 'ok' | 'error'
  model: { name: string; version: string; display_name: string; loaded: boolean } | null
  uptime_seconds: number
}

export interface MeanStd {
  mean: number
  std: number
}

export interface ExperimentResult {
  experiment: string
  model: string
  variant: string
  n_rows: number
  positive_rate: number
  roc_auc: MeanStd
  pr_auc: MeanStd
  brier_uncalibrated: MeanStd
  recall_at_0_5: MeanStd
  precision_at_0_5: MeanStd
  flagged_at_0_5: MeanStd
  note?: string
}

export interface Experiments {
  folds: number
  cv: string
  threshold_note: string
  results: ExperimentResult[]
}
