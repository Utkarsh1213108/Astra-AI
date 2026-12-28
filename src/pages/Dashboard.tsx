import DashboardLayout from '@/components/dashboard/DashboardLayout';
import GlobeVisualization from '@/components/dashboard/GlobeVisualization';
import KPIWidgets from '@/components/dashboard/KPIWidgets';
import FleetStatusList from '@/components/dashboard/FleetStatusList';
import AlertsFeed from '@/components/dashboard/AlertsFeed';

const Dashboard = () => {
  return (
    <DashboardLayout>
      <div className="space-y-3 p-3 sm:p-4">
        <KPIWidgets />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="h-[min(72vh,760px)] min-h-[420px] overflow-hidden rounded-lg border border-border bg-card md:col-span-8">
            <GlobeVisualization />
          </div>
          <div className="space-y-3 md:col-span-4">
            <FleetStatusList />
            <AlertsFeed />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default Dashboard;
