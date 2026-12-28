import { Satellite as SatIcon, AlertTriangle, ShieldCheck, Activity } from 'lucide-react';
import { useLiveSatellites } from '@/hooks/useLiveSatellites';
import { liveSatellitesToSatellites, generateAnomalyEvents } from '@/data/generatedData';
import { motion } from 'framer-motion';
import { useMemo } from 'react';

const KPIWidgets = () => {
  const { data: livePositions } = useLiveSatellites();

  const { totalSats, activeAnomalies, criticalAlerts, liveCount } = useMemo(() => {
    const sats = liveSatellitesToSatellites(livePositions || []);
    const events = generateAnomalyEvents(sats);
    return {
      totalSats: sats.length,
      activeAnomalies: events.filter(a => !a.resolved).length,
      criticalAlerts: sats.filter(s => s.status === 'critical').length,
      liveCount: sats.length,
    };
  }, [livePositions]);

  const kpis = [
    { label: 'Total Satellites', value: totalSats, icon: SatIcon, color: 'text-primary', glow: 'glow-primary', bg: 'bg-primary/10' },
    { label: 'Active Anomalies', value: activeAnomalies, icon: AlertTriangle, color: 'text-warning', glow: 'glow-warning', bg: 'bg-warning/10' },
    { label: 'Critical Alerts', value: criticalAlerts, icon: Activity, color: 'text-destructive', glow: 'glow-danger', bg: 'bg-destructive/10' },
    { label: 'Live Tracking', value: liveCount, icon: ShieldCheck, color: 'text-success', glow: 'glow-accent', bg: 'bg-success/10' },
  ];

  return (
    <div className="grid grid-cols-4 divide-x divide-border/70 overflow-hidden rounded-lg border border-border bg-card/75 backdrop-blur-sm">
      {kpis.map((kpi, i) => (
        <motion.div
          key={kpi.label}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.04 }}
          className="flex min-w-0 items-center gap-2 px-2 py-2 sm:gap-3 sm:px-4"
        >
          <div className={`shrink-0 rounded p-1.5 ${kpi.bg}`}>
            <kpi.icon className={`h-3.5 w-3.5 ${kpi.color}`} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[8px] font-display tracking-wider text-muted-foreground sm:text-[9px]">
              {kpi.label}
            </div>
            <div className={`font-display text-base font-bold leading-tight sm:text-lg ${kpi.color}`}>
              {kpi.value}
            </div>
          </div>
        </motion.div>
      ))}
    </div>
  );
};

export default KPIWidgets;
