export type IncidentWorkflowStatus = 'new' | 'investigating' | 'resolved';

export interface IncidentWorkflowAction {
  eventId: string;
  status: IncidentWorkflowStatus;
  changedAt: string;
}

export interface IncidentExportRecord {
  timestamp: string;
  satelliteName: string;
  noradId: string;
  subsystem: string;
  sensor: string;
  anomalyScore: number;
  severity: string;
  status: string;
  rootCause: string;
  operatorActivity: string;
}

export const INCIDENT_WORKFLOW_STORAGE_KEY = 'astra:incident-workflow:v1';
const VALID_STATUSES: IncidentWorkflowStatus[] = ['new', 'investigating', 'resolved'];
const MAX_SAVED_ACTIONS = 1000;

function csvCell(value: string | number): string {
  const text = String(value);
  const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

export function buildIncidentCsv(records: IncidentExportRecord[]): string {
  const headers = [
    'Timestamp (UTC)', 'Satellite', 'NORAD ID', 'Subsystem', 'Sensor',
    'Anomaly Score', 'Severity', 'Workflow Status', 'Root Cause', 'Operator Activity',
  ];
  const rows = records.map((record) => [
    record.timestamp,
    record.satelliteName,
    record.noradId,
    record.subsystem,
    record.sensor,
    record.anomalyScore,
    record.severity,
    record.status,
    record.rootCause,
    record.operatorActivity,
  ]);

  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

function isWorkflowStatus(value: unknown): value is IncidentWorkflowStatus {
  return typeof value === 'string' && VALID_STATUSES.includes(value as IncidentWorkflowStatus);
}

export function parseIncidentWorkflowHistory(raw: string | null): IncidentWorkflowAction[] {
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.flatMap((item): IncidentWorkflowAction[] => {
      if (!item || typeof item !== 'object') return [];
      const action = item as Record<string, unknown>;
      if (
        typeof action.eventId !== 'string' ||
        action.eventId.length === 0 ||
        !isWorkflowStatus(action.status) ||
        typeof action.changedAt !== 'string'
      ) return [];

      return [{ eventId: action.eventId, status: action.status, changedAt: action.changedAt }];
    });
  } catch {
    return [];
  }
}

export function loadIncidentWorkflowHistory(): IncidentWorkflowAction[] {
  try {
    if (typeof window === 'undefined') return [];
    return parseIncidentWorkflowHistory(window.localStorage.getItem(INCIDENT_WORKFLOW_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveIncidentWorkflowHistory(actions: IncidentWorkflowAction[]): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(INCIDENT_WORKFLOW_STORAGE_KEY, JSON.stringify(actions.slice(-MAX_SAVED_ACTIONS)));
    }
  } catch {
    // Keep the dashboard usable when browser storage is unavailable or full.
  }
}

export function appendIncidentWorkflowAction(
  history: IncidentWorkflowAction[],
  eventId: string,
  status: IncidentWorkflowStatus,
  changedAt = new Date().toISOString(),
): IncidentWorkflowAction[] {
  return [...history, { eventId, status, changedAt }].slice(-MAX_SAVED_ACTIONS);
}

export function getIncidentWorkflowStatus(
  history: IncidentWorkflowAction[],
  eventId: string,
  fallback: IncidentWorkflowStatus,
): IncidentWorkflowStatus {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].eventId === eventId) return history[index].status;
  }
  return fallback;
}

export function getIncidentWorkflowHistory(
  history: IncidentWorkflowAction[],
  eventId: string,
): IncidentWorkflowAction[] {
  return history.filter((action) => action.eventId === eventId);
}