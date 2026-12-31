import { describe, expect, it } from 'vitest';
import {
  appendIncidentWorkflowAction,
  buildIncidentCsv,
  getIncidentWorkflowHistory,
  getIncidentWorkflowStatus,
  parseIncidentWorkflowHistory,
} from '@/lib/anomaly-triage';

describe('incident workflow', () => {
  it('uses the generated status until an operator records a newer status', () => {
    const history = appendIncidentWorkflowAction([], 'event-1', 'investigating', '2026-12-30T15:00:00.000Z');
    expect(getIncidentWorkflowStatus(history, 'event-1', 'new')).toBe('investigating');
    expect(getIncidentWorkflowStatus(history, 'event-2', 'resolved')).toBe('resolved');
  });

  it('keeps an ordered per-incident activity history', () => {
    const first = appendIncidentWorkflowAction([], 'event-1', 'investigating', '2026-12-30T15:00:00.000Z');
    const history = appendIncidentWorkflowAction(first, 'event-1', 'resolved', '2026-12-30T15:05:00.000Z');
    expect(getIncidentWorkflowHistory(history, 'event-1').map((action) => action.status)).toEqual(['investigating', 'resolved']);
    expect(getIncidentWorkflowStatus(history, 'event-1', 'new')).toBe('resolved');
  });

  it('ignores malformed saved actions without discarding valid history', () => {
    const raw = JSON.stringify([
      { eventId: 'event-1', status: 'new', changedAt: '2026-12-30T15:00:00.000Z' },
      { eventId: 'event-2', status: 'broken', changedAt: 'invalid' },
    ]);
    expect(parseIncidentWorkflowHistory(raw)).toEqual([
      { eventId: 'event-1', status: 'new', changedAt: '2026-12-30T15:00:00.000Z' },
    ]);
    expect(parseIncidentWorkflowHistory('{')).toEqual([]);
  });

  it('exports quoted incident data and neutralizes spreadsheet formulas', () => {
    const csv = buildIncidentCsv([{
      timestamp: '2026-12-30T15:00:00.000Z',
      satelliteName: 'Astra, Demo',
      noradId: '12345',
      subsystem: 'Power System',
      sensor: 'Battery Voltage',
      anomalyScore: 82,
      severity: 'critical',
      status: 'In progress',
      rootCause: '=HYPERLINK("https://example.test")',
      operatorActivity: 'In progress at 2026-12-30T15:00:00.000Z',
    }]);

    expect(csv).toContain('"Astra, Demo"');
    expect(csv).toContain('"\'=HYPERLINK(""https://example.test"")"');
    expect(csv.split('\r\n')).toHaveLength(2);
  });
});