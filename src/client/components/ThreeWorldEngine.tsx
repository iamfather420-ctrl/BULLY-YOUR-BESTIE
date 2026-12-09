import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Compass, DoorOpen, Eye, RotateCw, Sparkles } from 'lucide-react';
import type { AvatarConfig, GraphicsQuality, PlacedObject, RoomVisitorPresence, TimetableEntry } from '../../shared/types';
import { ACADEMY_LOCATIONS } from '../../shared/curriculum';

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/* ============================================================================
 * PROCEDURAL PBR CANVAS TEXTURES (DRIVES ARCHITECTURAL REALISM)
 * ========================================================================== */
function createWoodTexture(baseHex: string, grainHex: string, repeatX = 4, repeatY = 4): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Planks
  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    ctx.fillStyle = row % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(0, y, 512, plankH);
    // Grain streaks
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.22;
    for (let g = 0; g < 16; g++) {
      ctx.beginPath();
      const gy = y + (g / 16) * plankH;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + ((g % 3) - 1) * 4, 340, gy - ((g % 2) - 0.5) * 4, 512, gy);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Plank bevel seam
    ctx.fillStyle = 'rgba(20,12,4,0.28)';
    ctx.fillRect(0, y, 512, 2);
    const jointX = ((row * 173) % 420) + 40;
    ctx.fillRect(jointX, y, 2, plankH);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

function createFacadeTexture(wallHex: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = wallHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural stone / brick courses
  ctx.strokeStyle = 'rgba(30,41,59,0.09)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    const offset = (y / 32) % 2 === 0 ? 0 : 48;
    for (let x = offset; x < 512; x += 96) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 32);
      ctx.stroke();
    }
  }
  // Baseboard stone band & upper accent cornice stripe
  ctx.fillStyle = 'rgba(15,23,42,0.08)';
  ctx.fillRect(0, 448, 512, 64);
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.25;
  ctx.fillRect(0, 0, 512, 22);
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function createTurfTexture(baseHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle sun-dappled lawn variation
  for (let i = 0; i < 450; i++) {
    const x = (i * 97) % 512;
    const y = (i * 151) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(20,60,20,0.06)';
    ctx.beginPath();
    ctx.arc(x, y, 6 + (i % 10), 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  return tex;
}

function createPaverTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#E5E7EB';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 3;
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      ctx.fillStyle = (x + y) % 128 === 0 ? '#ECEFF3' : '#E2E7EE';
      ctx.fillRect(x + 2, y + 2, 60, 60);
      ctx.strokeRect(x, y, 64, 64);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 2);
  return tex;
}

function createSignTexture(
  topTag: string,
  title: string,
  subtitle: string,
  accentHex: string,
  isActive = false
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 176;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = isActive ? '#0F172A' : '#FFFFFF';
  ctx.fillRect(0, 0, 512, 176);

  // Top accent bar
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 20);

  // Subtle border
  ctx.strokeStyle = isActive ? '#38BDF8' : '#CBD5E1';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 170);

  ctx.fillStyle = isActive ? '#38BDF8' : accentHex;
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(topTag.slice(0, 34), 24, 56);

  ctx.fillStyle = isActive ? '#FFFFFF' : '#0F172A';
  ctx.font = '800 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(title.slice(0, 26), 24, 106);

  ctx.fillStyle = isActive ? '#CBD5E1' : '#475569';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.slice(0, 38), 24, 146);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWhiteboardTexture(
  entry: TimetableEntry,
  schoolName: string,
  visionText?: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Matte porcelain whiteboard surface
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle grid dots
  ctx.fillStyle = 'rgba(148,163,184,0.22)';
  for (let x = 32; x < 1024; x += 32) {
    for (let y = 32; y < 512; y += 32) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Header band
  ctx.fillStyle = '#1D4ED8';
  ctx.fillRect(0, 0, 1024, 72);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.fillText(`${schoolName || 'My School'}  ·  ${entry.academyLocation}`, 36, 46);

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 54px system-ui, sans-serif';
  ctx.fillText(entry.title.slice(0, 30), 36, 152);

  ctx.fillStyle = '#334155';
  ctx.font = '600 30px system-ui, sans-serif';
  ctx.fillText(
    `Period ${entry.periodNum}  ·  ${entry.startTime} – ${entry.endTime}${entry.teacherName ? `  ·  ${entry.teacherName}` : ''}`,
    36,
    208
  );

  // Divider
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(36, 236, 952, 3);

  // Focus & No More Living in Loops Vision anchor
  ctx.fillStyle = '#047857';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('TODAY’S CLASS FOCUS & VISION ALIGNMENT (NO MORE LIVING IN LOOPS)', 36, 286);

  ctx.fillStyle = '#1E293B';
  ctx.font = '500 28px system-ui, sans-serif';
  const visionLine = visionText?.trim()
    ? `Vision: "${visionText.trim().slice(0, 68)}"`
    : 'Vision: Stay locked in, ask great questions, and finish one meaningful step today.';
  ctx.fillText(visionLine, 36, 338);

  ctx.fillStyle = '#475569';
  ctx.font = '500 24px system-ui, sans-serif';
  ctx.fillText('• Learn One. Do One. — Turn today’s lesson into a real skill.', 36, 396);
  ctx.fillText('• Need a step-by-step hint? Open Mira Reflecta anytime from your desk.', 36, 442);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkyDome(topHex: string, horizonHex: string, starry = false): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.58, horizonHex);
  grad.addColorStop(1, starry ? '#0F172A' : '#F8FAFC');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  if (starry) {
    for (let i = 0; i < 140; i++) {
      const sx = (i * 73) % 256;
      const sy = (i * 41) % 145;
      const r = i % 5 === 0 ? 1.8 : 0.9;
      ctx.fillStyle = i % 3 === 0 ? '#BAE6FD' : '#FFFFFF';
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(95, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
  );
  return dome;
}

function createPortalVortexTexture(primaryHex: string, innerHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.28, innerHex);
  grad.addColorStop(0.72, primaryHex);
  grad.addColorStop(1, '#0F172A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Aperture-style swirling energy rings
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 4 - i * 0.35;
    ctx.beginPath();
    ctx.arc(128, 128, 22 + i * 15, i * 0.7, i * 0.7 + Math.PI * 1.45);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStoneBlockTexture(baseHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  // Crisp beveled Minecraft/Fortnite architectural stone grid
  ctx.strokeStyle = 'rgba(15,23,42,0.24)';
  ctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 64) {
    const off = (y / 64) % 2 === 0 ? 0 : 64;
    for (let x = -64; x < 256; x += 128) {
      ctx.fillStyle = (x + y) % 128 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(x + off + 3, y + 3, 122, 58);
      ctx.strokeRect(x + off, y, 128, 64);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createNameplateSprite(label: string, accentHex = '#0EA5E9'): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 72;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fillRect(6, 6, 308, 60);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 308, 60);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label.slice(0, 22), 160, 44);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.9, 0.44, 1);
  return sprite;
}

function buildPortalArchway(
  variant: 'blue' | 'orange',
  label: string,
  portalDest?: string
): THREE.Group {
  const g = new THREE.Group();
  const primary = variant === 'blue' ? '#0EA5E9' : '#F97316';
  const inner = variant === 'blue' ? '#BAE6FD' : '#FDE68A';
  const frameMat = new THREE.MeshStandardMaterial({
    color: '#1E293B',
    roughness: 0.28,
    metalness: 0.78,
  });
  const glowRingMat = new THREE.MeshStandardMaterial({
    color: primary,
    emissive: primary,
    emissiveIntensity: 1.05,
    roughness: 0.18,
    metalness: 0.3,
  });

  // Base aperture plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 0.76), frameMat);
  plinth.position.y = 0.11;
  plinth.castShadow = true;
  g.add(plinth);

  // Outer sculpted portal torus stretched into iconic Portal oval
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.13, 14, 36), frameMat);
  outerRing.scale.set(0.86, 1.32, 0.85);
  outerRing.position.y = 1.48;
  outerRing.castShadow = true;
  g.add(outerRing);

  const neonRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.065, 12, 36), glowRingMat);
  neonRing.scale.set(0.86, 1.32, 0.85);
  neonRing.position.y = 1.48;
  g.add(neonRing);

  // Swirling portal vortex core
  const vortexTex = createPortalVortexTexture(primary, inner);
  const vortex = new THREE.Mesh(
    new THREE.CircleGeometry(0.8, 28),
    new THREE.MeshBasicMaterial({ map: vortexTex, side: THREE.DoubleSide })
  );
  vortex.scale.set(0.84, 1.28, 1);
  vortex.position.y = 1.48;
  g.add(vortex);

  // Floating legible portal destination nameplate
  const badge = createNameplateSprite(label, primary);
  badge.position.set(0, 3.05, 0);
  g.add(badge);

  if (portalDest) {
    g.userData.portalDest = portalDest;
  }
  return g;
}

/* ============================================================================
 * HIGH-DETAIL PROCEDURAL 3D ASSETS (AVATARS, BUILDINGS, CLASSROOMS, FURNITURE)
 * ========================================================================== */
