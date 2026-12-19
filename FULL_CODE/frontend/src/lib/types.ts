export type TriageCategory = '1' | '2' | '3' | '4' | '5' | 'ABSTAIN' | 'Pending';

export interface User {
  email: string;
  name: string;
  role: string;
  initials: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_at: number;
  user: User;
}

export interface Meta {
  product: string;
  tagline: string;
  departments: string[];
  red_flag_codes: { code: string; label: string }[];
  triage_levels: { level: number; name: string; target: string }[];
  arrival_modes: string[];
  notice: string;
}

export interface RuleTrigger {
  level: number;
  code: string;
  rule: string;
  value: string;
  source: string;
}

export interface VitalWarning {
  field: string;
  message: string;
}

export interface VitalValues {
  sbp: number | null;
  dbp: number | null;
  hr: number | null;
  temp: number | null;
  spo2: number | null;
  usable_vitals: number;
}

export interface VitalInputs {
  raw_sbp: number | null;
  raw_dbp: number | null;
  raw_hr: number | null;
  raw_temp: number | null;
  raw_spo2: number | null;
}

export interface RedFlagDetail {
  code: string;
  label: string;
  source: string;
  probability: number;
}

export interface FlagProbability {
  code: string;
  label: string;
  probability: number;
}

export interface OverrideInfo {
  override_level: number | null;
  override_active: boolean;
  emergency_override: boolean;
  triggers: RuleTrigger[];
  override_label: string | null;
}

export interface Assessment {
  id: number;
  visit_id: string;
  created_at: string;
  ml_level: number | null;
  ml_department: string | null;
  final_level: number | null;
  triage_level: string;
  level_name: string;
  department: string;
  red_flags: string[];
  red_flag_details: RedFlagDetail[];
  confidence: number;
  explanation: string;
  probabilities: Record<string, number>;
  emergency_probability: number;
  abstain: boolean;
  abstain_reason: string;
  override_applied: boolean;
  override_level: number | null;
  override_status: string;
  rule_triggers: RuleTrigger[];
  vital_warnings: VitalWarning[];
  vitals: VitalValues;
  vitals_summary: string;
  level_reasons: string[];
  assessment_ms: number;
  model_version: string;
  status: string;
  status_label: string;
  nurse_level: number | null;
  nurse_department: string | null;
  effective_level: number | null;
  effective_department: string;
  override_reason: string | null;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
}

/** Rich single-patient prediction returned by preview / demo endpoints. */
export interface PredictionResult {
  visit_id: string;
  triage_level: string | number;
  ml_level: number | null;
  ml_department: string | null;
  final_level: number | null;
  level_name: string;
  department: string;
  red_flags: string[];
  red_flag_details: RedFlagDetail[];
  rule_flags: string[];
  ml_flags: string[];
  flags_ml: FlagProbability[];
  confidence: number;
  level_probabilities: Record<string, number>;
  emergency_probability: number;
  abstain: boolean;
  abstain_reason: string;
  override_applied: boolean;
  override: OverrideInfo;
  rule_override_status: string;
  level_reasons: string[];
  red_flag_override: boolean;
  vitals: VitalValues;
  vital_inputs: VitalInputs;
  vital_warnings: VitalWarning[];
  explanation: string;
  vitals_summary: string;
  normalized_complaint: string;
  age_years: number;
  model_version: string;
  scoring_note: string;
}

export interface Patient {
  visit_id: string;
  patient_id: string;
  arrival_ts: string;
  age_years: number;
  age_months: number | null;
  age_display: string;
  sex: string;
  pregnant: string | null;
  arrival_mode: string;
  bp_systolic: number | null;
  bp_diastolic: number | null;
  pulse_bpm: number | null;
  temp_c: number | null;
  spo2_pct: number | null;
  chief_complaint: string;
  known_conditions: string;
  current_medications: string;
  source: string;
  created_at: string;
}

