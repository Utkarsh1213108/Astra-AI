import { useEffect, useMemo, useState } from 'react';
import DashboardLayout from '@/components/dashboard/DashboardLayout';
import { useLiveSatellites } from '@/hooks/useLiveSatellites';
import { liveSatellitesToSatellites, generateAnomalyEvents } from '@/data/generatedData';
import { motion } from 'framer-motion';
import { Download, Filter, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  appendIncidentWorkflowAction,
  buildIncidentCsv,
  getIncidentWorkflowHistory,
  getIncidentWorkflowStatus,
  loadIncidentWorkflowHistory,
  saveIncidentWorkflowHistory,
  type IncidentWorkflowStatus,
} from '@/lib/anomaly-triage';

const severityColors = {
  low: { bg: 'bg-muted', text: 'text-muted-foreground', border: 'border-muted' },
  medium: { bg: 'bg-warning/10', text: 'text-warning', border: 'border-warning/30' },
  high: { bg: 'bg-warning/20', text: 'text-warning', border: 'border-warning/50' },
  critical: { bg: 'bg-destructive/10', text: 'text-destructive', border: 'border-destructive/30' },
};

const workflowLabels: Record<IncidentWorkflowStatus, string> = {
  new: 'New',
  investigating: 'In progress',
  resolved: 'Resolved',
};

const workflowColors: Record<IncidentWorkflowStatus, string> = {
  new: 'border-warning/30 bg-warning/10 text-warning',
  investigating: 'border-primary/30 bg-primary/10 text-primary',
  resolved: 'border-success/30 bg-success/10 text-success',
};

const workflowActionLabels: Record<IncidentWorkflowStatus, string> = {
  new: 'Acknowledge',
  investigating: 'Mark resolved',
  resolved: 'Reopen',
};