function buildCompositeAvatar(
  outfitHex: string,
  pose: string = 'neutral',
  skinHex: string = '#DDA885',
  hairHex: string = '#2E231D'
): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: outfitHex, roughness: 0.52, metalness: 0.06 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.68, metalness: 0.02 });
  const pantMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.78, metalness: 0.05 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.42, metalness: 0.1 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.85 });

  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 24),
    new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.24, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  g.add(shadowDisc);

  const leftLegGrp = new THREE.Group();
  const rightLegGrp = new THREE.Group();
  leftLegGrp.position.set(-0.13, 0.62, 0);
  rightLegGrp.position.set(0.13, 0.62, 0);

  for (const [grp] of [[leftLegGrp], [rightLegGrp]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.072, 0.52, 14), pantMat);
    leg.position.y = -0.26;
    leg.castShadow = true;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.28), shoeMat);
    shoe.position.set(0, -0.56, 0.04);
    shoe.castShadow = true;
    grp.add(leg, shoe);
  }
  g.add(leftLegGrp, rightLegGrp);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.21, 0.64, 18), bodyMat);
  torso.position.y = 0.94;
  torso.castShadow = true;
  g.add(torso);

  // Backpack for school realism
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.4, 0.18),
    new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.65 })
  );
  pack.position.set(0, 0.96, -0.25);
  pack.castShadow = true;
  g.add(pack);

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.145, 0.036, 10, 18),
    new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.5 })
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.24;
  g.add(collar);

  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.5, 12), bodyMat);
  const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.5, 12), bodyMat);
  leftArm.position.set(-0.32, 0.96, 0);
  rightArm.position.set(0.32, 0.96, 0);
  if (pose === 'open' || pose === 'collaborative') {
    leftArm.rotation.z = 0.36;
    rightArm.rotation.z = -0.36;
  } else if (pose === 'defensive') {
    leftArm.rotation.z = -0.25;
    leftArm.position.z = 0.12;
    rightArm.rotation.z = 0.25;
    rightArm.position.z = 0.12;
  } else if (pose === 'paused') {
    rightArm.rotation.x = -0.6;
  }
  leftArm.castShadow = true;
  rightArm.castShadow = true;
  g.add(leftArm, rightArm);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 20, 18), skinMat);
  head.position.y = 1.49;
  head.castShadow = true;
  g.add(head);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.246, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hair.position.y = 1.53;
  hair.rotation.x = -0.16;
  g.add(hair);

  const eyeMat = new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.15 });
  for (const ex of [-0.078, 0.078]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), eyeMat);
    eye.position.set(ex, 1.5, 0.205);
    g.add(eye);
  }

  g.userData.animParts = { leftLegGrp, rightLegGrp, leftArm, rightArm };
  return g;
}

const SUBJECT_PALETTE: Array<{ match: RegExp; color: string; wall: string }> = [
  { match: /math|algebra|geom|calc/i, color: '#1D4ED8', wall: '#F8F5EF' },
  { match: /sci|bio|chem|phys|lab/i, color: '#0F766E', wall: '#F4F7F6' },
  { match: /eng|read|lit|writ/i, color: '#B45309', wall: '#FAF6EE' },
  { match: /hist|soc|civ|geo/i, color: '#9A3412', wall: '#F7F3EC' },
  { match: /art|design|music|band|studio/i, color: '#7C3AED', wall: '#F8F5FB' },
  { match: /gym|pe|sport|athlet|lunch|break/i, color: '#15803D', wall: '#F3F7F2' },
];

function getSubjectColors(title: string): { accent: string; wall: string } {
  const found = SUBJECT_PALETTE.find((s) => s.match.test(title));
  return found ? { accent: found.color, wall: found.wall } : { accent: '#2563EB', wall: '#F6F4EE' };
}

