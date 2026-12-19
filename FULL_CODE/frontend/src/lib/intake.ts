import type { ExtractedIntakeFields } from './types';

export interface IntakeFormState {
  visit_id: string;
  age_years: string;
  age_months: string;
  sex: string;
  pregnant: string;
  arrival_mode: string;
  bp_systolic: string;
  bp_diastolic: string;
  pulse_bpm: string;
  temp_c: string;
  spo2_pct: string;
  chief_complaint: string;
  known_conditions: string;
  current_medications: string;
}

export const EMPTY_INTAKE_FORM: IntakeFormState = {
  visit_id: '',
  age_years: '',
  age_months: '',
  sex: '',
  pregnant: '',
  arrival_mode: 'walk-in',
  bp_systolic: '',
  bp_diastolic: '',
  pulse_bpm: '',
  temp_c: '',
  spo2_pct: '',
  chief_complaint: '',
  known_conditions: '',
  current_medications: '',
};

export const INTAKE_FIELD_LABELS: Record<string, string> = {
  age_years: 'Age',
  age_months: 'Age (months)',
  sex: 'Sex',
  pregnant: 'Pregnancy',
  arrival_mode: 'Arrival mode',
  bp_systolic: 'Systolic BP',
  bp_diastolic: 'Diastolic BP',
  pulse_bpm: 'Pulse',
  temp_c: 'Temperature',
  spo2_pct: 'SpO₂',
  chief_complaint: 'Chief complaint',
  known_conditions: 'Known conditions',
  current_medications: 'Current medications',
};