export interface QueueItem {
  visit_id: string;
  patient_id: string;
  arrival_ts: string;
  age_display: string;
  age_years: number;
  age_months: number | null;
  sex: string;
  pregnant: string | null;
  arrival_mode: string;
  chief_complaint: string;
  known_conditions: string;
  vitals: { bp_systolic: number | null; bp_diastolic: number | null; pulse_bpm: number | null; temp_c: number | null; spo2_pct: number | null };
  assessment_id: number | null;
  assessed: boolean;
  ml_level: number | null;
  final_level: number | null;
  nurse_level: number | null;
  effective_level: number | null;
  category: string;
  triage_level: string;
  triage_label: string;
  department: string;
  effective_department: string;
  red_flags: string[];
  red_flag_labels: string[];
  confidence: number | null;
  abstain: boolean;
  status: string;
  status_label: string;
  override_applied: boolean;
  override_status: string;
  override_reason: string | null;
  emergency_probability: number | null;
  source: string;
  waiting_minutes: number;
  waiting_display: string;
  priority_rank: number;
  is_active: boolean;
  requires_immediate_nurse: boolean;
  assessed_at: string | null;
  last_assessment_at?: string | null;
  reviewed_at: string | null;
  deterioration_alert?: boolean;
  deterioration_severity?: 'none' | 'warning' | 'critical';
  deterioration_reasons?: string[];
  reassessment_recommended?: boolean;
  monitoring_readings_count?: number;
}

