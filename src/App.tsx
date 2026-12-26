import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Car,
  Cloud,
  CloudRain,
  Download,
  Fuel,
  RotateCcw,
  Save,
  Settings,
  Sun,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GameEngine } from './engine/GameEngine';
import { Minimap } from './ui/Minimap';
import { PLAYABLE_PAINT_COLORS, VEHICLE_SPECS } from './vehicles/vehicleSpecs';
import {
  downloadSaveJson,
  loadFromLocalStorage,
  parseSaveJson,
} from './save/SaveManager';
import type {
  CameraMode,
  GraphicsPreset,
  HudSnapshot,
  PlayableCarId,
  TrafficDensity,
  TransmissionMode,
  WeatherOverride,
} from './types/game';

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  rpm: 850,
  maxRpm: 7200,
  gearLabel: 'D1',
  fuelPct: 88,
  odometerKm: 0,
  surface: 'asphalt',
  streetName: 'Jl. Balai Kota',
  weatherMode: 'hot',
  temperatureC: 35,
  timeOfDayHours: 13.5,
  cameraMode: 'chase',
  transmission: 'AT',
  playerX: -115,
  playerZ: 75,
  playerYaw: Math.PI,
  nearSPBU: null,
  isRefueling: false,
  landmarkBanner: null,
  discoveredStreetsCount: 1,
  discoveredLandmarksCount: 1,
  fps: 60,
  honking: false,
  npcCount: 0,
  npcs: [],
  trafficLightState: 'green',
  lastSaveTime: null,
};

