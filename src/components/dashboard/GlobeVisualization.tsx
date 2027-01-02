import { Component, useRef, useMemo, useState, useEffect } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Sphere, Html, useTexture, Stars } from '@react-three/drei';
import * as THREE from 'three';
import { useNavigate } from 'react-router-dom';
import { useLiveSatellites, useOrbitTrail, LiveSatellitePosition } from '@/hooks/useLiveSatellites';
import earthTexture from '@/assets/earth-texture.jpg';
import { X, Battery, Thermometer, Mountain, Brain, AlertTriangle, ExternalLink, Radio, Activity, Sparkles, TrendingUp, Satellite as SatelliteIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

class GlobeErrorBoundary extends Component<{
  children: ReactNode;
  onError: (error: Error, info: ErrorInfo) => void;
}, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError(error, info);
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

function supportsWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!context) return false;
    (context as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/* ───────────────────────── helpers ───────────────────────── */

function latLngToVec3(lat: number, lng: number, r: number): [number, number, number] {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  return [
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta),
  ];
}

function seeded(noradId: number, salt = 0) {
  let s = (noradId || 1) + salt * 7919;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

type HealthState = 'healthy' | 'warning' | 'critical' | 'predicted-failure';

interface SatTelemetry {
  status: HealthState;
  battery: number;        // %
  voltage: number;        // V
  tempInternal: number;   // °C
  tempExternal: number;   // °C
  altitude: number;       // km
  velocity: number;       // km/s
  signal: number;         // dBm
  aiRiskScore: number;    // 0-100
  rulDays: number;
  anomalies: { sensor: string; severity: HealthState; probability: number }[];
}

function computeTelemetry(pos: LiveSatellitePosition): SatTelemetry {
  const rng = seeded(pos.noradId);
  const aiRiskScore = Math.round(rng() * 100);
  let status: HealthState;
  if (aiRiskScore >= 85) status = 'predicted-failure';
  else if (aiRiskScore >= 65) status = 'critical';
  else if (aiRiskScore >= 40) status = 'warning';
  else status = 'healthy';

  const rulDays =
    status === 'predicted-failure' ? Math.round(5 + rng() * 25)
    : status === 'critical' ? Math.round(30 + rng() * 90)
    : status === 'warning' ? Math.round(180 + rng() * 365)
    : Math.round(700 + rng() * 1200);

  const battery = Math.round(
    status === 'predicted-failure' ? 18 + rng() * 15
    : status === 'critical' ? 35 + rng() * 20
    : status === 'warning' ? 55 + rng() * 20
    : 78 + rng() * 20
  );

  const sensorPool = ['Battery Cell', 'Reaction Wheel', 'Solar Panel', 'Thermal Loop', 'S-Band TX', 'Star Tracker', 'GPS Receiver'];
  const anomalyCount = status === 'healthy' ? 0 : status === 'warning' ? 1 : status === 'critical' ? 2 : 3;
  const anomalies = Array.from({ length: anomalyCount }, (_, i) => {
    const sev: HealthState = i === 0 && status === 'predicted-failure' ? 'predicted-failure'
      : i === 0 ? status
      : rng() > 0.5 ? 'warning' : 'critical';
    return {
      sensor: sensorPool[Math.floor(rng() * sensorPool.length)],
      severity: sev,
      probability: Math.round(50 + rng() * 50),
    };
  });

  return {
    status,
    battery,
    voltage: parseFloat((24 + rng() * 6).toFixed(2)),
    tempInternal: parseFloat((10 + rng() * 25).toFixed(1)),
    tempExternal: parseFloat((-50 + rng() * 100).toFixed(1)),
    altitude: pos.altitude || Math.round(400 + rng() * 600),
    velocity: pos.velocity || parseFloat((7.4 + rng() * 0.5).toFixed(2)),
    signal: parseFloat((-90 + rng() * 35).toFixed(1)),
    aiRiskScore,
    rulDays,
    anomalies,
  };
}

const statusColors: Record<HealthState, string> = {
  healthy: '#22c55e',
  warning: '#eab308',
  critical: '#ef4444',
  'predicted-failure': '#3b82f6',
};

const statusLabels: Record<HealthState, string> = {
  healthy: 'NOMINAL',
  warning: 'DEGRADED',
  critical: 'CRITICAL',
  'predicted-failure': 'FAILURE PREDICTED',
};

/* ───────────────────────── 3D scene parts ───────────────────────── */

// Subsolar longitude (very approx) — gives a believable day/night terminator.
function subsolarLng(): number {
  const now = new Date();
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  return 180 - utcHours * 15;
}
function subsolarLat(): number {
  // Seasonal declination approximation
  const d = (Date.UTC(new Date().getUTCFullYear(), 0, 0));
  const day = (Date.now() - d) / 86400000;
  return 23.44 * Math.sin(((360 / 365) * (day - 81)) * Math.PI / 180);
}

function Earth() {
  const groupRef = useRef<THREE.Group>(null);
  const texture = useTexture(earthTexture);

  useFrame(({ clock }) => {
    if (groupRef.current) groupRef.current.rotation.y = clock.getElapsedTime() * 0.035;
  });

  return (
    <group ref={groupRef}>
      <Sphere args={[2, 128, 128]}>
        <meshPhongMaterial
          map={texture}
          specular={new THREE.Color('#2a5a8a')}
          shininess={22}
          emissive={new THREE.Color('#ffffff')}
          emissiveMap={texture}
          emissiveIntensity={0.55}
        />
      </Sphere>
      <Sphere args={[2.085, 64, 64]}>
        <meshBasicMaterial color="#3b82f6" transparent opacity={0.12} side={THREE.BackSide} />
      </Sphere>
      <Sphere args={[2.16, 64, 64]}>
        <meshBasicMaterial color="#0ea5e9" transparent opacity={0.06} side={THREE.BackSide} />
      </Sphere>
    </group>
  );
}

function Sunlight() {
  // Position the Sun based on subsolar point so the day side lines up roughly with reality.
  const [x, y, z] = useMemo(() => latLngToVec3(subsolarLat(), subsolarLng(), 12), []);
  return (
    <>
      <directionalLight position={[x, y, z]} intensity={2.0} color="#fff4d6" castShadow={false} />
      <ambientLight intensity={0.65} color="#b8c8e0" />
      <pointLight position={[x * 1.4, y * 1.4, z * 1.4]} intensity={1.0} color="#ffd27a" distance={40} />
    </>
  );
}

function sampleOrbitPosition(points: THREE.Vector3[], progress: number, target: THREE.Vector3) {
  if (points.length === 0) return target;
  if (points.length === 1) return target.copy(points[0]);

  const normalizedProgress = ((progress % 1) + 1) % 1;
  const scaledProgress = normalizedProgress * (points.length - 1);
  const fromIndex = Math.floor(scaledProgress);
  const toIndex = Math.min(fromIndex + 1, points.length - 1);
  return target.lerpVectors(points[fromIndex], points[toIndex], scaledProgress - fromIndex);
}

function OrbitTrail({ noradId, color }: { noradId: number; color: string }) {
  const { data: trail } = useOrbitTrail(noradId);
  const leadRef = useRef<THREE.Mesh>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const tracerRef = useRef<THREE.Mesh>(null);

  const points = useMemo(() => {
    if (!trail || trail.length < 2) return [];
    return trail.map((point) => {
      const [x, y, z] = latLngToVec3(point.lat, point.lng, 2.32);
      return new THREE.Vector3(x, y, z);
    });
  }, [trail]);

  const lineObj = useMemo(() => {
    if (points.length < 2) return null;
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 });
    return new THREE.Line(geo, mat);
  }, [points, color]);

  useEffect(() => () => {
    lineObj?.geometry.dispose();
    if (lineObj) (lineObj.material as THREE.Material).dispose();
  }, [lineObj]);

  const phase = ((noradId % 997) / 997);
  useFrame(({ clock }) => {
    if (points.length < 2) return;

    const elapsed = clock.getElapsedTime();
    const progress = (elapsed * 0.045 + phase) % 1;
    const leadPosition = new THREE.Vector3();
    const tracerPosition = new THREE.Vector3();
    sampleOrbitPosition(points, progress, leadPosition);
    sampleOrbitPosition(points, progress - 0.035, tracerPosition);

    if (leadRef.current) {
      leadRef.current.position.copy(leadPosition);
      leadRef.current.scale.setScalar(1 + Math.sin(elapsed * 3 + phase * Math.PI * 2) * 0.18);
    }
    if (glowRef.current) {
      glowRef.current.position.copy(leadPosition);
      glowRef.current.scale.setScalar(1 + Math.sin(elapsed * 2.4 + phase * Math.PI * 2) * 0.14);
    }
    if (tracerRef.current) tracerRef.current.position.copy(tracerPosition);

    if (lineObj) {
      const material = lineObj.material as THREE.LineBasicMaterial;
      material.opacity = 0.3 + (Math.sin(elapsed * 0.9 + phase * Math.PI * 2) + 1) * 0.1;
    }
  });

  if (!lineObj) return null;
  return (
    <>
      <primitive object={lineObj} />
      <mesh ref={glowRef} position={points[0].toArray()}>
        <sphereGeometry args={[0.105, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <mesh ref={leadRef} position={points[0].toArray()}>
        <sphereGeometry args={[0.052, 16, 16]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh ref={tracerRef} position={points[0].toArray()}>
        <sphereGeometry args={[0.028, 12, 12]} />
        <meshBasicMaterial color={color} transparent opacity={0.72} toneMapped={false} />
      </mesh>
    </>
  );
}

function SatelliteMarker({
  pos, telemetry, onSelect, isSelected,
}: {
  pos: LiveSatellitePosition;
  telemetry: SatTelemetry;
  onSelect: () => void;
  isSelected: boolean;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);

  const position = useMemo(() => latLngToVec3(pos.lat, pos.lng, 2.32), [pos.lat, pos.lng]);
  const color = statusColors[telemetry.status];

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (meshRef.current) {
      meshRef.current.rotation.y = t * 1.6;
      meshRef.current.rotation.x = t * 0.9;
    }
    if (ringRef.current) {
      const pulse = 1 + Math.sin(t * 3) * 0.4;
      ringRef.current.scale.setScalar(pulse);
      const m = ringRef.current.material as THREE.MeshBasicMaterial;
      m.opacity = 0.55 - Math.sin(t * 3) * 0.3;
    }
  });

  return (
    <group position={position}>
      <mesh
        onClick={(e) => { e.stopPropagation(); onSelect(); }}
        onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; setHovered(true); }}
        onPointerOut={() => { document.body.style.cursor = 'default'; setHovered(false); }}
      >
        <sphereGeometry args={[0.1, 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* soft outer glow */}
      <mesh>
        <sphereGeometry args={[0.14, 24, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.18} depthWrite={false} />
      </mesh>
      {/* inner bright core */}
      <mesh>
        <sphereGeometry args={[0.075, 24, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <mesh ref={meshRef}>
        <octahedronGeometry args={[0.09, 0]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={2.2} toneMapped={false} />
      </mesh>

      <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.13, 0.18, 48]} />
        <meshBasicMaterial color={color} transparent opacity={0.55} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>

      {isSelected && (
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.22, 0.25, 64]} />
          <meshBasicMaterial color="#0ea5e9" transparent opacity={0.95} side={THREE.DoubleSide} />
        </mesh>
      )}

      {hovered && (
        <Html distanceFactor={6} style={{ pointerEvents: 'none' }} position={[0, 0.28, 0]} center>
          <div className="bg-card/95 border rounded-md px-2.5 py-1.5 whitespace-nowrap backdrop-blur-md shadow-xl animate-fade-in"
               style={{ borderColor: color, boxShadow: `0 0 12px ${color}55` }}>
            <div className="font-display text-[11px] text-foreground leading-tight">{pos.name}</div>
            <div className="flex items-center gap-1.5 mt-1">
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }} />
              <span className="text-[9px] font-display uppercase tracking-wider" style={{ color }}>{statusLabels[telemetry.status]}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-1.5 text-[9px] font-mono">
              <div><div className="text-muted-foreground">HEALTH</div><div className="text-foreground">{100 - telemetry.aiRiskScore}</div></div>
              <div><div className="text-muted-foreground">RISK</div><div style={{ color }}>{telemetry.aiRiskScore}</div></div>
              <div><div className="text-muted-foreground">ALT</div><div className="text-foreground">{Math.round(telemetry.altitude)}km</div></div>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

/* AI risk heatmap — dim color-coded halos on the Earth surface beneath each sat */
function RiskHeatmap({ entries }: { entries: { lat: number; lng: number; color: string; intensity: number }[] }) {
  return (
    <group>
      {entries.map((e, i) => {
        const [x, y, z] = latLngToVec3(e.lat, e.lng, 2.012);
        const normal = new THREE.Vector3(x, y, z).normalize();
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        return (
          <mesh key={i} position={[x, y, z]} quaternion={quat}>
            <circleGeometry args={[0.18 + e.intensity * 0.2, 24]} />
            <meshBasicMaterial
              color={e.color}
              transparent
              opacity={0.12 + e.intensity * 0.35}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/* Debris belt — deterministic scatter ring around Earth */
function DebrisField() {
  const points = useMemo(() => {
    const arr: THREE.Vector3[] = [];
    let s = 12345;
    const r = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    for (let i = 0; i < 220; i++) {
      const lat = (r() - 0.5) * 160;
      const lng = r() * 360 - 180;
      const radius = 2.45 + r() * 0.55;
      const [x, y, z] = latLngToVec3(lat, lng, radius);
      arr.push(new THREE.Vector3(x, y, z));
    }
    return arr;
  }, []);

  const geom = useMemo(() => new THREE.BufferGeometry().setFromPoints(points), [points]);
  const groupRef = useRef<THREE.Points>(null);
  useFrame(({ clock }) => {
    if (groupRef.current) groupRef.current.rotation.y = clock.getElapsedTime() * 0.02;
  });
  return (
    <points ref={groupRef} geometry={geom}>
      <pointsMaterial color="#94a3b8" size={0.025} transparent opacity={0.55} sizeAttenuation />
    </points>
  );
}

function SceneContent({
  selectedId, setSelectedId,
}: {
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
}) {
  const { data: livePositions } = useLiveSatellites();

  const enriched = useMemo(() => {
    return (livePositions || []).slice(0, 10).map(pos => {
      const telemetry = computeTelemetry(pos);
      return { pos, telemetry, id: `norad-${pos.noradId}` };
    });
  }, [livePositions]);

  return (
    <>
      <Sunlight />
      <Stars radius={60} depth={40} count={2500} factor={3} saturation={0} fade speed={0.3} />
      <Earth />
      {enriched.map(e => (
        <OrbitTrail
          key={`trail-${e.pos.noradId}`}
          noradId={e.pos.noradId}
          color={statusColors[e.telemetry.status]}
        />
      ))}
      {enriched.map(e => (
        <SatelliteMarker
          key={e.id}
          pos={e.pos}
          telemetry={e.telemetry}
          onSelect={() => setSelectedId(e.id)}
          isSelected={selectedId === e.id}
        />
      ))}
      <OrbitControls enableZoom enablePan={false} autoRotate autoRotateSpeed={0.25} minDistance={4.5} maxDistance={9} target={[0.3, 0, 0]} />
    </>
  );
}

/* ───────────────────────── Overlay panels (HTML/2D) ───────────────────────── */

function HealthBar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-1 rounded-full bg-muted/40 overflow-hidden">
      <div className="h-full transition-all" style={{ width: `${Math.min(100, value)}%`, backgroundColor: color }} />
    </div>
  );
}

function TelemetryPanel({
  entry, onClose,
}: {
  entry: { pos: LiveSatellitePosition; telemetry: SatTelemetry; id: string };
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { pos, telemetry, id } = entry;
  const c = statusColors[telemetry.status];

  return (
    <div className="absolute top-2 right-2 bottom-2 w-[290px] bg-card/95 border border-border rounded-lg backdrop-blur-md shadow-2xl shadow-primary/10 overflow-hidden flex flex-col animate-fade-in">
      <div className="flex items-start justify-between p-3 border-b border-border/60" style={{ background: `linear-gradient(90deg, ${c}22, transparent)` }}>
        <div>
          <div className="text-[9px] font-display tracking-widest text-muted-foreground">TELEMETRY · LIVE</div>
          <div className="font-display text-sm text-foreground mt-0.5 leading-tight">{pos.name}</div>
          <div className="flex items-center gap-1.5 mt-1">
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: c }} />
            <span className="text-[9px] font-display tracking-wider" style={{ color: c }}>{statusLabels[telemetry.status]}</span>
            <span className="text-[9px] font-display text-muted-foreground">· NORAD {pos.noradId}</span>
          </div>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 space-y-3 overflow-y-auto flex-1">
        {/* AI Risk */}
        <div className="rounded-md border border-border/60 bg-muted/20 p-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-1.5">
              <Brain className="w-3 h-3 text-primary" />
              <span className="text-[10px] font-display tracking-wider text-muted-foreground">AI RISK SCORE</span>
            </div>
            <span className="font-display text-lg leading-none" style={{ color: c }}>{telemetry.aiRiskScore}</span>
          </div>
          <HealthBar value={telemetry.aiRiskScore} color={c} />
          <div className="text-[9px] text-muted-foreground mt-1.5 font-mono">
            RUL ≈ {telemetry.rulDays}d · confidence {Math.min(95, 60 + telemetry.aiRiskScore / 4).toFixed(0)}%
          </div>
        </div>

        {/* Metric grid */}
        <div className="grid grid-cols-2 gap-2">
          <MetricTile icon={<Battery className="w-3 h-3" />} label="BATTERY" value={`${telemetry.battery}%`} sub={`${telemetry.voltage} V`} color={telemetry.battery < 30 ? '#ef4444' : telemetry.battery < 60 ? '#eab308' : '#22c55e'} />
          <MetricTile icon={<Thermometer className="w-3 h-3" />} label="TEMP INT" value={`${telemetry.tempInternal}°C`} sub={`ext ${telemetry.tempExternal}°C`} color="#06b6d4" />
          <MetricTile icon={<Mountain className="w-3 h-3" />} label="ALTITUDE" value={`${Math.round(telemetry.altitude)} km`} sub={`${telemetry.velocity} km/s`} color="#a855f7" />
          <MetricTile icon={<Radio className="w-3 h-3" />} label="SIGNAL" value={`${telemetry.signal} dBm`} sub={pos.category?.toUpperCase() || 'SAT'} color="#0ea5e9" />
        </div>

        {/* Anomaly predictions */}
        <div>
          <div className="flex items-center gap-1.5 mb-1.5">
            <AlertTriangle className="w-3 h-3 text-amber-500" />
            <span className="text-[10px] font-display tracking-wider text-muted-foreground">ANOMALY PREDICTIONS</span>
          </div>
          {telemetry.anomalies.length === 0 ? (
            <div className="text-[10px] text-muted-foreground font-mono italic p-2 rounded border border-border/40 bg-muted/10">
              No anomalies forecast. All subsystems nominal.
            </div>
          ) : (
            <div className="space-y-1">
              {telemetry.anomalies.map((a, i) => (
                <div key={i} className="flex items-center justify-between gap-2 p-1.5 rounded border border-border/40 bg-muted/10">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: statusColors[a.severity] }} />
                    <span className="text-[10px] font-mono text-foreground truncate">{a.sensor}</span>
                  </div>
                  <span className="text-[10px] font-display tracking-wider" style={{ color: statusColors[a.severity] }}>{a.probability}%</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <Button
          size="sm"
          variant="outline"
          className="w-full h-7 text-[10px] font-display tracking-wider"
          onClick={() => navigate(`/satellite/${id}`)}
        >
          OPEN FULL TELEMETRY <ExternalLink className="w-3 h-3 ml-1.5" />
        </Button>
      </div>
    </div>
  );
}

function MetricTile({ icon, label, value, sub, color }: { icon: React.ReactNode; label: string; value: string; sub: string; color: string }) {
  return (
    <div className="rounded-md border border-border/60 bg-muted/20 p-2">
      <div className="flex items-center gap-1 text-muted-foreground" style={{ color }}>
        {icon}
        <span className="text-[9px] font-display tracking-wider">{label}</span>
      </div>
      <div className="font-display text-sm text-foreground mt-1 leading-none">{value}</div>
      <div className="text-[9px] font-mono text-muted-foreground mt-0.5">{sub}</div>
    </div>
  );
}

/* ───────────────────────── Top-level component ───────────────────────── */

const LegendPill = ({ color, label }: { color: string; label: string }) => (
  <div className="flex items-center gap-1.5">
    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }} />
    <span className="text-[8px] font-display tracking-wider text-muted-foreground">{label}</span>
  </div>
);

function SatelliteListFallback({
  entries,
  onSelect,
}: {
  entries: { pos: LiveSatellitePosition; telemetry: SatTelemetry; id: string }[];
  onSelect: (id: string) => void;
}) {
  return (
    <div className="absolute inset-0 z-0 bg-[#020617]">
      <div className="absolute top-12 bottom-[72px] left-2 right-2 sm:right-[244px] rounded-lg border border-border/70 bg-card/70 backdrop-blur-sm flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-border/60">
          <div className="flex items-center gap-2 min-w-0">
            <SatelliteIcon className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="font-display text-[9px] tracking-[0.16em] text-primary">SATELLITE TRACKING · LIST VIEW</span>
          </div>
          <span className="font-mono text-[9px] text-muted-foreground shrink-0">{entries.length} TRACKED</span>
        </div>
        <div className="overflow-y-auto divide-y divide-border/50">
          {entries.length === 0 ? (
            <div className="p-4 text-xs text-muted-foreground">Satellite positions are temporarily unavailable.</div>
          ) : entries.map(({ pos, telemetry, id }) => {
            const color = statusColors[telemetry.status];
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelect(id)}
                className="w-full px-3 py-2.5 text-left hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/70 transition-colors"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }} />
                    <span className="font-heading text-xs font-semibold text-foreground truncate">{pos.name}</span>
                  </div>
                  <span className="font-display text-[9px] tracking-wider shrink-0" style={{ color }}>{statusLabels[telemetry.status]}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-1.5 pl-4 font-mono text-[9px] text-muted-foreground">
                  <span>NORAD {pos.noradId}</span>
                  <span>ALT {Math.round(telemetry.altitude)} km</span>
                  <span>RISK {telemetry.aiRiskScore}/100</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const GlobeVisualization = () => {
  const { data: livePositions } = useLiveSatellites();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [webglAvailable, setWebglAvailable] = useState<boolean | null>(null);
  const [rendererFailed, setRendererFailed] = useState(false);

  useEffect(() => {
    const available = supportsWebGL();
    setWebglAvailable(available);
    if (!available) console.warn('WebGL is unavailable; using the satellite list view for the orbital map.');
  }, []);

  const enriched = useMemo(() => (livePositions || []).slice(0, 10).map(pos => ({
    pos, telemetry: computeTelemetry(pos), id: `norad-${pos.noradId}`,
  })), [livePositions]);

  const selectedEntry = useMemo(
    () => enriched.find(e => e.id === selectedId) || null,
    [enriched, selectedId],
  );

  const fleet = useMemo(() => {
    const counts: Record<HealthState, number> = { healthy: 0, warning: 0, critical: 0, 'predicted-failure': 0 };
    let totalRisk = 0;
    enriched.forEach(e => { counts[e.telemetry.status]++; totalRisk += e.telemetry.aiRiskScore; });
    const total = enriched.length;
    const avgRisk = total ? Math.round(totalRisk / total) : 0;
    const fleetHealth = total ? Math.round(((counts.healthy + counts.warning * 0.6) / total) * 100) : 0;
    const activeAnomalies = enriched.reduce((sum, e) => sum + e.telemetry.anomalies.length, 0);
    const topFailures = [...enriched]
      .sort((a, b) => b.telemetry.aiRiskScore - a.telemetry.aiRiskScore)
      .slice(0, 3);
    return { counts, total, avgRisk, fleetHealth, activeAnomalies, topFailures };
  }, [enriched]);

  const usingFallback = webglAvailable === false || rendererFailed;

  return (
    <div className="w-full h-full relative bg-[#020617]">
      {webglAvailable === null && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#020617]">
          <div className="font-display text-[10px] tracking-[0.18em] text-muted-foreground">INITIALIZING ORBITAL VIEW</div>
        </div>
      )}
      {webglAvailable && !rendererFailed && (
        <GlobeErrorBoundary
          onError={(error, info) => {
            console.error('Orbital globe renderer failed; switching to satellite list view.', error, info.componentStack);
            setRendererFailed(true);
          }}
        >
          <Canvas
            camera={{ position: [1.3, 0.25, 6.7], fov: 40 }}
            gl={{ antialias: true, alpha: false }}
            dpr={[1, 2]}
            onCreated={({ gl }) => {
              gl.domElement.addEventListener('webglcontextlost', (event) => {
                event.preventDefault();
                console.error('Orbital globe WebGL context was lost; switching to satellite list view.');
                setRendererFailed(true);
              }, { once: true });
            }}
          >
            <color attach="background" args={['#020617']} />
            <SceneContent selectedId={selectedId} setSelectedId={setSelectedId} />
          </Canvas>
        </GlobeErrorBoundary>
      )}
      {usingFallback && <SatelliteListFallback entries={enriched} onSelect={setSelectedId} />}

      {/* Top-left: compact header */}
      <div className="absolute top-2 left-2 bg-card/85 backdrop-blur-md border border-border rounded-lg px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          <span className="font-display text-[10px] tracking-[0.2em] text-primary">{usingFallback ? 'ORBITAL TRACKING · LIST MODE' : 'DIGITAL TWIN · LIVE'}</span>
        </div>
        <div className="text-[8px] font-mono text-muted-foreground mt-0.5">
          {fleet.total} TRACKED · {new Date().toUTCString().slice(17, 25)} UTC
        </div>
      </div>

      {/* Bottom-left: compact legend */}
      <div className="absolute bottom-2 left-2 bg-card/85 backdrop-blur-md border border-border rounded-lg px-2.5 py-1.5 flex flex-col gap-0.5">
        <LegendPill color={statusColors.healthy} label={`NOMINAL ${fleet.counts.healthy}`} />
        <LegendPill color={statusColors.warning} label={`DEGRADED ${fleet.counts.warning}`} />
        <LegendPill color={statusColors.critical} label={`CRITICAL ${fleet.counts.critical}`} />
        <LegendPill color={statusColors['predicted-failure']} label={`PREDICTED ${fleet.counts['predicted-failure']}`} />
      </div>

      {/* Right-side AI Insights panel (hidden when telemetry panel is open) */}
      {!selectedEntry && (
        <div className={`absolute top-2 right-2 bottom-2 w-[230px] bg-card/90 backdrop-blur-md border border-border rounded-lg shadow-2xl shadow-primary/10 flex flex-col overflow-hidden animate-fade-in ${usingFallback ? 'max-sm:hidden' : ''}`}>
          <div className="px-3 py-2 border-b border-border/60 bg-gradient-to-r from-primary/15 to-transparent">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-primary" />
              <span className="font-display text-[10px] tracking-[0.2em] text-primary">AI INSIGHTS</span>
            </div>
          </div>

          <div className="p-3 space-y-3 overflow-y-auto flex-1">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border/60 bg-muted/20 p-2">
                <div className="text-[8px] font-display tracking-wider text-muted-foreground">FLEET HEALTH</div>
                <div className="font-display text-xl leading-none mt-1" style={{ color: fleet.fleetHealth > 70 ? '#22c55e' : fleet.fleetHealth > 40 ? '#eab308' : '#ef4444' }}>
                  {fleet.fleetHealth}<span className="text-[10px] text-muted-foreground">%</span>
                </div>
                <div className="mt-1.5"><HealthBar value={fleet.fleetHealth} color={fleet.fleetHealth > 70 ? '#22c55e' : fleet.fleetHealth > 40 ? '#eab308' : '#ef4444'} /></div>
              </div>
              <div className="rounded-md border border-border/60 bg-muted/20 p-2">
                <div className="text-[8px] font-display tracking-wider text-muted-foreground">AVG RISK</div>
                <div className="font-display text-xl leading-none mt-1" style={{ color: fleet.avgRisk > 65 ? '#ef4444' : fleet.avgRisk > 40 ? '#eab308' : '#22c55e' }}>
                  {fleet.avgRisk}<span className="text-[10px] text-muted-foreground">/100</span>
                </div>
                <div className="mt-1.5"><HealthBar value={fleet.avgRisk} color={fleet.avgRisk > 65 ? '#ef4444' : fleet.avgRisk > 40 ? '#eab308' : '#22c55e'} /></div>
              </div>
            </div>

            <div className="rounded-md border border-border/60 bg-muted/20 p-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="w-3 h-3 text-amber-500" />
                <span className="text-[9px] font-display tracking-wider text-muted-foreground">ACTIVE ANOMALIES</span>
              </div>
              <span className="font-display text-base leading-none text-amber-400">{fleet.activeAnomalies}</span>
            </div>

            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <TrendingUp className="w-3 h-3 text-primary" />
                <span className="text-[9px] font-display tracking-wider text-muted-foreground">TOP 3 PREDICTED FAILURES</span>
              </div>
              <div className="space-y-1.5">
                {fleet.topFailures.map(e => {
                  const c = statusColors[e.telemetry.status];
                  return (
                    <button
                      key={e.id}
                      onClick={() => setSelectedId(e.id)}
                      className="w-full text-left rounded-md border border-border/60 bg-muted/10 hover:bg-muted/30 transition-colors p-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: c, boxShadow: `0 0 6px ${c}` }} />
                          <span className="font-display text-[10px] text-foreground truncate">{e.pos.name}</span>
                        </div>
                        <span className="font-display text-[11px]" style={{ color: c }}>{e.telemetry.aiRiskScore}</span>
                      </div>
                      <div className="mt-1"><HealthBar value={e.telemetry.aiRiskScore} color={c} /></div>
                      <div className="text-[8px] font-mono text-muted-foreground mt-1">
                        RUL ≈ {e.telemetry.rulDays}d · {statusLabels[e.telemetry.status]}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex h-1.5 rounded-full overflow-hidden bg-muted/30">
              {(['healthy', 'warning', 'critical', 'predicted-failure'] as HealthState[]).map(s => {
                const pct = fleet.total ? (fleet.counts[s] / fleet.total) * 100 : 0;
                return <div key={s} style={{ width: `${pct}%`, backgroundColor: statusColors[s] }} />;
              })}
            </div>
          </div>
        </div>
      )}

      {/* Telemetry panel */}
      {selectedEntry && (
        <TelemetryPanel entry={selectedEntry} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
};

export default GlobeVisualization;
