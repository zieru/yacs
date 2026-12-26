import React, { useEffect, useRef } from 'react';
import type { MedanMapData, NearbyNPC } from '../types/game';

interface MinimapProps {
  mapData: MedanMapData | null;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  npcs: NearbyNPC[];
}

export const Minimap: React.FC<MinimapProps> = ({ mapData, playerX, playerZ, playerYaw, npcs }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mapData) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 180;
    const half = size / 2;
    const scale = 0.24; // pixels per meter (~375m radius shown)

    ctx.clearRect(0, 0, size, size);

    // Background circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = 'rgba(15, 23, 30, 0.88)';
    ctx.fillRect(0, 0, size, size);

    const toMap = (wx: number, wz: number): [number, number] => [
      half + (wx - playerX) * scale,
      half + (wz - playerZ) * scale,
    ];

    // Draw parks (Lapangan Merdeka green)
    ctx.fillStyle = 'rgba(52, 128, 62, 0.55)';
    for (const p of mapData.parks) {
      const [px, pz] = toMap(p.x - p.w / 2, p.z - p.d / 2);
      ctx.fillRect(px, pz, p.w * scale, p.d * scale);
    }

    // Draw Medan roads color-coded by surface (Aspal / Beton / Kerikil)
    for (const r of mapData.roads) {
      ctx.beginPath();
      ctx.lineWidth = Math.max(1.5, r.width * scale * 0.9);
      ctx.strokeStyle =
        r.surface === 'concrete'
          ? '#cbd5e1'
          : r.surface === 'gravel'
          ? '#c4a484'
          : '#64748b';
      r.points.forEach(([wx, wz], idx) => {
        const [mx, my] = toMap(wx, wz);
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
    }

    // Draw SPBU fuel station icons
    for (const s of mapData.spbus) {
      const [sx, sy] = toMap(s.x, s.z);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(sx - 4, sy - 4, 8, 8);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 7px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('F', sx, sy + 0.5);
    }

    // Draw nearby NPCs (cars yellow, motorbikes cyan)
    for (const n of npcs) {
      const [nx, ny] = toMap(n.x, n.z);
      ctx.fillStyle = n.category === 'motorbike' ? '#38bdf8' : '#facc15';
      ctx.beginPath();
      ctx.arc(nx, ny, n.category === 'motorbike' ? 1.8 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw Player arrow in center
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-playerYaw + Math.PI);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();

    // Outer compass ring
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.stroke();
  }, [mapData, playerX, playerZ, playerYaw, npcs]);

  return (
    <canvas
      ref={canvasRef}
      width={180}
      height={180}
      className="block rounded-full shadow-2xl"
    />
  );
};