export function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [menuOpen, setMenuOpen] = useState(false);

  const [selectedCar, setSelectedCar] = useState<PlayableCarId>('briyo');
  const [selectedColor, setSelectedColor] = useState('#f5b800');
  const [transmission, setTransmission] = useState<TransmissionMode>('AT');
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>('high');
  const [trafficDensity, setTrafficDensity] = useState<TrafficDensity>('normal');
  const [weatherOverride, setWeatherOverride] = useState<WeatherOverride>('auto');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  useEffect(() => {
    if (!mountRef.current) return;
    const saved = loadFromLocalStorage();
    if (saved) {
      setSelectedCar(saved.player.carId);
      setSelectedColor(saved.player.paintColor);
      setTransmission(saved.player.transmission);
      setGraphicsPreset(saved.settings.graphicsPreset);
      setTrafficDensity(saved.settings.trafficDensity);
      setWeatherOverride(saved.environment.weatherOverride);
      setSoundEnabled(saved.settings.soundEnabled);
    }

    const engine = new GameEngine(mountRef.current, (snap) => {
      setHud(snap);
    });
    engineRef.current = engine;

    engine
      .init(saved)
      .then(() => setLoading(false))
      .catch((err) => {
        console.error(err);
        setErrorMsg(String(err?.message || err));
        setLoading(false);
      });

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const flashToast = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 2200);
  };

  const handleSave = () => {
    if (engineRef.current?.saveNow()) {
      flashToast('Progres tersimpan ke browser!');
    }
  };

  const handleExport = () => {
    if (!engineRef.current) return;
    downloadSaveJson(engineRef.current.buildSaveData());
    flashToast('File save .json diunduh');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !engineRef.current) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseSaveJson(String(reader.result || ''));
      if (parsed) {
        engineRef.current?.applySaveData(parsed);
        setSelectedCar(parsed.player.carId);
        setSelectedColor(parsed.player.paintColor);
        setTransmission(parsed.player.transmission);
        setGraphicsPreset(parsed.settings.graphicsPreset);
        setTrafficDensity(parsed.settings.trafficDensity);
        setWeatherOverride(parsed.environment.weatherOverride);
        flashToast('Save berhasil dimuat!');
      } else {
        flashToast('Format file save tidak valid.');
      }
    };
    reader.readAsText(file);
  };

  const surfaceLabel =
    hud.surface === 'concrete' ? 'BETON' : hud.surface === 'gravel' ? 'KERIKIL' : 'ASPAL';
  const weatherLabel =
    hud.weatherMode === 'rain' ? 'Hujan Tropis' : hud.weatherMode === 'cloudy' ? 'Mendung Gerah' : 'Panas Terik';
  const clockStr = `${String(Math.floor(hud.timeOfDayHours)).padStart(2, '0')}:${String(
    Math.floor((hud.timeOfDayHours % 1) * 60)
  ).padStart(2, '0')}`;
  const rpmPct = Math.min(100, (hud.rpm / hud.maxRpm) * 100);
  const rpmColor = rpmPct > 84 ? '#ef4444' : rpmPct > 65 ? '#f59e0b' : '#22c55e';

  return (
    <div className="sim-root">
      <div ref={mountRef} className="sim-canvas" />

      {loading && (
        <div className="loading-screen">
          <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: 1 }}>YACS • MEDAN SIMULATOR</div>
          <div style={{ color: '#94a3b8', fontSize: 14 }}>
            Memuat peta Lapangan Merdeka (radius 2 km) + Rapier3D WASM + WebGL2 GPU...
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="loading-screen">
          <div style={{ color: '#f87171', fontSize: 18, fontWeight: 700 }}>Gagal memuat simulator</div>
          <div style={{ color: '#cbd5e1', fontSize: 13, maxWidth: 460, textAlign: 'center' }}>{errorMsg}</div>
        </div>
      )}

      {/* Top Left: Active Medan Street, Weather & Exploration */}
      {!loading && !errorMsg && (
        <>
          <div className="hud-top-left">
            <div className="hud-panel" style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 800, fontSize: 15 }}>{hud.streetName}</span>
                <span className={`badge surface-${hud.surface}`}>{surfaceLabel}</span>
              </div>
              <div style={{ display: 'flex', gap: 10, fontSize: 12, color: '#cbd5e1', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {hud.weatherMode === 'rain' ? (
                    <CloudRain size={14} color="#60a5fa" />
                  ) : hud.weatherMode === 'cloudy' ? (
                    <Cloud size={14} color="#cbd5e1" />
                  ) : (
                    <Sun size={14} color="#fbbf24" />
                  )}
                  {hud.temperatureC}°C • {weatherLabel}
                </span>
                <span>• {clockStr} WIB</span>
                <span>• {hud.fps} FPS</span>
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                {hud.discoveredStreetsCount} jalan dijelajahi • {hud.discoveredLandmarksCount} landmark • {hud.npcCount} NPC (Mobil & Motor)
              </div>
            </div>
          </div>

          {/* Landmark / Save Banner */}
          {(hud.landmarkBanner || saveToast) && (
            <div className="banner-center">
              {saveToast || `Memasuki: ${hud.landmarkBanner}`}
            </div>
          )}

          {/* SPBU Refuel Prompt */}
          {hud.nearSPBU && (
            <div className="banner-center" style={{ top: 72, borderColor: '#22c55e', color: '#bbf7d0' }}>
              <Fuel size={14} style={{ display: 'inline', marginRight: 6 }} />
              {hud.isRefueling
                ? `Mengisi BBM di ${hud.nearSPBU.name}... (${hud.fuelPct.toFixed(0)}%)`
                : `${hud.nearSPBU.name} — Berhenti & tahan [F] untuk isi BBM`}
            </div>
          )}

          {/* Top Right: Quick Actions */}
          <div className="hud-top-right">
            <button className="hud-btn" onClick={() => engineRef.current?.cycleCamera()}>
              <Camera size={15} /> {hud.cameraMode.toUpperCase()} [C]
            </button>
            <button
              className="hud-btn"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                engineRef.current?.setSoundEnabled(next);
              }}
              title="Suara"
            >
              {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
            <button className="hud-btn" onClick={handleSave} title="Simpan Cepat">
              <Save size={15} /> Simpan
            </button>
            <button className="hud-btn active" onClick={() => setMenuOpen(true)}>
              <Settings size={15} /> Garasi & Menu
            </button>
          </div>

          {/* Bottom Left: Real-time Medan GPS Minimap */}
          <div className="hud-bottom-left">
            <Minimap
              mapData={engineRef.current?.mapData || null}
              playerX={hud.playerX}
              playerZ={hud.playerZ}
              playerYaw={hud.playerYaw}
              npcs={hud.npcs}
            />
            <div style={{ fontSize: 11, color: '#cbd5e1', background: 'rgba(11,17,24,0.75)', padding: '3px 10px', borderRadius: 99 }}>
              WASD Jalan • Space Rem Tangan • H Klakson • Q/E Gigi MT • R Reset
            </div>
          </div>

          {/* Bottom Right: Speedometer, RPM, Gear, Fuel */}
          <div className="hud-panel hud-bottom-right">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <div>
                <div className="speed-val">{hud.speedKmh}</div>
                <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>KM/H</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 30, fontWeight: 800, color: '#fbbf24', lineHeight: 1 }}>
                  {hud.gearLabel}
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>{hud.transmission}</div>
              </div>
            </div>

            <div className="rpm-track">
              <div className="rpm-fill" style={{ width: `${rpmPct}%`, background: rpmColor }} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#cbd5e1' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Fuel size={13} color={hud.fuelPct < 20 ? '#ef4444' : '#22c55e'} />
                BBM {hud.fuelPct.toFixed(0)}%
              </span>
              <span>ODO {hud.odometerKm.toFixed(2)} km</span>
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
              {VEHICLE_SPECS[selectedCar].brand} {VEHICLE_SPECS[selectedCar].name} • {VEHICLE_SPECS[selectedCar].plate}
            </div>
          </div>
        </>
      )}

      {/* Garage, Settings & Save Drawer */}
      {menuOpen && (
        <div className="drawer-overlay" onClick={() => setMenuOpen(false)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 18, fontWeight: 800 }}>Garasi & Pengaturan Medan</div>
              <button className="hud-btn" onClick={() => setMenuOpen(false)}>
                <X size={16} />
              </button>
            </div>

            {/* Playable Cars (Parody only!) */}
            <div>
              <div className="section-title">Pilih Mobil (Playable)</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(['briyo', 'marchi'] as PlayableCarId[]).map((id) => {
                  const spec = VEHICLE_SPECS[id];
                  return (
                    <button
                      key={id}
                      className={`hud-btn ${selectedCar === id ? 'active' : ''}`}
                      style={{ flex: 1, flexDirection: 'column', alignItems: 'flex-start', padding: 10 }}
                      onClick={() => {
                        setSelectedCar(id);
                        engineRef.current?.setCar(id, selectedColor);
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 800 }}>
                        <Car size={15} /> {spec.brand} {spec.name}
                      </span>
                      <span style={{ fontSize: 11, opacity: 0.8 }}>{spec.plate}</span>
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 6 }}>
                {VEHICLE_SPECS[selectedCar].description}
              </div>
            </div>

            {/* Paint Color */}
            <div>
              <div className="section-title">Warna Cat</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {PLAYABLE_PAINT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    title={c.name}
                    onClick={() => {
                      setSelectedColor(c.hex);
                      engineRef.current?.setPaintColor(c.hex);
                    }}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: '50%',
                      background: c.hex,
                      border: selectedColor === c.hex ? '3px solid #fbbf24' : '2px solid rgba(255,255,255,0.25)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Transmission & Camera */}
            <div>
              <div className="section-title">Transmisi & Kamera</div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                {(['AT', 'MT'] as TransmissionMode[]).map((m) => (
                  <button
                    key={m}
                    className={`hud-btn ${transmission === m ? 'active' : ''}`}
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => {
                      setTransmission(m);
                      engineRef.current?.setTransmission(m);
                    }}
                  >
                    {m === 'AT' ? 'Matic (AT)' : 'Manual (MT Q/E)'}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['chase', 'hood', 'cockpit'] as CameraMode[]).map((cam) => (
                  <button
                    key={cam}
                    className={`hud-btn ${hud.cameraMode === cam ? 'active' : ''}`}
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => engineRef.current?.setCameraMode(cam)}
                  >
                    {cam}
                  </button>
                ))}
              </div>
            </div>

            {/* Graphics Preset */}
            <div>
              <div className="section-title">Preset Grafik (WebGL2 GPU)</div>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['low', 'medium', 'high', 'ultra'] as GraphicsPreset[]).map((p) => (
                  <button
                    key={p}
                    className={`hud-btn ${graphicsPreset === p ? 'active' : ''}`}
                    style={{ flex: 1, justifyContent: 'center', fontSize: 11, textTransform: 'uppercase' }}
                    onClick={() => {
                      setGraphicsPreset(p);
                      engineRef.current?.applyGraphicsPreset(p);
                    }}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* Weather & Traffic */}
            <div>
              <div className="section-title">Cuaca Medan (Auto = 80% Panas) & Kemacetan</div>
              <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                {(
                  [
                    ['auto', 'Auto 80%'],
                    ['hot', 'Panas'],
                    ['cloudy', 'Mendung'],
                    ['rain', 'Hujan'],
                  ] as [WeatherOverride, string][]
                ).map(([w, label]) => (
                  <button
                    key={w}
                    className={`hud-btn ${weatherOverride === w ? 'active' : ''}`}
                    style={{ flex: 1, justifyContent: 'center', fontSize: 12 }}
                    onClick={() => {
                      setWeatherOverride(w);
                      engineRef.current?.setWeatherOverride(w);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(
                  [
                    ['normal', 'Lalu Lintas Normal'],
                    ['rush_hour', 'Macet Jam Sibuk'],
                  ] as [TrafficDensity, string][]
                ).map(([d, label]) => (
                  <button
                    key={d}
                    className={`hud-btn ${trafficDensity === d ? 'active' : ''}`}
                    style={{ flex: 1, justifyContent: 'center', fontSize: 12 }}
                    onClick={() => {
                      setTrafficDensity(d);
                      engineRef.current?.setTrafficDensity(d);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Save / Load */}
            <div>
              <div className="section-title">Simpan / Muat Progres</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button className="hud-btn active" style={{ justifyContent: 'center' }} onClick={handleSave}>
                  <Save size={15} /> Simpan Progres Sekarang
                </button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="hud-btn" style={{ flex: 1, justifyContent: 'center' }} onClick={handleExport}>
                    <Download size={14} /> Export JSON
                  </button>
                  <button
                    className="hud-btn"
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} /> Import JSON
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    style={{ display: 'none' }}
                    onChange={handleImportFile}
                  />
                </div>
                <button
                  className="hud-btn"
                  style={{ justifyContent: 'center' }}
                  onClick={() => {
                    engineRef.current?.resetToMerdeka();
                    setMenuOpen(false);
                  }}
                >
                  <RotateCcw size={14} /> Kembali ke Lapangan Merdeka
                </button>
              </div>
              {hud.lastSaveTime && (
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 6 }}>
                  Terakhir disimpan: {hud.lastSaveTime}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