function buildDetailedClassroomBuilding(
  entry: TimetableEntry,
  pos: { x: number; z: number; rotY: number },
  isCurrent: boolean,
  isNext: boolean
): THREE.Group {
  const g = new THREE.Group();
  const { accent, wall } = getSubjectColors(entry.title);

  const facadeTex = createFacadeTexture(wall, accent);
  const wallMat = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.76, metalness: 0.04 });
  const roofMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.45, metalness: 0.18 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.85, metalness: 0.04 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.42, metalness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#BAE6FD',
    emissive: isCurrent ? '#38BDF8' : '#FDE68A',
    emissiveIntensity: isCurrent ? 0.35 : 0.18,
    roughness: 0.12,
    metalness: 0.48,
  });

  // Architectural stepped stone plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.32, 5.4), stoneMat);
  plinth.position.y = 0.16;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Main classroom building volume
  const body = new THREE.Mesh(new THREE.BoxGeometry(6.1, 3.1, 4.5), wallMat);
  body.position.y = 1.85;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Architectural eaves / overhanging flat-modern pitched roof + skylight monitor
  const eave = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.24, 5.1), trimMat);
  eave.position.y = 3.5;
  eave.castShadow = true;
  const upperRoof = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.46, 4.6), roofMat);
  upperRoof.position.y = 3.85;
  upperRoof.castShadow = true;
  const skylight = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.24, 1.4), glassMat);
  skylight.position.y = 4.18;
  g.add(eave, upperRoof, skylight);

  // Entry portico with twin architectural columns & warm recessed glass doors
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.18, 1.1), trimMat);
  canopy.position.set(0, 2.35, 2.65);
  canopy.castShadow = true;
  g.add(canopy);
  for (const cx of [-1.08, 1.08]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.05, 14), stoneMat);
    col.position.set(cx, 1.32, 3.02);
    col.castShadow = true;
    g.add(col);
  }
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.0, 0.14), trimMat);
  doorFrame.position.set(0, 1.32, 2.24);
  const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(1.24, 1.78, 0.16), glassMat);
  doorGlass.position.set(0, 1.32, 2.26);
  g.add(doorFrame, doorGlass);

  // Mullioned tall windows on left & right of entrance + side elevations
  for (const wx of [-2.05, 2.05]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.55, 0.14), trimMat);
    frame.position.set(wx, 1.85, 2.24);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.38, 0.16), glassMat);
    pane.position.set(wx, 1.85, 2.26);
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.38, 0.18), trimMat);
    mullion.position.set(wx, 1.85, 2.27);
    g.add(frame, pane, mullion);
  }
  for (const sx of [-3.06, 3.06]) {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 2.6), glassMat);
    sideWin.position.set(sx, 1.9, 0);
    g.add(sideWin);
  }

  // Entry planter boxes with lush shrubs
  const potMat = new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.82 });
  const shrubMat = new THREE.MeshStandardMaterial({ color: '#15803D', roughness: 0.75 });
  for (const px of [-2.4, 2.4]) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.4, 0.55), potMat);
    box.position.set(px, 0.52, 2.62);
    const shrub = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), shrubMat);
    shrub.scale.set(1.2, 0.78, 0.85);
    shrub.position.set(px, 0.88, 2.62);
    g.add(box, shrub);
  }

  // Crisp 3D Architectural Signage Plaque mounted on roofline showing EXACT Class + Room!
  const tag = isCurrent
    ? `NOW · PERIOD ${entry.periodNum} (${entry.startTime})`
    : isNext
    ? `NEXT UP · PERIOD ${entry.periodNum} (${entry.startTime})`
    : `PERIOD ${entry.periodNum} · ${entry.startTime}–${entry.endTime}`;
  const signTex = createSignTexture(tag, entry.title, entry.academyLocation, accent, isCurrent);
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.5, 0.16), trimMat);
  signBack.position.set(0, 4.9, 2.22);
  const signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(4.35, 1.38),
    new THREE.MeshBasicMaterial({ map: signTex })
  );
  signFace.position.set(0, 4.9, 2.31);
  g.add(signBack, signFace);

  // Active / Next-Up illuminated ground halo
  if (isCurrent || isNext) {
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(3.85, 4.35, 36),
      new THREE.MeshBasicMaterial({
        color: isCurrent ? '#1D4ED8' : '#10B981',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.05;
    g.add(halo);
  }

  g.position.set(pos.x, 0, pos.z);
  g.rotation.y = pos.rotY;
  g.userData.periodId = entry.id;
  return g;
}

function buildCompositeFurniture(obj: PlacedObject): THREE.Group {
  const g = new THREE.Group();
  const mainMat = new THREE.MeshStandardMaterial({ color: obj.color || '#B45309', roughness: 0.48, metalness: 0.12 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#92400E', roughness: 0.68, metalness: 0.05 });
  const lightWoodMat = new THREE.MeshStandardMaterial({ color: '#D6B88C', roughness: 0.62, metalness: 0.04 });
  const metalMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.25, metalness: 0.8 });
  const fabricMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.88, metalness: 0.0 });

  switch (obj.type) {
    case 'bed': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.36, 2.55), woodMat);
      frame.position.y = 0.18;
      frame.castShadow = true;
      const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.1, 0.16), woodMat);
      headboard.position.set(0, 0.55, -1.22);
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.28, 2.36), fabricMat);
      mattress.position.y = 0.48;
      const quilt = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.18, 1.58), mainMat);
      quilt.position.set(0, 0.56, 0.38);
      for (const px of [-0.42, 0.42]) {
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.44), fabricMat);
        pillow.position.set(px, 0.68, -0.84);
        g.add(pillow);
      }
      g.add(frame, headboard, mattress, quilt);
      break;
    }
    case 'desk':
    case 'workbench':
    case 'lab_table': {
      const top = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.1, 1.0), lightWoodMat);
      top.position.y = 0.78;
      top.castShadow = true;
      for (const [lx, lz] of [[-0.88, -0.4], [0.88, -0.4], [-0.88, 0.4], [0.88, 0.4]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.76, 12), metalMat);
        leg.position.set(lx, 0.38, lz);
        g.add(leg);
      }
      const monitorStand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.12, 0.22, 12), metalMat);
      monitorStand.position.set(0.05, 0.94, -0.2);
      const monitor = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.46, 0.05),
        new THREE.MeshStandardMaterial({ color: '#0F172A', emissive: '#1D4ED8', emissiveIntensity: 0.25, roughness: 0.2 })
      );
      monitor.position.set(0.05, 1.18, -0.2);
      const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.05, 14), mainMat);
      lampBase.position.set(-0.68, 0.85, -0.22);
      const lampNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.46, 10), metalMat);
      lampNeck.position.set(-0.68, 1.08, -0.22);
      const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.19, 14), mainMat);
      lampShade.position.set(-0.61, 1.29, -0.18);
      lampShade.rotation.z = -0.35;
      const notebook = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.28), fabricMat);
      notebook.position.set(0.45, 0.845, 0.14);
      g.add(top, monitorStand, monitor, lampBase, lampNeck, lampShade, notebook);
      break;
    }
    case 'bookshelf':
    case 'trophy_shelf': {
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.1, 0.4), woodMat);
      back.position.y = 1.05;
      back.castShadow = true;
      g.add(back);
      const bookColors = ['#1D4ED8', '#047857', '#B45309', '#DC2626', '#4338CA'];
      for (let row = 0; row < 3; row++) {
        for (let b = 0; b < 4; b++) {
          const bk = new THREE.Mesh(
            new THREE.BoxGeometry(0.2, 0.34, 0.3),
            new THREE.MeshStandardMaterial({ color: bookColors[(row + b) % bookColors.length], roughness: 0.55 })
          );
          bk.position.set(-0.45 + b * 0.28, 0.44 + row * 0.58, 0.09);
          g.add(bk);
        }
      }
      break;
    }
    case 'plant':
    case 'garden_bed': {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.25, 0.46, 16), woodMat);
      pot.position.y = 0.23;
      pot.castShadow = true;
      const soil = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.3, 0.05, 14),
        new THREE.MeshStandardMaterial({ color: '#451A03', roughness: 0.95 })
      );
      soil.position.y = 0.45;
      g.add(pot, soil);
      const leafMat = new THREE.MeshStandardMaterial({ color: obj.color || '#15803D', roughness: 0.62 });
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), leafMat);
        leaf.scale.set(1.25, 0.42, 0.78);
        leaf.position.set(Math.cos(angle) * 0.23, 0.7 + (i % 2) * 0.18, Math.sin(angle) * 0.23);
        leaf.rotation.y = -angle;
        g.add(leaf);
      }
      break;
    }
    case 'arcade_cabinet':
    case 'gaming_setup': {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.85, 0.88), mainMat);
      cab.position.y = 0.925;
      cab.castShadow = true;
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.56, 0.06),
        new THREE.MeshStandardMaterial({ color: '#38BDF8', emissive: '#0284C7', emissiveIntensity: 0.6, roughness: 0.12 })
      );
      screen.position.set(0, 1.28, 0.43);
      screen.rotation.x = -0.18;
      const marquee = new THREE.Mesh(
        new THREE.BoxGeometry(0.86, 0.18, 0.1),
        new THREE.MeshStandardMaterial({ color: '#FDE68A', emissive: '#F59E0B', emissiveIntensity: 0.45 })
      );
      marquee.position.set(0, 1.72, 0.42);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.36), metalMat);
      deck.position.set(0, 0.88, 0.54);
      const stick = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 12, 12),
        new THREE.MeshStandardMaterial({ color: '#F59E0B', roughness: 0.2 })
      );
      stick.position.set(-0.22, 1.0, 0.56);
      g.add(cab, screen, marquee, deck, stick);
      break;
    }
    case 'skate_ramp': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.18, 2.1), metalMat);
      base.position.y = 0.09;
      const slope = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 2.0), mainMat);
      slope.position.set(0, 0.6, -0.15);
      slope.rotation.x = 0.46;
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.65, 12), metalMat);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, 1.08, -0.98);
      g.add(base, slope, rail);
      break;
    }
    case 'treehouse_deck': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.62, 1.65, 14), woodMat);
      trunk.position.y = 0.82;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.2, 2.5), lightWoodMat);
      deck.position.y = 1.6;
      deck.castShadow = true;
      const canopy = new THREE.Mesh(
        new THREE.ConeGeometry(2.35, 1.6, 10),
        new THREE.MeshStandardMaterial({ color: '#15803D', roughness: 0.78 })
      );
      canopy.position.y = 3.2;
      for (const [px, pz] of [[-1.25, -1.05], [1.25, -1.05], [-1.25, 1.05], [1.25, 1.05]]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.15, 10), woodMat);
        post.position.set(px, 2.18, pz);
        g.add(post);
      }
      g.add(trunk, deck, canopy);
      break;
    }
    case 'hoop': {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 2.7, 12), metalMat);
      pole.position.y = 1.35;
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.9, 0.08), fabricMat);
      board.position.set(0, 2.4, 0.26);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.032, 10, 18), mainMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 2.15, 0.58);
      g.add(pole, board, rim);
      break;
    }
    case 'stone_block': {
      const stoneTex = createStoneBlockTexture(obj.color || '#94A3B8');
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 1.5, 1.5),
        new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.78, metalness: 0.08 })
      );
      block.position.y = 0.75;
      block.castShadow = true;
      block.receiveShadow = true;
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(1.58, 0.12, 1.58),
        new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.65 })
      );
      cap.position.y = 1.48;
      g.add(block, cap);
      break;
    }
    case 'wood_wall': {
      const plankTex = createWoodTexture(obj.color || '#B45309', '#451A03', 2, 2);
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 2.3, 0.24),
        new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.72, metalness: 0.05 })
      );
      wall.position.y = 1.15;
      wall.castShadow = true;
      wall.receiveShadow = true;
      for (const px of [-1.05, 1.05]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.38, 0.3), woodMat);
        post.position.set(px, 1.19, 0);
        g.add(post);
      }
      const brace = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.14, 0.28), lightWoodMat);
      brace.position.set(0, 1.15, 0);
      brace.rotation.z = 0.48;
      g.add(wall, brace);
      break;
    }
    case 'glass_wall': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.3, 0.2), metalMat);
      frame.position.y = 1.15;
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(1.96, 2.04, 0.24),
        new THREE.MeshStandardMaterial({
          color: '#BAE6FD',
          emissive: obj.color || '#38BDF8',
          emissiveIntensity: 0.28,
          roughness: 0.12,
          metalness: 0.55,
          transparent: true,
          opacity: 0.78,
        })
      );
      glass.position.y = 1.15;
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.08, 0.26), metalMat);
      mullion.position.y = 1.15;
      g.add(frame, glass, mullion);
      break;
    }
    case 'roof_gable': {
      const roofMat = new THREE.MeshStandardMaterial({ color: obj.color || '#DC2626', roughness: 0.55, metalness: 0.12 });
      const leftSlope = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 1.65), roofMat);
      leftSlope.position.set(0, 0.58, -0.58);
      leftSlope.rotation.x = -0.56;
      leftSlope.castShadow = true;
      const rightSlope = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 1.65), roofMat);
      rightSlope.position.set(0, 0.58, 0.58);
      rightSlope.rotation.x = 0.56;
      rightSlope.castShadow = true;
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(2.66, 0.18, 0.2), woodMat);
      ridge.position.y = 1.02;
      g.add(leftSlope, rightSlope, ridge);
      break;
    }
    case 'stair_ramp': {
      const rampMat = new THREE.MeshStandardMaterial({ color: obj.color || '#D97706', roughness: 0.62 });
      for (let s = 0; s < 6; s++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.26, 0.42), rampMat);
        step.position.set(0, 0.13 + s * 0.25, 1.0 - s * 0.38);
        step.castShadow = true;
        step.receiveShadow = true;
        g.add(step);
      }
      for (const rx of [-0.95, 0.95]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 2.65), metalMat);
        rail.position.set(rx, 1.12, 0.05);
        rail.rotation.x = 0.56;
        g.add(rail);
      }
      break;
    }
    case 'bridge_deck': {
      const plankTex = createWoodTexture(obj.color || '#C28E5C', '#5A3A1E', 3, 1);
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.22, 1.6),
        new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.72 })
      );
      deck.position.y = 0.14;
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);
      for (const px of [-1.45, 0, 1.45]) {
        for (const pz of [-0.74, 0.74]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.95, 8), woodMat);
          post.position.set(px, 0.62, pz);
          g.add(post);
        }
      }
      for (const pz of [-0.74, 0.74]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.08, 0.08), lightWoodMat);
        rail.position.set(0, 1.02, pz);
        g.add(rail);
      }
      break;
    }
    case 'portal_blue': {
      const arch = buildPortalArchway('blue', obj.label || 'Blue Portal');
      g.add(arch);
      break;
    }
    case 'portal_orange': {
      const arch = buildPortalArchway('orange', obj.label || 'Orange Portal');
      g.add(arch);
      break;
    }
    case 'glow_lantern': {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.9, 10), metalMat);
      post.position.y = 0.95;
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.26, 0),
        new THREE.MeshStandardMaterial({
          color: obj.color || '#FDE047',
          emissive: obj.color || '#F59E0B',
          emissiveIntensity: 1.1,
          roughness: 0.18,
        })
      );
      orb.position.y = 2.08;
      g.add(post, orb);
      break;
    }
    case 'house_wing': {
      const wallTex = createFacadeTexture('#F8F4EC', obj.color || '#2563EB');
      const wing = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 2.35, 2.7),
        new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.76 })
      );
      wing.position.y = 1.18;
      wing.castShadow = true;
      wing.receiveShadow = true;
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(2.65, 1.25, 4),
        new THREE.MeshStandardMaterial({ color: obj.color || '#B45309', roughness: 0.52 })
      );
      roof.position.y = 2.95;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.45, 0.12), woodMat);
      door.position.set(0, 0.72, 1.35);
      const winMat = new THREE.MeshStandardMaterial({
        color: '#E0F2FE',
        emissive: '#FDE68A',
        emissiveIntensity: 0.45,
        roughness: 0.15,
      });
      for (const wx of [-1.05, 1.05]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.68, 0.12), winMat);
        win.position.set(wx, 1.35, 1.35);
        g.add(win);
      }
      g.add(wing, roof, door);
      break;
    }
    case 'jump_pad': {
      const padBase = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.1, 0.18, 24), metalMat);
      padBase.position.y = 0.09;
      const glowDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.74, 0.74, 0.06, 24),
        new THREE.MeshStandardMaterial({
          color: '#38BDF8',
          emissive: obj.color || '#0EA5E9',
          emissiveIntensity: 0.95,
          roughness: 0.2,
        })
      );
      glowDisc.position.y = 0.2;
      const outerRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.84, 0.05, 10, 24),
        new THREE.MeshStandardMaterial({ color: '#F97316', emissive: '#F97316', emissiveIntensity: 0.6 })
      );
      outerRing.rotation.x = Math.PI / 2;
      outerRing.position.y = 0.22;
      g.add(padBase, glowDisc, outerRing);
      break;
    }
    case 'trophy_pedestal': {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.05, 0.78), fabricMat);
      col.position.y = 0.525;
      col.castShadow = true;
      const goldMat = new THREE.MeshStandardMaterial({
        color: '#FACC15',
        emissive: '#CA8A04',
        emissiveIntensity: 0.35,
        roughness: 0.2,
        metalness: 0.88,
      });
      const cupBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.12, 14), goldMat);
      cupBase.position.y = 1.12;
      const cupStem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 12), goldMat);
      cupStem.position.y = 1.28;
      const cupBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.11, 0.32, 16), goldMat);
      cupBowl.position.y = 1.52;
      g.add(col, cupBase, cupStem, cupBowl);
      break;
    }
    default: {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.72, 0.72), mainMat);
      base.position.y = 0.36;
      base.castShadow = true;
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.24, 0.52), fabricMat);
      cushion.position.set(0, 0.84, -0.05);
      g.add(base, cushion);
    }
  }
  if (obj.scale && obj.scale !== 1) {
    g.scale.setScalar(obj.scale);
  }
  return g;
}