export function numOrNull(value: string): number | null {
  const t = value.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export interface VitalHint {
  text: string;
  tone: 'amber' | 'red';
  impossible?: boolean;
  canConvertF?: number;
}

export interface VitalSanitySummary {
  hints: Record<string, VitalHint>;
  impossibleCount: number;
  criticalReasons: string[];
}

/** Compute live vital-sign sanity checks and critical escalation triggers matching rules.py. */
export function computeVitalSanity(form: IntakeFormState): VitalSanitySummary {
  const hints: Record<string, VitalHint> = {};
  const criticalReasons: string[] = [];

  const sbp = numOrNull(form.bp_systolic);
  const dbp = numOrNull(form.bp_diastolic);
  const pulse = numOrNull(form.pulse_bpm);
  const temp = numOrNull(form.temp_c);
  const spo2 = numOrNull(form.spo2_pct);
  const age = numOrNull(form.age_years);
  const ageMonths = numOrNull(form.age_months);
  const effectiveMonths = age !== null && age < 2 && ageMonths !== null ? ageMonths : (age ?? 30) * 12;

  // Blood pressure checks (never silently accept BP = 0)
  if ((sbp !== null && sbp === 0) || (dbp !== null && dbp === 0)) {
    hints.bp = {
      text: 'BP = 0 is invalid / unmeasured. Clear or enter a measured BP.',
      tone: 'red',
      impossible: true,
    };
  } else if ((sbp === null) !== (dbp === null)) {
    hints.bp = {
      text: 'Both systolic and diastolic values are needed for a usable BP.',
      tone: 'amber',
    };
  } else if (sbp !== null && dbp !== null && (sbp > 260 || sbp < 50 || dbp < 20 || dbp > 160)) {
    hints.bp = {
      text: 'BP is outside the believable range (systolic 50–260, diastolic 20–160).',
      tone: 'red',
      impossible: true,
    };
  } else if (sbp !== null) {
    if ((age ?? 30) >= 10 && sbp < 80) {
      criticalReasons.push(`Systolic BP ${sbp} mmHg (< 80 shock threshold)`);
    } else if ((age ?? 30) >= 10 && sbp <= 90) {
      criticalReasons.push(`Systolic BP ${sbp} mmHg (<= 90 hypotension threshold)`);
    } else if ((age ?? 30) >= 16 && sbp >= 220) {
      criticalReasons.push(`Systolic BP ${sbp} mmHg (>= 220 hypertensive crisis)`);
    }
    if (form.pregnant === 'Y' && (sbp >= 160 || (dbp !== null && dbp >= 110))) {
      criticalReasons.push(`Pregnant with BP ${sbp}/${dbp ?? '—'} mmHg (eclampsia danger threshold)`);
    }
  }

  // Pulse checks
  if (pulse !== null && (pulse > 250 || pulse < 25)) {
    hints.pulse = {
      text: `Pulse ${pulse}/min is outside believable range (25–250). Correct before triage.`,
      tone: 'red',
      impossible: true,
    };
  } else if (pulse !== null) {
    const a = age ?? 30;
    if ((a < 0.25 && pulse > 180) || (a < 3 && pulse > 160) || (a < 8 && (pulse > 140 || pulse < 60)) || (a >= 8 && a < 16 && (pulse > 120 || pulse <= 40)) || (a >= 16 && (pulse >= 131 || pulse <= 40))) {
      hints.pulse = {
        text: 'Critical heart rate threshold — hard-coded emergency escalation applies.',
        tone: 'amber',
      };
      criticalReasons.push(`Critical heart rate ${pulse}/min`);
    }
  }

  // Temperature checks (never silently accept temp_c > 45)
  if (temp !== null && temp >= 86 && temp <= 113) {
    const converted = Number((((temp - 32) * 5) / 9).toFixed(1));
    hints.temp = {
      text: `${temp}° looks like Fahrenheit (not °C). Convert to ${converted}°C before triage.`,
      tone: 'red',
      impossible: true,
      canConvertF: converted,
    };
  } else if (temp !== null && (temp > 45 || temp < 30)) {
    hints.temp = {
      text: `Temperature ${temp}°C is outside believable range (30–45°C). Correct before triage.`,
      tone: 'red',
      impossible: true,
    };
  } else if (temp !== null) {
    if (temp <= 35.0) {
      hints.temp = { text: 'Hypothermia (<= 35.0°C) triggers emergency escalation.', tone: 'amber' };
      criticalReasons.push(`Hypothermia ${temp.toFixed(1)}°C`);
    } else if (effectiveMonths < 3 && temp >= 38.0) {
      hints.temp = { text: 'Infant < 3 months with fever >= 38.0°C triggers emergency escalation.', tone: 'amber' };
      criticalReasons.push(`Infant < 3 months fever ${temp.toFixed(1)}°C`);
    }
  }

  // SpO2 checks (never silently accept spo2_pct > 100)
  if (spo2 !== null && spo2 > 100) {
    hints.spo2 = {
      text: `SpO₂ ${spo2}% is impossible (> 100%). Correct before running triage.`,
      tone: 'red',
      impossible: true,
    };
  } else if (spo2 !== null && spo2 < 50) {
    hints.spo2 = {
      text: `SpO₂ ${spo2}% is outside believable range (50–100%). Verify reading.`,
      tone: 'red',
      impossible: true,
    };
  } else if (spo2 !== null && spo2 < 92) {
    hints.spo2 = {
      text: spo2 < 85 ? 'Critical hypoxia (< 85%) — Level 1 resuscitation rule.' : 'Low oxygen (< 92%) — Level 2 emergency rule.',
      tone: spo2 < 85 ? 'red' : 'amber',
    };
    criticalReasons.push(`SpO₂ ${spo2}% (< ${spo2 < 85 ? 85 : 92}% critical threshold)`);
  }

  const impossibleCount = Object.values(hints).filter((h) => h.impossible).length;
  return { hints, impossibleCount, criticalReasons };
}

/** Merge extracted AI fields into form state and return the list of keys updated. */
export function mergeExtractedFields(
  prev: IntakeFormState,
  extracted: ExtractedIntakeFields,
): { nextForm: IntakeFormState; updatedKeys: (keyof IntakeFormState)[] } {
  const next: IntakeFormState = { ...prev };
  const updated: (keyof IntakeFormState)[] = [];

  const assign = (key: keyof IntakeFormState, val: string | number | null | undefined) => {
    if (val === null || val === undefined || val === '') return;
    const strVal = String(val);
    if (next[key] !== strVal) {
      next[key] = strVal;
      updated.push(key);
    }
  };

  assign('age_years', extracted.age_years);
  const effAge = extracted.age_years ?? numOrNull(next.age_years);
  if (effAge !== null && effAge < 2) {
    assign('age_months', extracted.age_months);
  } else if (effAge !== null && effAge >= 2) {
    next.age_months = '';
  }

  assign('sex', extracted.sex);
  const effSex = extracted.sex ?? next.sex;
  if (effSex === 'F' && effAge !== null && effAge >= 15 && effAge <= 49) {
    assign('pregnant', extracted.pregnant);
  } else if (effSex !== 'F') {
    next.pregnant = '';
  }

  if (extracted.arrival_mode && extracted.arrival_mode !== next.arrival_mode) {
    next.arrival_mode = extracted.arrival_mode;
    updated.push('arrival_mode');
  }

  assign('bp_systolic', extracted.bp_systolic);
  assign('bp_diastolic', extracted.bp_diastolic);
  assign('pulse_bpm', extracted.pulse_bpm);
  assign('temp_c', extracted.temp_c);
  assign('spo2_pct', extracted.spo2_pct);
  assign('chief_complaint', extracted.chief_complaint);
  assign('known_conditions', extracted.known_conditions);
  assign('current_medications', extracted.current_medications);

  return { nextForm: next, updatedKeys: updated };
}
