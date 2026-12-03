// Same JSON schema as track-health/checker.py and api.py.

export type Status = 'normal' | 'suspicious' | 'threat' | 'sensor_error'
export type TrackStatus = Exclude<Status, 'sensor_error'>

export interface Location {
  track_section: string
  pos_m: number | null
  chainage_km: number | null
  lat: number | null
  lon: number | null
  landmark: string | null
  defect_bin: number | null
}

export interface Parameters {
  temperature: { value_c: number; status: TrackStatus; delta_c: number; effect: string; thermal_strain_ue: number }
  vibration: {
    rms_g: number; peak_g: number; kurtosis: number; crest?: number; speed_cms: number; z_score: number
    baseline_mean: number; baseline_std: number; baseline_method?: string; status: TrackStatus
  }
  stress: {
    load_mpa: number; thermal_mpa: number; total_mpa: number; buckling_risk: number; status: TrackStatus; effect: string
  }
}

export interface Prediction {
  trend_per_hour: number | null
  eta_threat_s: number | null
  eta_threat_text: string
  passes_to_threat: number | null
  r2: number | null
}

export interface Range { min: number; max: number; currency?: string; basis?: string }

export interface Source { source: string; section?: string | null; score?: number | null }

export interface Explanation {
  cause?: string | null
  solution?: string | null
  alert?: string | null
  alert_hi?: string | null
  tools?: string[]
  techniques?: string[]
  steps?: string[]
  crew_size?: number
  time_hours?: Range
  cost_inr?: Range
  cost_note?: string
  speed_restriction_kmph?: number
  safety?: string[]
  sources?: Source[]
  reference?: string
  generator?: string
}

export interface StatusRecord {
  type?: 'status'
  sensor_id: string | null
  timestamp: number
  simulated: boolean
  status: Status
  display_status: string
  track_status?: TrackStatus
  confirmed: boolean
  alert?: boolean
  pass_no?: number | null
  health_score: number | null
  location: Location
  parameters: Parameters | null
  faults: string[]
  primary_fault: string
  prediction: Prediction | null
  sensor_check: { ok: boolean; issues: string[]; flags?: string[]; held?: boolean }
  explanation: Explanation | null
}

export interface ExplanationMessage {
  type: 'explanation'
  sensor_id: string | null
  timestamp: number
  track_section: string
  defect_bin: number | null
  status: Status
  primary_fault: string
  explanation: Explanation | null
}

export interface Defect {
  track_section: string
  defect_bin: number
  flagged_passes: number[]
  worst_status: TrackStatus
  primary_fault: string
  last_status?: TrackStatus
  confirmed: boolean
  active: boolean
  current_pass?: number
  first_seen?: number
  last_seen?: number
  location: Location
}

export interface ForecastRisk {
  date: string; max_temp_c: number; rail_temp_c?: number; predicted_status: TrackStatus; buckling_risk: number
}

export interface SectionInfo {
  track_section: string
  status: TrackStatus | null
  health_score: number | null
  location: Location
  prediction: Prediction | null
  pass_no?: number
  open_defects?: number
  forecast_risk?: ForecastRisk | null
}

export interface SensorRow {
  sensor_id: string
  last_seen: number | null
  packets_per_min: number
  packets_total?: number
  errors_total?: number
  status: 'ok' | 'sensor_error' | null
  reason: string | null
  last_section?: string | null
}

export interface CatalogEntry {
  tools: string[]; techniques: string[]; steps: string[]; crew_size: number
  time_hours: Range; cost_inr: Range; speed_restriction_kmph: number; safety: string[]; reference: string
}