export interface AuditEvent {
  id: number;
  visit_id: string;
  assessment_id: number | null;
  action: string;
  actor: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface PatientDetail {
  patient: Patient;
  latest_assessment: Assessment | null;
  assessments: Assessment[];
  queue_item: QueueItem;
  monitoring?: MonitoringState;
  audit: AuditEvent[];
}

export interface QueueResponse {
  items: QueueItem[];
  total: number;
  shown: number;
  counts: Record<string, number>;
  status_counts: Record<string, number>;
  generated_at: string;
  sorting_rule: string;
  date_filter: string;
}

export interface EmergencyNotification {
  visit_id: string;
  severity: 'critical' | 'emergency';
  title: string;
  message: string;
  triage_label: string;
  category: string;
  waiting_display: string;
  arrival_ts: string;
  status: string;
  assessment_id: number | null;
}

export interface RecentAssessment {
  visit_id: string;
  age_display: string;
  sex: string;
  chief_complaint: string;
  category: string;
  triage_label: string;
  department: string;
  status: string;
  status_label: string;
  confidence: number | null;
  assessed_at: string | null;
  red_flags: string[];
  assessment_id: number | null;
  source: string;
}

export interface DepartmentStat {
  department: string;
  count: number;
  emergencies: number;
  active: number;
  avg_wait_minutes: number;
  max_wait_minutes: number;
}

export interface Overview {
  as_of: string;
  total_patients_today: number;
  critical_cases: number;
  emergency_cases: number;
  urgent_cases: number;
  pending_assessments: number;
  pending_confirmations: number;
  abstain_cases: number;
  escalated_cases: number;
  confirmed_cases: number;
  overridden_cases: number;
  active_queue: number;
  average_assessment_ms: number;
  assessments_today: number;
  triage_distribution: { key: string; name: string; count: number; color: string }[];
  department_stats: DepartmentStat[];
  emergency_notifications: EmergencyNotification[];
  recent_assessments: RecentAssessment[];
  live_queue: QueueItem[];
  model_version: string;
  notice: string;
}

export interface DemoScenario {
  id: string;
  title: string;
  subtitle: string;
  expected: string;
  teaching_point: string;
  patient: Record<string, unknown>;
}

export interface ProcessingStep {
  key: string;
  label: string;
  detail: string;
}

export interface DemoRunResponse {
  scenario: Pick<DemoScenario, 'id' | 'title' | 'subtitle' | 'expected' | 'teaching_point'>;
  patient: Record<string, unknown>;
  result: PredictionResult;
  processing: {
    elapsed_ms: number;
    normalized_complaint: string;
    cleaned_vitals: VitalValues;
    vital_warnings: VitalWarning[];
    assessability: { assessable: boolean; abstain: boolean; uninformative_complaint: boolean; reason: string };
    rule_flags: string[];
    rule_triggers: RuleTrigger[];
    override_level: number | null;
    steps: ProcessingStep[];
  };
  notice: string;
}

export interface SimulationDay {
  date: string;
  visits: number;
  true_emergencies: number;
  fcfs_emergency_mean_wait: number;
  urgency_emergency_mean_wait: number;
  fcfs_all_mean_wait: number;
  urgency_all_mean_wait: number;
}

export interface SimulationResponse {
  simulated: boolean;
  title: string;
  generated_at: string;
  source: string;
  method: string;
  assumptions: string[];
  parameters: { doctors: number; opd_start: string; n_days: number };
  emergency: {
    n_true_emergencies: number;
    fcfs: { mean: number; median: number; p90: number; seen_within_15_min_rate: number; seen_within_30_min_rate: number };
    urgency_prioritized: { mean: number; median: number; p90: number; seen_within_15_min_rate: number; seen_within_30_min_rate: number };
    reduction_mean_minutes: number;
    reduction_median_minutes: number;
    reduction_p90_minutes: number;
    reduction_mean_percent: number;
  };
  overall: {
    n_visits: number;
    fcfs: { mean: number; median: number; p90: number };
    urgency_prioritized: { mean: number; median: number; p90: number };
    reduction_mean_minutes: number;
    non_emergency_fcfs_mean: number;
    non_emergency_urgency_mean: number;
    non_emergency_increase_minutes: number;
  };
  by_day: SimulationDay[];
  by_priority: { priority: number; name: string; n: number; fcfs_mean_wait: number; urgency_mean_wait: number }[];
  notice: string;
  elapsed_seconds: number;
}

export interface FlagMetric {
  code: string;
  label: string;
  threshold: number;
  rule_union: boolean;
  val_true: number;
  f1: number;
  precision: number;
  recall: number;
  tp: number;
  fp: number;
  fn: number;
  rule_f1_alone?: number;
}

export interface PerformanceResponse {
  official: {
    primary_score: number;
    emergency_recall: number;
    safety_score: number;
    department_accuracy: number;
    red_flag_micro_f1: number;
    red_flag_precision: number;
    red_flag_recall: number;
    abstention_rate: number;
    exact_level_accuracy: number;
    n_scored: number;
    n_true_emergencies: number;
    n_missed_emergencies: number;
    n_abstain: number;
    n_abstain_on_unassessable: number;
    n_unassessable_in_truth: number;
    team_cost: number;
    reference_cost_all_level4: number;
    mean_cost_per_case: number;
    cost_breakdown: { missed_emergencies: number; under_triage_non_emergency: number; over_triage: number; abstain: number };
    confusion_true_by_pred: Record<string, Record<string, number>>;
    primary_score_range: string;
  };
  validation: { method: string; n_train: number; n_validation: number; validation_start: string };
  decision: { miss_multiplier: number; over_multiplier: number; under_multiplier: number; method: string };
  tuning_history: { miss_multiplier: number; primary_score: number; emergency_recall: number; normalised_safety_score: number; missed_emergencies: number; n_abstain: number }[];
  flag_metrics: FlagMetric[];
  models: Record<string, Record<string, unknown>>;
  feature_count: number;
  model_version: string;
  generated_at: string;
  nurse_activity: { reviewed: number; confirmed: number; overridden: number; escalated: number; nurse_override_rate: number; nurse_override_rate_basis: string; total_assessments: number };
  submission: { path: string; exists: boolean; rows: number; level_distribution: Record<string, number>; department_distribution: Record<string, number> };
  notice: string;
}

export type VoiceLanguage = 'auto' | 'english' | 'hindi' | 'hinglish';

export interface ExtractedIntakeFields {
  age_years: number | null;
  age_months: number | null;
  sex: 'M' | 'F' | 'Other' | null;
  pregnant: 'Y' | 'N' | 'unknown' | null;
  arrival_mode: 'walk-in' | 'brought by family' | 'ambulance-referred';
  bp_systolic: number | null;
  bp_diastolic: number | null;
  pulse_bpm: number | null;
  temp_c: number | null;
  spo2_pct: number | null;
  chief_complaint: string;
  known_conditions: string;
  current_medications: string;
}

export interface IntakeVitalWarning {
  field: string;
  severity: 'amber' | 'red';
  message: string;
}

export interface ExtractIntakeResponse {
  transcript: string;
  language: VoiceLanguage;
  extractor_mode: string;
  fields: ExtractedIntakeFields;
  extracted_keys: (keyof ExtractedIntakeFields)[];
  vital_warnings: IntakeVitalWarning[];
  safety: {
    critical_override: boolean;
    override_level: number | null;
    override_label: string | null;
    triggers: RuleTrigger[];
    rule_flags: string[];
    rule_flag_labels: string[];
    abstain: boolean;
    abstain_reason: string;
    usable_vitals: number;
  };
  assistant_message: string;
}

export interface VoiceStatusResponse {
  sarvam_configured: boolean;
  stt_model: string;
  chat_model: string;
}

export interface VoiceTranscribeResponse {
  transcript: string;
  language_code: string;
  request_id: string;
  model: string;
  mode: string;
}

export interface SafetySubgroupMetrics {
  group?: string;
  cohort?: string;
  n_visits: number;
  n_true_emergencies: number;
  n_level_1: number;
  n_level_2: number;
  caught_emergencies: number;
  caught_strict: number;
  abstained_emergencies: number;
  missed_emergencies: number;
  level_1_exact_recall: number | null;
  level_1_emergency_recall: number | null;
  level_2_exact_recall: number | null;
  level_2_emergency_recall: number | null;
  combined_emergency_recall: number | null;
  strict_emergency_recall: number | null;
  false_negative_rate: number | null;
  red_flag_recall: number | null;
  red_flag_precision: number | null;
  department_accuracy: number | null;
  abstain_rate: number | null;
}

export interface MissedEmergencyCase {
  visit_id: string;
  true_level: number;
  predicted_level: number;
  confidence: number | null;
  age_years: number;
  age_group: string;
  sex: string;
  arrival_mode: string;
  usable_vitals: number;
  vitals_summary: string;
  vital_warnings: string[];
  true_red_flags: string[];
  predicted_red_flags: string[];
  true_department: string;
  predicted_department: string;
  chief_complaint: string;
  root_cause: string;
}

export interface SafetyEvaluationResponse {
  generated_at: string;
  predictions_source: string;
  n_validation_visits: number;
  summary: {
    level_1_n_true: number;
    level_1_exact_recall: number | null;
    level_1_emergency_recall: number | null;
    level_1_fnr: number | null;
    level_2_n_true: number;
    level_2_exact_recall: number | null;
    level_2_emergency_recall: number | null;
    level_2_strict_recall: number | null;
    level_2_fnr: number | null;
    combined_emergency_n_true: number;
    combined_emergency_caught: number;
    combined_emergency_strict_caught: number;
    combined_emergency_abstained: number;
    combined_emergency_missed: number;
    combined_emergency_recall: number | null;
    strict_emergency_recall: number | null;
    false_negative_rate: number | null;
    strict_false_negative_rate: number | null;
    missed_by_predicted_level: Record<string, number>;
    red_flag_micro_recall: number | null;
    red_flag_macro_recall: number | null;
    red_flag_micro_precision: number | null;
    emergency_red_flag_recall: number | null;
    missed_emergency_red_flag_recall: number | null;
  };
  age_groups: SafetySubgroupMetrics[];
  vital_quality: SafetySubgroupMetrics[];
  missed_emergencies: {
    count: number;
    root_cause_counts: Record<string, number>;
    cases: MissedEmergencyCase[];
  };
  findings: string[];
}

export interface VitalDeltaItem {
  vital: string;
  label: string;
  unit: string;
  previous: number | null;
  current: number | null;
  delta: number | null;
  delta_display: string;
  direction: 'up' | 'down' | 'unchanged';
  status: 'critical' | 'warning' | 'improved' | 'stable';
}

export interface VitalReadingItem {
  id: number;
  visit_id: string;
  recorded_at: string;
  recorded_by: string;
  raw_vitals: {
    bp_systolic: number | null;
    bp_diastolic: number | null;
    pulse_bpm: number | null;
    temp_c: number | null;
    spo2_pct: number | null;
  };
  current_vitals: {
    sbp: number | null;
    dbp: number | null;
    hr: number | null;
    temp: number | null;
    spo2: number | null;
    usable_vitals?: number;
    recorded_at?: string | null;
  };
  previous_vitals: {
    sbp: number | null;
    dbp: number | null;
    hr: number | null;
    temp: number | null;
    spo2: number | null;
    recorded_at?: string | null;
  };
  deltas: {
    sbp_delta: number | null;
    dbp_delta: number | null;
    hr_delta: number | null;
    temp_delta: number | null;
    spo2_delta: number | null;
    elapsed_minutes: number | null;
    changes: VitalDeltaItem[];
  };
  vital_warnings: VitalWarning[];
  notes: string;
  deterioration_detected: boolean;
  severity: 'none' | 'warning' | 'critical';
  escalation_reasons: string[];
  recommended_level: number | null;
  reassessment_recommended: boolean;
  reassessed_assessment_id: number | null;
  last_assessment_at: string | null;
}

export interface MonitoringState {
  visit_id: string;
  last_assessment_at: string | null;
  current_triage_level: string;
  current_effective_level: number | null;
  current_level_name: string;
  current_status: string;
  baseline_vitals: {
    sbp: number | null;
    dbp: number | null;
    hr: number | null;
    temp: number | null;
    spo2: number | null;
    usable_vitals?: number;
    recorded_at?: string | null;
  };
  latest_comparison: VitalReadingItem | null;
  readings: VitalReadingItem[];
  deterioration_active: boolean;
  queue_item: QueueItem;
}