const AnomalyEngine = () => {
  const { data: livePositions } = useLiveSatellites();
  const [filterSeverity, setFilterSeverity] = useState<string>('all');
  const [filterSatellite, setFilterSatellite] = useState<string>('all');
  const [filterWorkflow, setFilterWorkflow] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [workflowHistory, setWorkflowHistory] = useState(loadIncidentWorkflowHistory);

  const satellites = useMemo(() => liveSatellitesToSatellites(livePositions || []), [livePositions]);
  const anomalyEvents = useMemo(() => generateAnomalyEvents(satellites), [satellites]);

  useEffect(() => {
    saveIncidentWorkflowHistory(workflowHistory);
  }, [workflowHistory]);

  const workflowStatusFor = (eventId: string, generatedResolved: boolean) =>
    getIncidentWorkflowStatus(workflowHistory, eventId, generatedResolved ? 'resolved' : 'new');

  const workflowSummary = useMemo(() => {
    const counts: Record<IncidentWorkflowStatus, number> = { new: 0, investigating: 0, resolved: 0 };
    anomalyEvents.forEach((event) => {
      counts[workflowStatusFor(event.id, event.resolved)] += 1;
    });
    return counts;
  }, [anomalyEvents, workflowHistory]);

  const filtered = anomalyEvents.filter(e => {
    if (filterSeverity !== 'all' && e.severity !== filterSeverity) return false;
    if (filterSatellite !== 'all' && e.satelliteId !== filterSatellite) return false;
    if (filterWorkflow !== 'all' && workflowStatusFor(e.id, e.resolved) !== filterWorkflow) return false;
    if (searchTerm && !e.subsystem.toLowerCase().includes(searchTerm.toLowerCase()) && !e.sensor.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  }).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const handleWorkflowAction = (eventId: string, status: IncidentWorkflowStatus) => {
    setWorkflowHistory(current => appendIncidentWorkflowAction(current, eventId, status));
  };

  const exportIncidentQueue = () => {
    const csv = buildIncidentCsv(filtered.map((event) => ({
      timestamp: event.timestamp,
      satelliteName: event.satelliteName,
      noradId: event.satelliteId.replace(/^norad-/i, ''),
      subsystem: event.subsystem,
      sensor: event.sensor,
      anomalyScore: event.anomalyScore,
      severity: event.severity,
      status: workflowLabels[workflowStatusFor(event.id, event.resolved)],
      rootCause: event.rootCause,
      operatorActivity: getIncidentWorkflowHistory(workflowHistory, event.id)
        .map((action) => `${workflowLabels[action.status]} at ${action.changedAt}`)
        .join('; ') || 'No operator actions recorded',
    })));
    const file = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const downloadUrl = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `astra-incident-queue-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
  };

  return (
    <DashboardLayout>
      <div className="p-4 space-y-4">
        <div>
          <h1 className="font-display text-lg text-foreground">Anomaly Detection Engine</h1>
          <p className="text-xs text-muted-foreground">AI-powered anomaly identification with root cause analysis</p>
          <p className="mt-1 text-[10px] text-muted-foreground">Operator workflow is saved in this browser for this demo.</p>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="Incident workflow summary">
          {(['new', 'investigating', 'resolved'] as const).map((status) => (
            <div key={status} className="rounded-lg border border-border bg-card/80 px-3 py-2">
              <div className="font-display text-lg font-bold text-foreground">{workflowSummary[status]}</div>
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground">{workflowLabels[status]}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              placeholder="Search subsystem or sensor..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="pl-9 h-9 bg-card border-border text-sm"
            />
          </div>
          <Select value={filterSeverity} onValueChange={setFilterSeverity}>
            <SelectTrigger className="w-[140px] h-9 bg-card border-border text-xs">
              <Filter className="w-3 h-3 mr-1" />
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Severity</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterSatellite} onValueChange={setFilterSatellite}>
            <SelectTrigger className="w-[160px] h-9 bg-card border-border text-xs">
              <SelectValue placeholder="Satellite" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Satellites</SelectItem>
              {satellites.map(s => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterWorkflow} onValueChange={setFilterWorkflow}>
            <SelectTrigger className="w-[150px] h-9 bg-card border-border text-xs">
              <SelectValue placeholder="Workflow status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All workflows</SelectItem>
              <SelectItem value="new">New</SelectItem>
              <SelectItem value="investigating">In progress</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            className="h-9 gap-2 text-xs"
            aria-label={`Export ${filtered.length} incidents as CSV`}
            disabled={filtered.length === 0}
            onClick={exportIncidentQueue}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>

        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  {['Timestamp', 'Satellite', 'Subsystem', 'Sensor', 'Score', 'Severity', 'Status'].map(h => (
                    <th key={h} className="px-4 py-3 text-left font-display text-[10px] tracking-wider text-muted-foreground uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted-foreground">
                      No incidents match these filters. Clear a filter to review the full incident list.
                    </td>
                  </tr>
                ) : filtered.map((event, i) => {
                  const sc = severityColors[event.severity];
                  const isExpanded = expandedId === event.id;
                  const workflowStatus = workflowStatusFor(event.id, event.resolved);
                  const nextWorkflowStatus: IncidentWorkflowStatus =
                    workflowStatus === 'new' ? 'investigating' : workflowStatus === 'investigating' ? 'resolved' : 'new';
                  return (
                    <motion.tr
                      key={event.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: i * 0.03 }}
                      className="border-b border-border/50 hover:bg-secondary/30 cursor-pointer"
                      onClick={() => setExpandedId(isExpanded ? null : event.id)}
                      aria-expanded={isExpanded}
                    >
                      <td className="px-4 py-3 text-xs font-mono text-muted-foreground">
                        {new Date(event.timestamp).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-xs font-heading font-semibold text-foreground">{event.satelliteName}</td>
                      <td className="px-4 py-3 text-xs text-foreground">{event.subsystem}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{event.sensor}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-12 h-1.5 bg-secondary rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${event.anomalyScore >= 80 ? 'bg-destructive' : event.anomalyScore >= 50 ? 'bg-warning' : 'bg-primary'}`}
                              style={{ width: `${event.anomalyScore}%` }}
                            />
                          </div>
                          <span className={`text-xs font-display ${sc.text}`}>{event.anomalyScore}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-display text-[9px] tracking-wider uppercase px-2 py-0.5 rounded border ${sc.bg} ${sc.text} ${sc.border}`}>
                          {event.severity}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex min-w-[150px] flex-col items-start gap-1.5">
                          <span className={`rounded border px-2 py-0.5 font-display text-[9px] uppercase tracking-wider ${workflowColors[workflowStatus]}`}>
                            {workflowLabels[workflowStatus]}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[10px]"
                            aria-label={`${workflowActionLabels[workflowStatus]} for ${event.satelliteName}`}
                            onClick={(clickEvent) => {
                              clickEvent.stopPropagation();
                              handleWorkflowAction(event.id, nextWorkflowStatus);
                            }}
                          >
                            {workflowActionLabels[workflowStatus]}
                          </Button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {expandedId && (() => {
          const event = anomalyEvents.find(e => e.id === expandedId);
          if (!event) return null;
          return (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="bg-card border border-primary/20 rounded-lg p-5 glow-primary"
            >
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="font-display text-xs tracking-wider text-primary">ROOT CAUSE ANALYSIS</h3>
                  <span className="text-[10px] text-muted-foreground">{event.satelliteName} · {event.subsystem} · {event.sensor}</span>
                </div>
                <span className={`font-display text-[10px] ${severityColors[event.severity].text}`}>
                  Score: {event.anomalyScore}/100
                </span>
              </div>
              <div className="bg-secondary/30 border border-border rounded-lg p-4 mb-3">
                <p className="text-sm text-foreground leading-relaxed font-body">{event.rootCause}</p>
              </div>
              {event.actionTaken && (
                <div className="bg-success/5 border border-success/20 rounded-lg p-4">
                  <span className="font-display text-[10px] text-success tracking-wider">ACTION TAKEN</span>
                  <p className="text-sm text-foreground mt-1 font-body">{event.actionTaken}</p>
                </div>
              )}
              <div className="mt-3 rounded-lg border border-border bg-background/50 p-4">
                <h4 className="font-display text-[10px] tracking-wider text-primary">OPERATOR ACTIVITY</h4>
                {getIncidentWorkflowHistory(workflowHistory, event.id).length > 0 ? (
                  <ol className="mt-2 space-y-2">
                    {getIncidentWorkflowHistory(workflowHistory, event.id).slice().reverse().map((action, index) => (
                      <li key={`${action.changedAt}-${index}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-foreground">Status changed to {workflowLabels[action.status]}</span>
                        <time className="font-mono text-[10px] text-muted-foreground" dateTime={action.changedAt}>
                          {new Date(action.changedAt).toLocaleString()}
                        </time>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">No operator actions recorded yet. Acknowledge the incident to start tracking a response.</p>
                )}
              </div>
            </motion.div>
          );
        })()}
      </div>
    </DashboardLayout>
  );
};

export default AnomalyEngine;