function computeCampusSlots(count: number): Array<{ x: number; z: number; rotY: number }> {
  // Arrange the student's actual classrooms in a clean semicircular sunlit architectural quad
  const slots: Array<{ x: number; z: number; rotY: number }> = [];
  const total = Math.max(count, 1);
  const radius = total <= 4 ? 14 : total <= 7 ? 17.5 : 21;
  for (let i = 0; i < total; i++) {
    const t = total === 1 ? 0 : i / (total - 1);
    const angle = -Math.PI * 0.78 + t * Math.PI * 1.56;
    const x = Math.sin(angle) * radius;
    const z = -Math.cos(angle) * radius * 0.86;
    const rotY = Math.atan2(-x, -z);
    slots.push({ x, z, rotY });
  }
  return slots;
}

export interface ThreeWorldEngineProps {
  mode: 'academy' | 'classroom' | 'bedroom' | 'world' | 'scenario';
  heightClass?: string;
  graphicsQuality?: GraphicsQuality;
  prefer2D?: boolean;
  // Real Student Agenda Campus & Interior Classroom
  agendaRooms?: TimetableEntry[];
  activePeriodId?: string | null;
  nextPeriodId?: string | null;
  activeClassroom?: TimetableEntry | null;
  schoolName?: string;
  visionStatement?: string;
  avatarConfig?: AvatarConfig | null;
  onSelectPeriod?: (periodId: string) => void;
  // Legacy Academy fallback
  selectedLocationId?: string | null;
  onSelectLocation?: (locationId: string) => void;
  // Bedroom & World
  wallColor?: string;
  floorStyle?: string;
  lightingMode?: string;
  palette?: { ground: string; sky: string; accent: string };
  objects?: PlacedObject[];
  selectedObjectId?: string | null;
  onSelectObject?: (id: string | null) => void;
  // Portals, Live Visiting Friends & Bedroom-to-World Expansion
  onPortalActivate?: (destination: string) => void;
  visitors?: RoomVisitorPresence[];
  hostAvatar?: { displayName: string; outfitColor: string; skinTone: string; hairColor: string } | null;
  achievementCount?: number;
  connectedBedroom?: { wallColor: string; floorStyle: string; ownerName?: string } | null;
  warpTrigger?: number;
  // Scenario
  scenarioTheme?: string;
  scenarioCharacters?: Array<{ name: string; role: string; color: string; x: number; z: number }>;
  scenarioPose?: string;
  titleBadge?: string;
}

export const ThreeWorldEngine: React.FC<ThreeWorldEngineProps> = ({
  mode,
  heightClass = 'h-[460px]',
  graphicsQuality = 'balanced',
  prefer2D = false,
  agendaRooms = [],
  activePeriodId = null,
  nextPeriodId = null,
  activeClassroom = null,
  schoolName = 'My School',
  visionStatement = '',
  avatarConfig = null,
  onSelectPeriod,
  selectedLocationId = null,
  onSelectLocation,
  wallColor = '#F4EFE6',
  floorStyle = 'oak',
  lightingMode = 'afternoon',
  palette = { ground: '#C6DCA8', sky: '#B9DFF8', accent: '#1D4ED8' },
  objects = [],
  selectedObjectId = null,
  onSelectObject,
  onPortalActivate,
  visitors = [],
  hostAvatar = null,
  achievementCount = 0,
  connectedBedroom = null,
  warpTrigger = 0,
  scenarioTheme = 'classroom',
  scenarioCharacters = [],
  scenarioPose = 'neutral',
  titleBadge,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<'iso' | 'front' | 'top'>('iso');
  const [avatarPos, setAvatarPos] = useState<{ x: number; z: number }>({ x: 0, z: 3 });
  const [portalNotice, setPortalNotice] = useState<string | null>(null);

  const cameraPresetRef = useRef(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const onSelectObjRef = useRef(onSelectObject);
  onSelectObjRef.current = onSelectObject;
  const onSelectLocRef = useRef(onSelectLocation);
  onSelectLocRef.current = onSelectLocation;
  const onSelectPeriodRef = useRef(onSelectPeriod);
  onSelectPeriodRef.current = onSelectPeriod;
  const onPortalActivateRef = useRef(onPortalActivate);
  onPortalActivateRef.current = onPortalActivate;

  useEffect(() => {
    if (prefer2D) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && graphicsQuality !== 'performance',
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    const width = container.clientWidth || 760;
    const height = container.clientHeight || 460;
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = lightingMode === 'stargaze' ? 0.88 : 1.12;
    const dprCap = graphicsQuality === 'high' ? 2 : graphicsQuality === 'performance' ? 1 : 1.5;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, dprCap));
    renderer.shadowMap.enabled = !isSoftwareGl && graphicsQuality !== 'performance';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyHex =
      mode === 'bedroom' || mode === 'classroom'
        ? lightingMode === 'stargaze'
          ? '#162033'
          : lightingMode === 'cozy-lamp'
          ? '#EDE4D3'
          : '#E5EEF8'
        : mode === 'world'
        ? palette.sky
        : '#BFE0FA';
    scene.background = new THREE.Color(skyHex);
    scene.fog = new THREE.Fog(
      skyHex,
      mode === 'academy' ? 42 : mode === 'classroom' ? 20 : 22,
      mode === 'academy' ? 98 : mode === 'classroom' ? 45 : 52
    );

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 180);
    const setPresetPos = (preset: 'iso' | 'front' | 'top') => {
      if (mode === 'academy') {
        if (preset === 'top') camera.position.set(0, 38, 16);
        else if (preset === 'front') camera.position.set(0, 12, 27);
        else camera.position.set(20, 16, 25);
      } else if (mode === 'classroom') {
        if (preset === 'top') camera.position.set(0, 10.5, 4.5);
        else if (preset === 'front') camera.position.set(0, 2.7, 6.2);
        else camera.position.set(5.6, 4.2, 6.2);
      } else if (mode === 'scenario') {
        if (preset === 'top') camera.position.set(0, 9.5, 4);
        else camera.position.set(0, 3.1, 6.3);
      } else {
        if (preset === 'top') camera.position.set(0, 12.5, 3.5);
        else if (preset === 'front') camera.position.set(0, 4.2, 8.8);
        else camera.position.set(7.4, 6.0, 7.8);
      }
    };
    setPresetPos(cameraPresetRef.current);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = mode === 'academy' ? 7 : 3.2;
    controls.maxDistance = mode === 'academy' ? 58 : 22;
    controls.target.set(0, mode === 'classroom' ? 1.5 : mode === 'scenario' ? 1.1 : 0.8, 0);
    controls.update();

    // Rich 3-point sunlit studio illumination
    const hemi = new THREE.HemisphereLight('#E0F2FE', '#8C7A6B', lightingMode === 'stargaze' ? 0.5 : 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(
      lightingMode === 'cozy-lamp' ? '#FDE68A' : '#FFF8EB',
      lightingMode === 'stargaze' ? 0.72 : 1.5
    );
    keyLight.position.set(16, 26, 14);
    keyLight.castShadow = !isSoftwareGl && graphicsQuality !== 'performance';
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -28;
    keyLight.shadow.camera.right = 28;
    keyLight.shadow.camera.top = 28;
    keyLight.shadow.camera.bottom = -28;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#93C5FD', 0.55);
    rimLight.position.set(-14, 12, -16);
    scene.add(rimLight);

    const clickables: THREE.Object3D[] = [];
    let playerAvatar: THREE.Group | null = null;
    const targetAvatarPos = new THREE.Vector3(avatarPos.x, 0, avatarPos.z);
    let walkPhase = 0;

    if (mode === 'academy') {
      // Sky Dome + Soft Sculpted Clouds
      scene.add(createSkyDome('#60A5FA', '#DCEFFD'));
      const cloudMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.95, metalness: 0 });
      for (let c = 0; c < 7; c++) {
        const cloud = new THREE.Group();
        const cx = -36 + c * 13;
        const cz = -30 + (c % 3) * 14;
        for (let p = 0; p < 3; p++) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(2.2 - p * 0.35, 12, 10), cloudMat);
          puff.scale.set(1.4, 0.55, 0.9);
          puff.position.set(p * 1.5, (p % 2) * 0.4, 0);
          cloud.add(puff);
        }
        cloud.position.set(cx, 24 + (c % 2) * 3, cz);
        scene.add(cloud);
      }

      // Lush Textured Campus Turf
      const turfTex = createTurfTexture('#9CC27E');
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(72, 64),
        new THREE.MeshStandardMaterial({ map: turfTex, roughness: 0.92 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      scene.add(ground);

      // Central Architectural Stone Plaza & Courtyard Monument
      const plazaMat = new THREE.MeshStandardMaterial({ map: createPaverTexture(), roughness: 0.82 });
      const centralPlaza = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.6, 0.16, 40), plazaMat);
      centralPlaza.position.y = 0.08;
      centralPlaza.receiveShadow = true;
      scene.add(centralPlaza);

      // Sunlit Courtyard Compass Fountain
      const fountainBase = new THREE.Mesh(
        new THREE.CylinderGeometry(2.3, 2.6, 0.58, 28),
        new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.65 })
      );
      fountainBase.position.y = 0.35;
      fountainBase.castShadow = true;
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(2.05, 2.05, 0.12, 24),
        new THREE.MeshStandardMaterial({ color: '#38BDF8', roughness: 0.12, metalness: 0.35 })
      );
      water.position.y = 0.62;
      const spire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.36, 2.0, 14),
        new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.45 })
      );
      spire.position.y = 1.45;
      scene.add(fountainBase, water, spire);

      // Build EXACT Classrooms from the student's entered Agenda!
      const roomsToRender: TimetableEntry[] =
        agendaRooms.length > 0
          ? agendaRooms
          : ACADEMY_LOCATIONS.slice(0, 6).map((loc, idx) => ({
              id: loc.id,
              studentId: 'me',
              schoolId: 'school',
              scheduleType: 'weekday',
              dayKey: 'Mon-Fri',
              periodNum: idx + 1,
              startTime: `0${8 + idx}:30`,
              endTime: `0${9 + idx}:20`,
              title: loc.name,
              academyLocation: `Building ${idx + 1}`,
              isBreak: false,
              isExtracurricular: false,
            }));

      const slots = computeCampusSlots(roomsToRender.length);
      const roomCenters = new Map<string, { x: number; z: number; frontX: number; frontZ: number }>();

      roomsToRender.forEach((entry, idx) => {
        const slot = slots[idx];
        const isCurrent = entry.id === activePeriodId || (!activePeriodId && idx === 0);
        const isNext = entry.id === nextPeriodId;
        const bldg = buildDetailedClassroomBuilding(entry, slot, isCurrent, isNext);
        scene.add(bldg);
        clickables.push(bldg);

        // Compute front doorway point facing center quad
        const frontX = slot.x + Math.sin(slot.rotY) * 4.4;
        const frontZ = slot.z + Math.cos(slot.rotY) * 4.4;
        roomCenters.set(entry.id, { x: slot.x, z: slot.z, frontX, frontZ });

        // Architectural paved radial walkway from central plaza to this classroom door
        const dist = Math.hypot(frontX, frontZ);
        const walk = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, dist), plazaMat);
        walk.position.set(frontX * 0.5, 0.04, frontZ * 0.5);
        walk.rotation.y = Math.atan2(frontX, frontZ);
        walk.receiveShadow = true;
        scene.add(walk);
      });

      // Illuminated Period-to-Period Route Guide Line from Current Class -> Next Class
      const curPos = activePeriodId ? roomCenters.get(activePeriodId) : roomCenters.get(roomsToRender[0]?.id);
      const nxtPos = nextPeriodId ? roomCenters.get(nextPeriodId) : null;
      if (curPos) {
        targetAvatarPos.set(curPos.frontX, 0, curPos.frontZ);
      }
      if (curPos && nxtPos && activePeriodId !== nextPeriodId) {
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(curPos.frontX, 0.16, curPos.frontZ),
          new THREE.Vector3(0, 0.24, 0),
          new THREE.Vector3(nxtPos.frontX, 0.16, nxtPos.frontZ)
        );
        const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.14, 8, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: '#10B981',
          emissive: '#059669',
          emissiveIntensity: 0.65,
          roughness: 0.25,
        });
        scene.add(new THREE.Mesh(tubeGeo, tubeMat));
      }

      // Multi-layered campus trees & lamp posts around perimeter
      const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.2, 10);
      const crownLowGeo = new THREE.SphereGeometry(1.4, 12, 10);
      const crownTopGeo = new THREE.SphereGeometry(1.05, 10, 8);
      const trunkInst = new THREE.InstancedMesh(
        trunkGeo,
        new THREE.MeshStandardMaterial({ color: '#6D3E1C', roughness: 0.9 }),
        28
      );
      const crownLowInst = new THREE.InstancedMesh(
        crownLowGeo,
        new THREE.MeshStandardMaterial({ color: '#1E6B38', roughness: 0.78 }),
        28
      );
      const crownTopInst = new THREE.InstancedMesh(
        crownTopGeo,
        new THREE.MeshStandardMaterial({ color: '#2F8F4E', roughness: 0.75 }),
        28
      );
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        const r = 28 + (i % 3) * 4.5;
        const sc = 0.88 + (i % 4) * 0.12;
        dummy.position.set(Math.cos(ang) * r, 1.1 * sc, Math.sin(ang) * r);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        dummy.position.y = 2.6 * sc;
        dummy.updateMatrix();
        crownLowInst.setMatrixAt(i, dummy.matrix);
        dummy.position.y = 3.55 * sc;
        dummy.updateMatrix();
        crownTopInst.setMatrixAt(i, dummy.matrix);
      }
      trunkInst.computeBoundingSphere();
      crownLowInst.computeBoundingSphere();
      crownTopInst.computeBoundingSphere();
      scene.add(trunkInst, crownLowInst, crownTopInst);

      // Glowing After-School Home & Friends Portal on the front courtyard plaza
      const homePortal = buildPortalArchway('blue', 'After-School Room Portal', 'digital-bedroom');
      homePortal.position.set(0, 0.14, 7.6);
      homePortal.rotation.y = Math.PI;
      scene.add(homePortal);
      clickables.push(homePortal);

      // Student's customized avatar standing/walking along their real agenda!
      playerAvatar = buildCompositeAvatar(
        avatarConfig?.outfitColor || '#1D4ED8',
        'open',
        avatarConfig?.skinTone || '#DDA885',
        avatarConfig?.hairColor || '#2E231D'
      );
      playerAvatar.position.set(avatarPos.x, 0, avatarPos.z);
      scene.add(playerAvatar);
    } else if (mode === 'classroom') {
      // HIGH-DETAIL 3D CLASSROOM INTERIOR MATCHING STUDENT'S EXACT CLASS
      const roomEntry: TimetableEntry = activeClassroom || {
        id: 'default-room',
        studentId: 'me',
        schoolId: 'school',
        scheduleType: 'weekday',
        dayKey: 'Mon-Fri',
        periodNum: 1,
        startTime: '08:30',
        endTime: '09:20',
        title: 'Classroom Studio',
        academyLocation: 'Room 101',
        isBreak: false,
        isExtracurricular: false,
      };
      const { accent } = getSubjectColors(roomEntry.title);

      // Hardwood classroom floor
      const floorTex = createWoodTexture('#C59A6B', '#78481F', 5, 4);
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(11.6, 0.24, 9.6),
        new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.65 })
      );
      floor.position.y = -0.12;
      floor.receiveShadow = true;
      scene.add(floor);

      // Architectural cutaway walls with baseboard & acoustic timber beams
      const wallMat = new THREE.MeshStandardMaterial({ color: '#F6F4EE', roughness: 0.84 });
      const trimMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45 });
      const accentWallMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.72 });

      const backWall = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.0, 0.24), wallMat);
      backWall.position.set(0, 2.0, -4.8);
      backWall.receiveShadow = true;
      const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.0, 9.6), wallMat);
      leftWall.position.set(-5.8, 2.0, 0);
      leftWall.receiveShadow = true;
      const accentBand = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.18, 0.28), accentWallMat);
      accentBand.position.set(0, 3.85, -4.76);
      scene.add(backWall, leftWall, accentBand);

      // Tall sunlit windows on left wall
      const winGlassMat = new THREE.MeshStandardMaterial({
        color: '#E0F2FE',
        emissive: '#BAE6FD',
        emissiveIntensity: 0.55,
        roughness: 0.15,
      });
      for (const wz of [-2.4, 1.4]) {
        const wf = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.3, 2.6), trimMat);
        wf.position.set(-5.68, 2.1, wz);
        const wg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.1, 2.4), winGlassMat);
        wg.position.set(-5.66, 2.1, wz);
        scene.add(wf, wg);
      }

      // Huge Live Smart Whiteboard with EXACT Class Name, Room, Teacher & Student Vision
      const wbTex = createWhiteboardTexture(roomEntry, schoolName, visionStatement);
      const wbFrame = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.55, 0.14), trimMat);
      wbFrame.position.set(0.2, 2.15, -4.64);
      const wbFace = new THREE.Mesh(new THREE.PlaneGeometry(6.15, 2.35), new THREE.MeshBasicMaterial({ map: wbTex }));
      wbFace.position.set(0.2, 2.15, -4.56);
      scene.add(wbFrame, wbFace);

      // Teacher podium & desk at front
      const teacherDesk = buildCompositeFurniture({
        id: 't-desk',
        type: 'desk',
        label: 'Teacher Desk',
        x: 0,
        y: 0,
        z: 0,
        rotationY: 0,
        color: accent,
      });
      teacherDesk.position.set(3.4, 0, -3.1);
      teacherDesk.rotation.y = -0.35;
      scene.add(teacherDesk);

      // Student desk pods + notebooks (6 desks)
      const deskWood = new THREE.MeshStandardMaterial({ color: '#D6B88C', roughness: 0.62 });
      const legMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.35, metalness: 0.7 });
      const chairMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55 });
      const deskCoords = [
        [-2.8, -0.6],
        [0.0, -0.6],
        [2.8, -0.6],
        [-2.8, 2.1],
        [0.0, 2.1],
        [2.8, 2.1],
      ];
      deskCoords.forEach(([dx, dz], idx) => {
        const pod = new THREE.Group();
        const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.85), deskWood);
        top.position.y = 0.76;
        top.castShadow = true;
        pod.add(top);
        for (const [lx, lz] of [[-0.65, -0.32], [0.65, -0.32], [-0.65, 0.32], [0.65, 0.32]]) {
          const l = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.03, 0.74, 8), legMat);
          l.position.set(lx, 0.37, lz);
          pod.add(l);
        }
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.58), chairMat);
        seat.position.set(0, 0.46, 0.68);
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, 0.08), chairMat);
        back.position.set(0, 0.72, 0.94);
        const book = new THREE.Mesh(
          new THREE.BoxGeometry(0.36, 0.03, 0.26),
          new THREE.MeshStandardMaterial({ color: idx === 1 ? '#38BDF8' : '#F8FAFC', roughness: 0.7 })
        );
        book.position.set(-0.2, 0.815, 0.05);
        pod.add(seat, back, book);
        pod.position.set(dx, 0, dz);
        scene.add(pod);
      });

      // Subject-specific 3D equipment prop in side corner
      const propType: PlacedObject['type'] = /sci|bio|chem|lab/i.test(roomEntry.title)
        ? 'lab_table'
        : /gym|sport/i.test(roomEntry.title)
        ? 'hoop'
        : /music|band|art/i.test(roomEntry.title)
        ? 'music_station'
        : 'bookshelf';
      const subjectProp = buildCompositeFurniture({
        id: 'subj-prop',
        type: propType,
        label: roomEntry.title,
        x: 0,
        y: 0,
        z: 0,
        rotationY: 0,
        color: accent,
      });
      subjectProp.position.set(-4.3, 0, -3.5);
      subjectProp.rotation.y = Math.PI / 4;
      scene.add(subjectProp);

      // Student's customized avatar standing right at their front-center study seat!
      const studentAv = buildCompositeAvatar(
        avatarConfig?.outfitColor || '#1D4ED8',
        'open',
        avatarConfig?.skinTone || '#DDA885',
        avatarConfig?.hairColor || '#2E231D'
      );
      studentAv.position.set(0.0, 0, 0.45);
      studentAv.rotation.y = Math.PI;
      scene.add(studentAv);
    } else if (mode === 'bedroom') {
      const floorBase =
        floorStyle === 'birch'
          ? '#E5D3B3'
          : floorStyle === 'terrazzo'
          ? '#D6DBE2'
          : floorStyle === 'woven-rug'
          ? '#C7B299'
          : '#B98C5A';
      const floorTex = createWoodTexture(floorBase, '#5A3A1E', 4, 4);
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(9.4, 0.22, 8.4),
        new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.7 })
      );
      floor.position.y = -0.11;
      floor.receiveShadow = true;
      scene.add(floor);

      const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.85 });
      const trimMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.55 });
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.4, 3.7, 0.22), wallMat);
      backWall.position.set(0, 1.85, -4.2);
      backWall.receiveShadow = true;
      const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.7, 8.4), wallMat);
      leftWall.position.set(-4.7, 1.85, 0);
      leftWall.receiveShadow = true;
      // Baseboards
      const bbBack = new THREE.Mesh(new THREE.BoxGeometry(9.3, 0.16, 0.26), trimMat);
      bbBack.position.set(0, 0.08, -4.16);
      const bbLeft = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 8.3), trimMat);
      bbLeft.position.set(-4.66, 0.08, 0);
      scene.add(backWall, leftWall, bbBack, bbLeft);

      // Sunlit framed bedroom window with mullions
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.85, 0.12), trimMat);
      winFrame.position.set(0.2, 2.15, -4.08);
      const winGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(2.26, 1.62),
        new THREE.MeshStandardMaterial({
          color: '#E0F2FE',
          emissive: '#BAE6FD',
          emissiveIntensity: lightingMode === 'stargaze' ? 0.16 : 0.55,
        })
      );
      winGlass.position.set(0.2, 2.15, -4.01);
      scene.add(winFrame, winGlass);

      if (lightingMode === 'stargaze') {
        scene.add(createSkyDome('#0B1120', '#1E293B', true));
      }

      // Layered woven rug
      const rug = new THREE.Mesh(
        new THREE.CircleGeometry(1.9, 32),
        new THREE.MeshStandardMaterial({ color: '#E7D8C3', roughness: 0.95 })
      );
      rug.rotation.x = -Math.PI / 2;
      rug.position.set(0, 0.02, 0.65);
      scene.add(rug);

      // Built-In Illuminated Achievement Trophy Shelf on Back Wall (visible to visiting friends!)
      const shelfWood = new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.6 });
      const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 0.42), shelfWood);
      shelfBoard.position.set(-2.75, 2.0, -3.96);
      scene.add(shelfBoard);
      const trophyCount = Math.max(1, Math.min(achievementCount || 3, 6));
      const goldMat = new THREE.MeshStandardMaterial({
        color: '#FACC15',
        emissive: '#CA8A04',
        emissiveIntensity: 0.4,
        roughness: 0.18,
        metalness: 0.88,
      });
      for (let t = 0; t < trophyCount; t++) {
        const tx = -3.62 + t * 0.35;
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.06, 0.24, 12), goldMat);
        cup.position.set(tx, 2.18, -3.94);
        scene.add(cup);
      }

      // Dual Interactive Wall Portals: School Campus (Blue) & Expand House/World (Orange)
      const schoolPortal = buildPortalArchway('blue', 'School Campus Portal', 'virtual-academy');
      schoolPortal.position.set(-4.35, 0, 2.25);
      schoolPortal.rotation.y = Math.PI / 2;
      schoolPortal.scale.setScalar(0.76);
      scene.add(schoolPortal);
      clickables.push(schoolPortal);

      const worldPortal = buildPortalArchway('orange', 'Expand House & World', 'world-builder');
      worldPortal.position.set(3.25, 0, -3.85);
      worldPortal.scale.setScalar(0.76);
      scene.add(worldPortal);
      clickables.push(worldPortal);

      // Host Avatar + Live Visiting Friend Avatars hanging out together after school!
      const hostAppearance = hostAvatar || {
        displayName: 'Room Host',
        outfitColor: avatarConfig?.outfitColor || '#1D4ED8',
        skinTone: avatarConfig?.skinTone || '#DDA885',
        hairColor: avatarConfig?.hairColor || '#2E231D',
      };
      const hostAv = buildCompositeAvatar(
        hostAppearance.outfitColor,
        'open',
        hostAppearance.skinTone,
        hostAppearance.hairColor
      );
      hostAv.position.set(-0.75, 0, 0.75);
      hostAv.rotation.y = 0.45;
      const hostLabel = createNameplateSprite(hostAppearance.displayName, '#1D4ED8');
      hostLabel.position.set(0, 2.1, 0);
      hostAv.add(hostLabel);
      scene.add(hostAv);

      const extraVisitors = visitors.filter((v) => v.displayName !== hostAppearance.displayName).slice(0, 4);
      extraVisitors.forEach((vis, idx) => {
        const vAv = buildCompositeAvatar(vis.outfitColor, 'collaborative', vis.skinTone, vis.hairColor);
        const angle = -0.35 + idx * 0.75;
        vAv.position.set(0.85 + Math.cos(angle) * 0.65, 0, 0.65 + Math.sin(angle) * 1.1);
        vAv.lookAt(-0.75, 0, 0.75);
        const vLabel = createNameplateSprite(vis.displayName, '#F97316');
        vLabel.position.set(0, 2.1, 0);
        vAv.add(vLabel);
        scene.add(vAv);
      });

      for (const obj of objects) {
        const mesh = buildCompositeFurniture(obj);
        mesh.position.set(obj.x, obj.y, obj.z);
        mesh.rotation.y = obj.rotationY;
        mesh.userData.objectId = obj.id;
        if (selectedObjectId === obj.id) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.98, 1.16, 24),
            new THREE.MeshBasicMaterial({ color: '#1D4ED8', side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.04;
          mesh.add(ring);
        }
        scene.add(mesh);
        clickables.push(mesh);
      }
    } else if (mode === 'world') {
      scene.add(createSkyDome(palette.accent, palette.sky, lightingMode === 'stargaze'));
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(30, 56),
        new THREE.MeshStandardMaterial({ map: createTurfTexture(palette.ground), roughness: 0.88 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      scene.add(ground);

      const grid = new THREE.GridHelper(20, 20, palette.accent, '#94A3B8');
      grid.position.y = 0.02;
      scene.add(grid);

      // Starter Bedroom Core Pavilion at center (0, 0, 0) — expand your House & World outward!
      const coreGroup = new THREE.Group();
      const coreFloorTex = createWoodTexture('#C59A6B', '#5A3A1E', 2, 2);
      const coreDeck = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 0.2, 3.4),
        new THREE.MeshStandardMaterial({ map: coreFloorTex, roughness: 0.68 })
      );
      coreDeck.position.y = 0.1;
      coreDeck.receiveShadow = true;
      const coreWalls = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 2.15, 2.7),
        new THREE.MeshStandardMaterial({
          map: createFacadeTexture(connectedBedroom?.wallColor || '#F4EFE6', palette.accent),
          roughness: 0.78,
        })
      );
      coreWalls.position.y = 1.25;
      coreWalls.castShadow = true;
      coreWalls.receiveShadow = true;
      const coreRoof = new THREE.Mesh(
        new THREE.ConeGeometry(2.65, 1.15, 4),
        new THREE.MeshStandardMaterial({ color: palette.accent || '#1D4ED8', roughness: 0.48 })
      );
      coreRoof.position.y = 2.9;
      coreRoof.rotation.y = Math.PI / 4;
      coreRoof.castShadow = true;
      const coreDoor = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 1.45, 0.12),
        new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.65 })
      );
      coreDoor.position.set(0, 0.9, 1.36);
      const coreBadge = createNameplateSprite(
        connectedBedroom?.ownerName ? `${connectedBedroom.ownerName}'s Bedroom Core` : 'Starter Bedroom Core',
        '#1D4ED8'
      );
      coreBadge.position.set(0, 3.85, 0);
      coreGroup.add(coreDeck, coreWalls, coreRoof, coreDoor, coreBadge);
      coreGroup.userData.portalDest = 'digital-bedroom';
      scene.add(coreGroup);
      clickables.push(coreGroup);

      // Walkable student avatar inside the Creative World (supports WASD + Blue<->Orange Portal Warp!)
      playerAvatar = buildCompositeAvatar(
        avatarConfig?.outfitColor || '#1D4ED8',
        'open',
        avatarConfig?.skinTone || '#DDA885',
        avatarConfig?.hairColor || '#2E231D'
      );
      playerAvatar.position.set(avatarPos.x, 0, Math.max(2.6, avatarPos.z));
      targetAvatarPos.set(avatarPos.x, 0, Math.max(2.6, avatarPos.z));
      scene.add(playerAvatar);

      for (const obj of objects) {
        const mesh = buildCompositeFurniture(obj);
        mesh.position.set(obj.x, obj.y, obj.z);
        mesh.rotation.y = obj.rotationY;
        mesh.userData.objectId = obj.id;
        if (selectedObjectId === obj.id) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(1.1, 1.32, 24),
            new THREE.MeshBasicMaterial({ color: '#1D4ED8', side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.04;
          mesh.add(ring);
        }
        scene.add(mesh);
        clickables.push(mesh);
      }

      // If warpTrigger incremented and both Blue & Orange portals exist, warp avatar cleanly!
      if (warpTrigger > 0) {
        const bluePortal = objects.find((o) => o.type === 'portal_blue');
        const orangePortal = objects.find((o) => o.type === 'portal_orange');
        if (bluePortal && orangePortal && playerAvatar) {
          const distBlue = Math.hypot(avatarPos.x - bluePortal.x, avatarPos.z - bluePortal.z);
          const dest = distBlue < 3.5 ? orangePortal : bluePortal;
          playerAvatar.position.set(dest.x, dest.y, dest.z + 1.3);
          targetAvatarPos.set(dest.x, dest.y, dest.z + 1.3);
        }
      }
    } else if (mode === 'scenario') {
      scene.add(createSkyDome('#93C5FD', '#E0F2FE'));
      const stageColor =
        scenarioTheme === 'courtyard'
          ? '#B8D49D'
          : scenarioTheme === 'sports'
          ? '#D6BC96'
          : scenarioTheme === 'bedroom'
          ? '#E7DCC8'
          : '#DCE2EA';
      const stage = new THREE.Mesh(
        new THREE.CylinderGeometry(5.6, 5.9, 0.3, 40),
        new THREE.MeshStandardMaterial({ map: createTurfTexture(stageColor), roughness: 0.84 })
      );
      stage.position.y = -0.15;
      stage.receiveShadow = true;
      scene.add(stage);

      // Sunlit architectural colonnade backdrop
      const backWall = new THREE.Mesh(
        new THREE.BoxGeometry(7.6, 3.0, 0.24),
        new THREE.MeshStandardMaterial({ map: createFacadeTexture('#F8FAFC', '#1D4ED8'), roughness: 0.78 })
      );
      backWall.position.set(0, 1.5, -3.2);
      scene.add(backWall);

      for (const ch of scenarioCharacters) {
        const av = buildCompositeAvatar(ch.color, ch.name === 'You' ? scenarioPose : 'neutral');
        av.position.set(ch.x, 0, ch.z);
        av.lookAt(0, 0, 0.8);
        scene.add(av);
      }
    }

    // Smooth on-demand render loop with walking animation & software WebGL safety
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (gl && typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) return;
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 70);
            }
          };
          frameId = window.setTimeout(poll, 5);
          return;
        }
      } catch {
        // fallback below
      }
      frameId = window.setTimeout(cb, 70);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        if (playerAvatar) {
          const dist = playerAvatar.position.distanceTo(targetAvatarPos);
          if (dist > 0.1) {
            playerAvatar.lookAt(targetAvatarPos.x, 0, targetAvatarPos.z);
            playerAvatar.position.lerp(targetAvatarPos, 0.16);
            walkPhase += 0.45;
            const parts = playerAvatar.userData.animParts;
            if (parts) {
              parts.leftLegGrp.rotation.x = Math.sin(walkPhase) * 0.45;
              parts.rightLegGrp.rotation.x = -Math.sin(walkPhase) * 0.45;
              parts.leftArm.rotation.x = -Math.sin(walkPhase) * 0.35;
              parts.rightArm.rotation.x = Math.sin(walkPhase) * 0.35;
            }
            renderDirty = true;
          } else {
            const parts = playerAvatar.userData.animParts;
            if (parts) {
              parts.leftLegGrp.rotation.x = 0;
              parts.rightLegGrp.rotation.x = 0;
              parts.leftArm.rotation.x = 0;
              parts.rightArm.rotation.x = 0;
            }
          }
        }
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('change', requestRender);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickables, true);
      if (hits.length > 0) {
        let cur: THREE.Object3D | null = hits[0].object;
        while (
          cur &&
          !cur.userData.periodId &&
          !cur.userData.locationId &&
          !cur.userData.objectId &&
          !cur.userData.portalDest
        ) {
          cur = cur.parent;
        }
        if (cur?.userData.portalDest) {
          onPortalActivateRef.current?.(cur.userData.portalDest);
        } else if (cur?.userData.periodId) {
          onSelectPeriodRef.current?.(cur.userData.periodId);
          onSelectLocRef.current?.(cur.userData.periodId);
        } else if (cur?.userData.objectId) {
          onSelectObjRef.current?.(cur.userData.objectId);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((mode !== 'academy' && mode !== 'world') || !playerAvatar) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      const step = mode === 'world' ? 1.4 : 2.2;
      let moved = false;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { targetAvatarPos.z -= step; moved = true; }
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { targetAvatarPos.z += step; moved = true; }
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { targetAvatarPos.x -= step; moved = true; }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { targetAvatarPos.x += step; moved = true; }
      if (moved) {
        const limit = mode === 'world' ? 11 : 26;
        targetAvatarPos.x = THREE.MathUtils.clamp(targetAvatarPos.x, -limit, limit);
        targetAvatarPos.z = THREE.MathUtils.clamp(targetAvatarPos.z, -limit, limit);

        // Live Blue <-> Orange Portal Teleportation inside Creative Worlds!
        if (mode === 'world') {
          const blueP = objects.find((o) => o.type === 'portal_blue');
          const orangeP = objects.find((o) => o.type === 'portal_orange');
          if (blueP && orangeP) {
            if (Math.hypot(targetAvatarPos.x - blueP.x, targetAvatarPos.z - blueP.z) < 1.35) {
              targetAvatarPos.set(orangeP.x, orangeP.y, orangeP.z + 1.5);
              playerAvatar.position.set(orangeP.x, orangeP.y, orangeP.z + 1.5);
              setPortalNotice('Warped through Blue Portal -> Orange Portal!');
              window.setTimeout(() => setPortalNotice(null), 2600);
            } else if (Math.hypot(targetAvatarPos.x - orangeP.x, targetAvatarPos.z - orangeP.z) < 1.35) {
              targetAvatarPos.set(blueP.x, blueP.y, blueP.z + 1.5);
              playerAvatar.position.set(blueP.x, blueP.y, blueP.z + 1.5);
              setPortalNotice('Warped through Orange Portal -> Blue Portal!');
              window.setTimeout(() => setPortalNotice(null), 2600);
            }
          }
        }
        setAvatarPos({ x: Math.round(targetAvatarPos.x * 10) / 10, z: Math.round(targetAvatarPos.z * 10) / 10 });
        requestRender();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 760;
      const h = container.clientHeight || 460;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      envTex.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          const disposeMat = (mt: THREE.Material) => {
            const std = mt as THREE.MeshStandardMaterial;
            std.map?.dispose();
            mt.dispose();
          };
          if (Array.isArray(m.material)) m.material.forEach(disposeMat);
          else if (m.material) disposeMat(m.material);
        }
      });
      renderer.dispose();
    };
  }, [
    mode,
    prefer2D,
    graphicsQuality,
    JSON.stringify(agendaRooms),
    activePeriodId,
    nextPeriodId,
    activeClassroom?.id,
    activeClassroom?.title,
    activeClassroom?.academyLocation,
    schoolName,
    visionStatement,
    avatarConfig?.outfitColor,
    avatarConfig?.skinTone,
    avatarConfig?.hairColor,
    wallColor,
    floorStyle,
    lightingMode,
    palette.ground,
    palette.sky,
    palette.accent,
    JSON.stringify(objects),
    JSON.stringify(visitors),
    hostAvatar?.displayName,
    hostAvatar?.outfitColor,
    achievementCount,
    connectedBedroom?.wallColor,
    connectedBedroom?.ownerName,
    warpTrigger,
    selectedObjectId,
    selectedLocationId,
    scenarioTheme,
    JSON.stringify(scenarioCharacters),
    scenarioPose,
    cameraPreset,
  ]);

  // Accessible 2D Spatial Explorer fallback
  if (prefer2D || webglError) {
    return (
      <div className={`relative w-full ${heightClass} rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-5 overflow-auto`}>
        <div className="mb-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Accessible 2D Spatial View · Reduced-Motion Safe</p>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">{titleBadge || schoolName}</h3>
        </div>
        {mode === 'academy' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {agendaRooms.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onSelectPeriod?.(entry.id)}
                className={`text-left p-3.5 rounded-xl border min-h-[56px] ${
                  activePeriodId === entry.id
                    ? 'border-[#1D4ED8] bg-blue-50/70 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                }`}
              >
                <div className="text-xs font-mono text-slate-500">
                  Period {entry.periodNum} · {entry.startTime}–{entry.endTime}
                </div>
                <div className="text-sm font-semibold mt-0.5">{entry.title}</div>
                <div className="text-xs text-slate-500 mt-0.5">{entry.academyLocation}</div>
              </button>
            ))}
          </div>
        ) : mode === 'classroom' && activeClassroom ? (
          <div className="p-5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2">
            <div className="text-xs font-mono text-[#1D4ED8]">{activeClassroom.academyLocation}</div>
            <h4 className="font-display text-xl font-bold">{activeClassroom.title}</h4>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Period {activeClassroom.periodNum} ({activeClassroom.startTime} – {activeClassroom.endTime})
              {activeClassroom.teacherName ? ` · Teacher: ${activeClassroom.teacherName}` : ''}
            </p>
            {visionStatement && <p className="text-xs text-emerald-700 dark:text-emerald-400 pt-2">Vision: {visionStatement}</p>}
          </div>
        ) : mode === 'scenario' ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
            {scenarioCharacters.map((ch) => (
              <div key={ch.name} className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                <div className="w-10 h-10 rounded-full mb-2" style={{ backgroundColor: ch.color }} />
                <div className="font-semibold text-sm">{ch.name}</div>
                <div className="text-xs text-slate-500">{ch.role} · Pose: {ch.name === 'You' ? scenarioPose : 'listening'}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {objects.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => onSelectObject?.(o.id)}
                className={`text-left p-3 rounded-lg border min-h-[44px] ${
                  selectedObjectId === o.id
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/10'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                }`}
              >
                <div className="text-sm font-semibold">{o.label}</div>
                <div className="text-xs font-mono text-slate-500 mt-1">
                  ({o.x.toFixed(1)}, {o.z.toFixed(1)})
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`relative w-full ${heightClass} rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-900`}>
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {titleBadge && (
        <div className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded-lg bg-slate-900/90 text-white text-xs font-medium pointer-events-none">
          {titleBadge}
        </div>
      )}

      {portalNotice && (
        <div className="absolute top-3 right-3 z-10 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold flex items-center gap-1.5 pointer-events-none shadow-lg">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{portalNotice}</span>
        </div>
      )}

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="px-3 py-1 rounded-t-lg bg-slate-900/90 text-white text-xs font-medium flex items-center gap-1.5 border border-b-0 border-white/15"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? 'Show Camera Controls' : 'Hide Controls'}</span>
        </button>

        {!dockCollapsed && (
          <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-900/92 text-white border border-white/15 text-xs">
            <span className="flex items-center gap-1 text-slate-300 pr-1">
              {mode === 'classroom' ? <DoorOpen className="w-3.5 h-3.5" /> : <Compass className="w-3.5 h-3.5" />}
              {mode === 'academy'
                ? 'Click Any Classroom or Home Portal · WASD Walk'
                : mode === 'classroom'
                ? 'Inside Your Classroom · Drag to Look Around'
                : mode === 'bedroom'
                ? 'Click Blue/Orange Wall Portals or Furniture · Drag to Orbit'
                : mode === 'world'
                ? 'WASD Walk & Warp Blue/Orange Portals · Click Bedroom Core to Enter'
                : 'Drag to Orbit · Scroll to Zoom'}
            </span>
            <div className="flex items-center gap-1">
              {(['iso', 'front', 'top'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setCameraPreset(p)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    cameraPreset === p ? 'bg-[#1D4ED8] text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    {p === 'iso' ? <Eye className="w-3 h-3" /> : <RotateCw className="w-3 h-3" />}
                    {p === 'iso' ? '3D View' : p === 'front' ? 'Front' : 'Aerial'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
