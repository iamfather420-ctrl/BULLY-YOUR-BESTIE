import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Coins,
  Compass,
  Eraser,
  Film,
  Layers,
  Pause,
  Pencil,
  Play,
  Plus,
  Presentation,
  Radio,
  Save,
  ShoppingBag,
  Sparkles,
  Trash2,
  Tv,
  Undo2,
  UserCircle2,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { apiFetch } from '../api';
import { buildCompositeAvatar } from './ThreeWorldEngine';
import { handleSpotlightLeave, handleSpotlightMove, playUiTone, triggerCelebrationBurst } from '../interactionFx';
import type {
  AuthUser,
  AvatarConfig,
  BroadcastScene,
  ClassroomWhiteboard,
  EconomyLedgerEntry,
  SavedOutfitPreset,
  SchoolVideoBoardItem,
  ShopCatalogItem,
  StoryChapter,
  StudentMission,
  TeacherVideoLesson,
  VideoLessonCheckpoint,
  VideoLessonScene,
  WhiteboardStroke,
} from '../../shared/types';

/* ============================================================================
 * 1. LIVE 3D AVATAR PREVIEW STAGE (Reuses ThreeWorldEngine composite character)
 * ========================================================================== */
const AvatarPreview3D: React.FC<{
  avatar: Partial<AvatarConfig>;
  heightClass?: string;
}> = ({ avatar, heightClass = 'h-[420px]' }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setFallback(true);
      return;
    }

    const w = container.clientWidth || 420;
    const h = container.clientHeight || 420;
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0E1330');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 40);
    camera.position.set(0.35, 1.55, 3.1);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.98, 0);
    controls.minDistance = 1.9;
    controls.maxDistance = 4.6;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.minPolarAngle = Math.PI * 0.24;

    // 3-point console studio lighting
    const hemi = new THREE.HemisphereLight('#C7D2FE', '#1E1B4B', 0.9);
    const keyLight = new THREE.DirectionalLight('#FFFFFF', 2.0);
    keyLight.position.set(3.2, 5.2, 3.8);
    keyLight.castShadow = true;
    const rimLight = new THREE.DirectionalLight('#8B5CF6', 1.25);
    rimLight.position.set(-3.0, 2.8, -2.5);
    const fillLight = new THREE.DirectionalLight('#38BDF8', 0.65);
    fillLight.position.set(2.5, 1.8, -2.2);
    scene.add(hemi, keyLight, rimLight, fillLight);

    // Sculpted console pedestal with illuminated ring
    const pedBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.08, 0.14, 36),
      new THREE.MeshStandardMaterial({ color: '#1E1B4B', roughness: 0.3, metalness: 0.65 })
    );
    pedBase.position.y = -0.07;
    pedBase.receiveShadow = true;
    const pedRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.96, 0.024, 10, 48),
      new THREE.MeshStandardMaterial({ color: '#818CF8', emissive: '#6366F1', emissiveIntensity: 0.95 })
    );
    pedRing.rotation.x = Math.PI / 2;
    pedRing.position.y = 0.01;
    scene.add(pedBase, pedRing);

    const avatarMesh = buildCompositeAvatar(
      avatar.outfitColor || '#4F46E5',
      avatar.pose || 'confident',
      avatar.skinTone || '#D8A382',
      avatar.hairColor || '#2D241E',
      avatar
    );
    scene.add(avatarMesh);

    let disposed = false;
    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      if (disposed) return;
      const t = clock.getElapsedTime();
      const parts = avatarMesh.userData.animParts;
      if (parts?.torso) {
        parts.torso.scale.y = 1 + Math.sin(t * 2.2) * 0.015;
      }
      if (parts?.headGroup) {
        parts.headGroup.rotation.y = Math.sin(t * 0.8) * 0.14;
      }
      if (avatar.pose === 'wave' && parts?.rightArm) {
        parts.rightArm.rotation.z = -2.4 + Math.sin(t * 6.5) * 0.25;
      }
      controls.update();
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    animate();

    const onResize = () => {
      if (disposed || !container) return;
      const nw = container.clientWidth || 420;
      const nh = container.clientHeight || 420;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, [
    avatar.skinTone,
    avatar.hairStyle,
    avatar.hairColor,
    avatar.faceExpression,
    avatar.outfitStyle,
    avatar.outfitColor,
    avatar.bottomStyle,
    avatar.bottomColor,
    avatar.shoeStyle,
    avatar.shoeColor,
    avatar.accessory,
    avatar.pose,
  ]);

  if (fallback) {
    return (
      <div className={`${heightClass} rounded-2xl bg-[#0E1330] border border-violet-500/30 flex items-center justify-center p-6 text-center text-sm text-indigo-200`}>
        3D Avatar Studio Preview Active · Customize options on the right to update your character across all worlds.
      </div>
    );
  }

  return (
    <div className={`relative w-full ${heightClass} rounded-2xl border border-violet-400/30 overflow-hidden bg-[#0E1330]`}>
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-[#0B0F26]/90 border border-violet-400/30 text-[11px] text-indigo-200 pointer-events-none">
        Drag to Rotate 360° · Scroll to Zoom · Syncs to Campus, Classroom & Bedroom
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. AVATAR & MULTI-OUTFIT STUDIO VIEW
 * ========================================================================== */
const SKIN_SWATCHES = ['#F5D0B5', '#E8B898', '#D8A382', '#B97A57', '#8D5524', '#5C3A21'];
const HAIR_COLORS = ['#1C1917', '#2D241E', '#6B3E26', '#B45309', '#D97706', '#4338CA', '#7C3AED', '#E2E8F0'];
const OUTFIT_COLORS = ['#4F46E5', '#7C3AED', '#1D4ED8', '#0F766E', '#DC2626', '#D97706', '#0F172A', '#EC4899'];
const BOTTOM_COLORS = ['#1E293B', '#0F172A', '#312E81', '#334155', '#57534E', '#78350F'];
const SHOE_COLORS = ['#F8FAFC', '#0F172A', '#4F46E5', '#DC2626', '#10B981', '#F59E0B'];

export const AvatarStudioView: React.FC<{
  onRefreshDashboard?: () => void;
}> = ({ onRefreshDashboard }) => {
  const [avatar, setAvatar] = useState<AvatarConfig | null>(null);
  const [outfits, setOutfits] = useState<SavedOutfitPreset[]>([]);
  const [presetName, setPresetName] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const res = await apiFetch<{ avatar: AvatarConfig; outfits: SavedOutfitPreset[] }>('/api/game/avatar');
      setAvatar(res.avatar);
      setOutfits(res.outfits || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load Avatar Studio.');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const saveAvatar = async (ev?: React.MouseEvent<HTMLButtonElement>) => {
    if (!avatar) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch<{ ok: boolean; updatedAt: string }>('/api/game/avatar', {
        method: 'PUT',
        body: JSON.stringify(avatar),
      });
      playUiTone('success');
      if (ev) triggerCelebrationBurst(ev.currentTarget, 'sky');
      setMsg('3D Avatar saved and synced across Virtual Academy, Classroom, Bedroom, and Worlds!');
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save avatar.');
    } finally {
      setSaving(false);
    }
  };

  const savePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!avatar || presetName.trim().length < 2) return;
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/api/game/outfits', {
        method: 'POST',
        body: JSON.stringify({
          slotName: presetName.trim(),
          skinTone: avatar.skinTone,
          outfitStyle: avatar.outfitStyle,
          outfitColor: avatar.outfitColor,
          bottomStyle: avatar.bottomStyle || 'jeans',
          bottomColor: avatar.bottomColor || '#1E293B',
          shoeStyle: avatar.shoeStyle || 'sneakers',
          shoeColor: avatar.shoeColor || '#F8FAFC',
          accessory: avatar.accessory,
          hairStyle: avatar.hairStyle,
          hairColor: avatar.hairColor,
          faceExpression: avatar.faceExpression || 'friendly',
          pose: avatar.pose || 'confident',
        }),
      });
      setPresetName('');
      playUiTone('success');
      setMsg('New outfit preset saved to your wardrobe!');
      await loadData();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to save outfit preset.');
    }
  };

  const equipPreset = async (id: string) => {
    setErr(null);
    try {
      await apiFetch(`/api/game/outfits/${id}/equip`, { method: 'POST' });
      playUiTone('tap');
      setMsg('Outfit equipped and synced across all 3D spaces!');
      await loadData();
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to equip preset.');
    }
  };

  const deletePreset = async (id: string) => {
    setErr(null);
    try {
      await apiFetch(`/api/game/outfits/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to remove preset.');
    }
  };

  if (!avatar) {
    return <div className="p-6 text-sm text-indigo-200">Loading 3D Avatar & Outfit Studio...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-violet-400">
            Realistic 3D Character Identity · Persistent Wardrobe Across Every World & Classroom
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            3D Avatar & Multi-Outfit Studio
          </h1>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={(e) => saveAvatar(e)}
          className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-bold inline-flex items-center gap-2 min-h-[44px]"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Syncing Avatar...' : 'Save & Sync 3D Avatar'}</span>
        </button>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-5">
          <AvatarPreview3D avatar={avatar} heightClass="h-[440px]" />

          {/* Saved Outfits Wardrobe */}
          <div className="byb-glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCircle2 className="w-4 h-4 text-violet-400" />
                Saved Outfit Presets ({outfits.length})
              </h2>
            </div>

            <form onSubmit={savePreset} className="flex gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Name current look (e.g., Friday Spirit Fit)"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center gap-1 min-h-[40px]"
              >
                <Plus className="w-3.5 h-3.5" /> Save Look
              </button>
            </form>

            <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
              {outfits.map((preset) => (
                <div
                  key={preset.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F26]/90 border border-slate-200 dark:border-violet-400/20 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-5 h-5 rounded-md border border-white/30 shrink-0"
                      style={{ backgroundColor: preset.outfitColor }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{preset.slotName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-indigo-200/75 capitalize">
                        {preset.outfitStyle} · {preset.bottomStyle} · {preset.accessory}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => equipPreset(preset.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold"
                    >
                      Equip
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePreset(preset.id)}
                      aria-label={`Delete ${preset.slotName}`}
                      className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Customization Controls */}
        <div className="lg:col-span-7 byb-glass-panel rounded-2xl p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Skin Tone</label>
              <div className="flex flex-wrap gap-2">
                {SKIN_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, skinTone: hex })}
                    className={`w-8 h-8 rounded-lg border-2 ${
                      avatar.skinTone === hex ? 'border-violet-400 scale-110' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Skin tone ${hex}`}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Hair Color</label>
              <div className="flex flex-wrap gap-2">
                {HAIR_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, hairColor: hex })}
                    className={`w-8 h-8 rounded-lg border-2 ${
                      avatar.hairColor === hex ? 'border-violet-400 scale-110' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Hair color ${hex}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Hairstyle</label>
              <div className="grid grid-cols-4 gap-1.5">
                {(['short', 'curly', 'braids', 'bob', 'bun', 'waves', 'locs', 'spiky'] as const).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, hairStyle: h })}
                    className={`px-2 py-2 rounded-lg text-xs font-semibold capitalize border ${
                      avatar.hairStyle === h
                        ? 'bg-violet-600 text-white border-violet-400'
                        : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                    }`}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Facial Expression</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['friendly', 'confident', 'curious', 'focused', 'joyful'] as const).map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, faceExpression: ex })}
                    className={`px-2 py-2 rounded-lg text-xs font-semibold capitalize border ${
                      (avatar.faceExpression || 'friendly') === ex
                        ? 'bg-violet-600 text-white border-violet-400'
                        : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                    }`}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Top / Outfit Style</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['hoodie', 'varsity', 'blazer', 'jacket', 'sweater', 'sport', 'artist'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, outfitStyle: st })}
                    className={`px-2 py-2 rounded-lg text-xs font-semibold capitalize border ${
                      avatar.outfitStyle === st
                        ? 'bg-indigo-600 text-white border-indigo-400'
                        : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Outfit Color</label>
              <div className="flex flex-wrap gap-2">
                {OUTFIT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, outfitColor: hex })}
                    className={`w-8 h-8 rounded-lg border-2 ${
                      avatar.outfitColor === hex ? 'border-sky-300 scale-110' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Outfit color ${hex}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Bottoms & Color</label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(['jeans', 'joggers', 'cargo', 'shorts', 'skirt'] as const).map((bt) => (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, bottomStyle: bt })}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold capitalize border ${
                      (avatar.bottomStyle || 'jeans') === bt
                        ? 'bg-indigo-600 text-white border-indigo-400'
                        : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                    }`}
                  >
                    {bt}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {BOTTOM_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, bottomColor: hex })}
                    className={`w-7 h-7 rounded-lg border-2 ${
                      (avatar.bottomColor || '#1E293B') === hex ? 'border-sky-300 scale-110' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Shoes & Color</label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(['sneakers', 'hightops', 'boots', 'loafers'] as const).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, shoeStyle: sh })}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold capitalize border ${
                      (avatar.shoeStyle || 'sneakers') === sh
                        ? 'bg-indigo-600 text-white border-indigo-400'
                        : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                    }`}
                  >
                    {sh}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {SHOE_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, shoeColor: hex })}
                    className={`w-7 h-7 rounded-lg border-2 ${
                      (avatar.shoeColor || '#F8FAFC') === hex ? 'border-sky-300 scale-110' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">3D Accessory</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['none', 'glasses', 'headphones', 'cap', 'backpack', 'smartwatch'] as const).map((acc) => (
                  <button
                    key={acc}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, accessory: acc })}
                    className={`px-2 py-2 rounded-lg text-xs font-semibold capitalize border ${
                      avatar.accessory === acc
                        ? 'bg-violet-600 text-white border-violet-400'
                        : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                    }`}
                  >
                    {acc}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-indigo-200 mb-2">Animation Pose</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['idle', 'confident', 'wave', 'celebrate', 'study'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setAvatar({ ...avatar, pose: p })}
                    className={`px-2 py-2 rounded-lg text-xs font-semibold capitalize border ${
                      (avatar.pose || 'confident') === p
                        ? 'bg-sky-600 text-white border-sky-400'
                        : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. SERVER-VALIDATED VIRTUAL ECONOMY, SHOP & INVENTORY VIEW
 * ========================================================================== */
export const ShopAndInventoryView: React.FC<{
  onRefreshDashboard?: () => void;
}> = ({ onRefreshDashboard }) => {
  const [credits, setCredits] = useState(0);
  const [items, setItems] = useState<ShopCatalogItem[]>([]);
  const [ledger, setLedger] = useState<EconomyLedgerEntry[]>([]);
  const [category, setCategory] = useState<'all' | ShopCatalogItem['category']>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadShop = async () => {
    try {
      const res = await apiFetch<{ credits: number; items: ShopCatalogItem[]; ledger: EconomyLedgerEntry[] }>('/api/game/shop');
      setCredits(res.credits ?? 0);
      setItems(res.items || []);
      setLedger(res.ledger || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load shop.');
    }
  };

  useEffect(() => {
    loadShop();
  }, []);

  const buyItem = async (item: ShopCatalogItem, ev: React.MouseEvent<HTMLButtonElement>) => {
    setBusyKey(item.itemKey);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ ok: boolean; itemName: string; balanceAfter: number }>('/api/game/shop/purchase', {
        method: 'POST',
        body: JSON.stringify({ itemKey: item.itemKey }),
      });
      setCredits(res.balanceAfter);
      playUiTone('success');
      triggerCelebrationBurst(ev.currentTarget, 'gold');
      setMsg(`Unlocked ${res.itemName}! New balance: ${res.balanceAfter} CR.`);
      await loadShop();
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Purchase could not be completed.');
    } finally {
      setBusyKey(null);
    }
  };

  const equipItem = async (itemKey: string) => {
    setBusyKey(itemKey);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch<{ ok: boolean; itemKey: string }>(`/api/game/inventory/${itemKey}/equip`, { method: 'POST' });
      playUiTone('tap');
      setMsg('Item equipped and synced to your 3D Avatar / Bedroom!');
      await loadShop();
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to equip item.');
    } finally {
      setBusyKey(null);
    }
  };

  const filtered = category === 'all' ? items : items.filter((i) => i.category === category);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-violet-400">
            Server-Validated Virtual Economy · Unlock Outfits, 3D Furniture & Bonus Spaces
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            Campus Shop & Inventory
          </h1>
        </div>
        <div className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-900/90 to-violet-900/90 border border-amber-400/40 text-white flex items-center gap-2.5 shadow-lg">
          <Coins className="w-5 h-5 text-amber-300" />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-indigo-200">Available Credits</div>
            <div className="font-mono text-lg font-extrabold text-amber-300 tabular-nums">{credits} CR</div>
          </div>
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', 'All Items'],
            ['outfit', 'Outfits'],
            ['accessory', '3D Accessories'],
            ['furniture', '3D Bedroom Furniture'],
            ['room_unlock', 'Room Unlocks'],
            ['collectible', 'Collectibles'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setCategory(key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border min-h-[38px] ${
              category === key
                ? 'byb-glossy-btn text-white border-violet-400'
                : 'border-slate-300 dark:border-violet-400/25 text-slate-700 dark:text-indigo-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((item) => (
          <div
            key={item.itemKey}
            onMouseMove={handleSpotlightMove}
            onMouseLeave={handleSpotlightLeave}
            className="byb-glass-panel byb-interactive-card rounded-2xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-violet-400">
                  {item.category.replace('_', ' ')} · {item.rarity}
                </span>
                <span className="font-mono text-xs font-bold text-amber-500 dark:text-amber-300 tabular-nums">
                  {item.priceCredits} CR
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <span
                  className="w-8 h-8 rounded-lg border border-white/25 shrink-0 flex items-center justify-center"
                  style={{ backgroundColor: item.previewColor }}
                >
                  <ShoppingBag className="w-4 h-4 text-white" />
                </span>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{item.name}</h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-indigo-200/80 leading-relaxed">{item.description}</p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-violet-400/20">
              {item.owned ? (
                <button
                  type="button"
                  disabled={busyKey === item.itemKey}
                  onClick={() => equipItem(item.itemKey)}
                  className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold min-h-[38px]"
                >
                  {item.equipped ? 'Equipped · Re-Apply' : 'Owned · Equip / Place Now'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey === item.itemKey || credits < item.priceCredits}
                  onClick={(e) => buyItem(item, e)}
                  className={`w-full py-2 rounded-xl text-xs font-bold min-h-[38px] ${
                    credits >= item.priceCredits
                      ? 'byb-glossy-btn text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {credits >= item.priceCredits ? `Purchase (${item.priceCredits} CR)` : `Need ${item.priceCredits - credits} More CR`}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Economy Ledger */}
      <div className="byb-glass-panel rounded-2xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Credit Transaction Ledger ({ledger.length})
        </h2>
        {ledger.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-indigo-200/75">
            Earn credits through automatic teacher-verified classroom attendance, story chapters, missions, and teacher video lessons!
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-violet-400/15 text-xs">
            {ledger.slice(0, 8).map((entry) => (
              <div key={entry.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">{entry.reason}</span>
                  <span className="text-slate-500 ml-2 font-mono text-[10px]">
                    {entry.createdAt.replace('T', ' ').slice(0, 16)}
                  </span>
                </div>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    entry.deltaCredits >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                  }`}
                >
                  {entry.deltaCredits >= 0 ? `+${entry.deltaCredits}` : entry.deltaCredits} CR (Bal: {entry.balanceAfter})
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. DYNAMIC BRANCHING STORY & MISSION ENGINE VIEW
 * ========================================================================== */
export const StoryAndMissionsView: React.FC<{
  onRefreshDashboard?: () => void;
}> = ({ onRefreshDashboard }) => {
  const [chapters, setChapters] = useState<StoryChapter[]>([]);
  const [missions, setMissions] = useState<StudentMission[]>([]);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [replyBanner, setReplyBanner] = useState<{ npcName: string; mood: string; reply: string; reward: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadStories = async () => {
    try {
      const res = await apiFetch<{ chapters: StoryChapter[]; missions: StudentMission[] }>('/api/game/stories');
      setChapters(res.chapters || []);
      setMissions(res.missions || []);
      if (!activeChapterId && res.chapters?.[0]?.id) {
        setActiveChapterId(res.chapters[0].id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load Story & Mission Engine.');
    }
  };

  useEffect(() => {
    loadStories();
  }, []);

  const chooseOption = async (chapter: StoryChapter, choiceId: string, ev: React.MouseEvent<HTMLButtonElement>) => {
    setErr(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        choice: { npcMood: string; npcReply: string; outcomeSummary: string };
        xpAwarded: number;
        creditsAwarded: number;
      }>(`/api/game/stories/${chapter.id}/choice`, {
        method: 'POST',
        body: JSON.stringify({ choiceId }),
      });
      playUiTone('success');
      triggerCelebrationBurst(ev.currentTarget, 'sky');
      setReplyBanner({
        npcName: chapter.npcName,
        mood: res.choice?.npcMood || 'warm',
        reply: res.choice?.npcReply || 'Thank you for making a thoughtful choice!',
        reward: res.xpAwarded > 0 ? `+${res.xpAwarded} XP · +${res.creditsAwarded} CR` : 'Choice updated!',
      });
      await loadStories();
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to submit story choice.');
    }
  };

  const claimMission = async (missionId: string, ev: React.MouseEvent<HTMLButtonElement>) => {
    setErr(null);
    try {
      const res = await apiFetch<{ xpAwarded: number; creditsAwarded: number }>(
        `/api/game/missions/${missionId}/complete`,
        {
          method: 'POST',
        }
      );
      playUiTone('success');
      triggerCelebrationBurst(ev.currentTarget, 'emerald');
      setMsg(`Mission completed! +${res.xpAwarded} XP and +${res.creditsAwarded} Credits earned.`);
      await loadStories();
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to complete mission.');
    }
  };

  const activeChapter = chapters.find((c) => c.id === activeChapterId) || chapters[0] || null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold text-violet-400">
          Interactive Branching Chapters · Expressive Character Reactions · Live XP & Credit Missions
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
          Story & Mission Engine
        </h1>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Story Chapter Stage */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap gap-2">
            {chapters.map((ch, idx) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setActiveChapterId(ch.id);
                  setReplyBanner(null);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border min-h-[40px] inline-flex items-center gap-1.5 ${
                  activeChapter?.id === ch.id
                    ? 'byb-glossy-btn text-white border-violet-400'
                    : 'border-slate-300 dark:border-violet-400/25 text-slate-700 dark:text-indigo-200'
                }`}
              >
                {ch.completedAt && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />}
                <span>Ch. {idx + 1}: {ch.title}</span>
              </button>
            ))}
          </div>

          {activeChapter && (
            <div className="byb-glass-panel rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-violet-400">
                    {activeChapter.location} · Featuring {activeChapter.npcName} ({activeChapter.npcRole})
                  </div>
                  <h2 className="font-display text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {activeChapter.title}
                  </h2>
                </div>
                <span className="text-xs font-mono font-bold text-amber-400">
                  +{activeChapter.choices[0]?.xpReward ?? 25} XP · +{activeChapter.choices[0]?.creditReward ?? 12} CR
                </span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F26]/90 border border-slate-200 dark:border-violet-400/25 text-sm text-slate-800 dark:text-indigo-100 leading-relaxed">
                {activeChapter.scenePrompt}
              </div>

              {replyBanner && (
                <div className="p-4 rounded-xl bg-violet-950/60 border border-violet-400/50 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-violet-200">
                    <span>{replyBanner.npcName} ({replyBanner.mood})</span>
                    <span className="font-mono text-emerald-300">{replyBanner.reward}</span>
                  </div>
                  <p className="text-sm text-white leading-relaxed">“{replyBanner.reply}”</p>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-500 dark:text-indigo-200">
                  Choose Your Response & Shape the Scene:
                </div>
                {activeChapter.choices.map((choice) => {
                  const isPicked = activeChapter.completedChoiceId === choice.id;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={(e) => chooseOption(activeChapter, choice.id, e)}
                      className={`w-full text-left p-4 rounded-xl border transition-all ${
                        isPicked
                          ? 'bg-indigo-600/25 border-violet-400 text-slate-900 dark:text-white'
                          : 'bg-white dark:bg-[#0D1330] border-slate-200 dark:border-violet-400/20 hover:border-violet-400 text-slate-800 dark:text-indigo-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold">{choice.label}</span>
                        <span className="text-[11px] font-mono text-violet-400 shrink-0 capitalize">
                          +{choice.xpReward} XP · {choice.npcMood}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-indigo-200/75 mt-1">{choice.outcomeSummary}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Cross-System Mission Board */}
        <div className="lg:col-span-5 byb-glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Compass className="w-5 h-5 text-violet-400" />
              Active Missions ({missions.filter((m) => m.status === 'completed').length}/{missions.length})
            </h2>
          </div>

          <div className="space-y-3">
            {missions.map((m) => (
              <div
                key={m.id}
                className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F26]/90 border border-slate-200 dark:border-violet-400/20 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-mono uppercase text-violet-400">{m.category}</div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">{m.title}</div>
                  </div>
                  <span className="font-mono text-xs font-bold text-amber-500 dark:text-amber-300 shrink-0">
                    +{m.xpReward} XP · +{m.creditReward} CR
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-indigo-200/80">{m.description}</p>
                {m.status === 'completed' ? (
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" /> Completed & Rewarded
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => claimMission(m.id, e)}
                    className="w-full py-2 rounded-lg byb-glossy-btn text-white text-xs font-bold min-h-[36px]"
                  >
                    Mark Objective Complete & Claim Reward
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. INTERACTIVE CLASSROOM WHITEBOARD VIEW (Live Drawing + Diagrams + Notes)
 * ========================================================================== */
function renderDiagramSvg(diagramKey: string) {
  if (diagramKey === 'fraction-bars') {
    return (
      <svg viewBox="0 0 420 110" className="w-full h-28 rounded-xl bg-[#0B0F26] border border-violet-400/25 p-2">
        <text x="12" y="20" fill="#A5B4FC" fontSize="11" fontWeight="bold">Equivalent Fractions Visual Bar (2/3 = 4/6)</text>
        <rect x="12" y="30" width="128" height="26" fill="#4F46E5" rx="4" />
        <rect x="144" y="30" width="128" height="26" fill="#4F46E5" rx="4" />
        <rect x="276" y="30" width="128" height="26" fill="#1E293B" rx="4" />
        <text x="68" y="47" fill="#FFFFFF" fontSize="11" fontWeight="bold">1/3</text>
        <text x="200" y="47" fill="#FFFFFF" fontSize="11" fontWeight="bold">1/3</text>
        <text x="332" y="47" fill="#94A3B8" fontSize="11">1/3</text>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <g key={i}>
            <rect x={12 + i * 66} y="66" width="62" height="26" fill={i < 4 ? '#0EA5E9' : '#1E293B'} rx="4" />
            <text x={32 + i * 66} y="83" fill="#FFFFFF" fontSize="10" fontWeight="bold">1/6</text>
          </g>
        ))}
      </svg>
    );
  }
  if (diagramKey === 'bridge-truss') {
    return (
      <svg viewBox="0 0 420 110" className="w-full h-28 rounded-xl bg-[#0B0F26] border border-violet-400/25 p-2">
        <text x="12" y="18" fill="#6EE7B7" fontSize="11" fontWeight="bold">Warren Truss Load Distribution Diagram</text>
        <line x1="30" y1="86" x2="390" y2="86" stroke="#38BDF8" strokeWidth="4" />
        <line x1="75" y1="32" x2="345" y2="32" stroke="#818CF8" strokeWidth="4" />
        <polyline points="30,86 75,32 120,86 165,32 210,86 255,32 300,86 345,32 390,86" fill="none" stroke="#FBBF24" strokeWidth="3" />
        <text x="165" y="102" fill="#CBD5E1" fontSize="10">Tension (Bottom) · Compression (Top)</text>
      </svg>
    );
  }
  if (diagramKey === 'story-arc') {
    return (
      <svg viewBox="0 0 420 110" className="w-full h-28 rounded-xl bg-[#0B0F26] border border-violet-400/25 p-2">
        <text x="12" y="18" fill="#FDE68A" fontSize="11" fontWeight="bold">Narrative Plot Structure Arc</text>
        <path d="M 24 86 L 110 74 L 220 26 L 315 68 L 395 82" fill="none" stroke="#F472B6" strokeWidth="3.5" />
        <text x="20" y="102" fill="#CBD5E1" fontSize="10">Setup</text>
        <text x="195" y="20" fill="#FDE047" fontSize="10" fontWeight="bold">Climax</text>
        <text x="335" y="102" fill="#CBD5E1" fontSize="10">Resolution</text>
      </svg>
    );
  }
  return null;
}

export const ClassroomWhiteboardView: React.FC<{
  user: AuthUser;
}> = ({ user }) => {
  const canEdit = user.role === 'teacher' || user.role === 'school' || user.role === 'admin';
  const [boards, setBoards] = useState<ClassroomWhiteboard[]>([]);
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [notesMarkdown, setNotesMarkdown] = useState('');
  const [assignmentSummary, setAssignmentSummary] = useState('');
  const [diagramKey, setDiagramKey] = useState('fraction-bars');
  const [strokes, setStrokes] = useState<WhiteboardStroke[]>([]);
  const [questions, setQuestions] = useState<Array<{ id: string; prompt: string; hint: string }>>([]);
  const [newQPrompt, setNewQPrompt] = useState('');
  const [newQHint, setNewQHint] = useState('');
  const [brushColor, setBrushColor] = useState('#38BDF8');
  const [brushSize, setBrushSize] = useState(3);
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<WhiteboardStroke | null>(null);

  const loadBoards = async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiFetch<{ whiteboards: ClassroomWhiteboard[] }>('/api/whiteboard/list');
      const list = res.whiteboards || [];
      setBoards(list);
      const target = list.find((b) => b.classroomId === selectedClassroomId) || list[0];
      if (target) {
        setSelectedClassroomId(target.classroomId);
        setLessonTitle(target.lessonTitle);
        setNotesMarkdown(target.notesMarkdown);
        setAssignmentSummary(target.assignmentSummary);
        setDiagramKey(target.activeDiagram || 'none');
        setStrokes(target.drawingStrokes || []);
        setQuestions(target.practiceQuestions || []);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load classroom whiteboards.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBoards();
  }, [user.id]);

  const selectBoard = (board: ClassroomWhiteboard) => {
    setSelectedClassroomId(board.classroomId);
    setLessonTitle(board.lessonTitle);
    setNotesMarkdown(board.notesMarkdown);
    setAssignmentSummary(board.assignmentSummary);
    setDiagramKey(board.activeDiagram || 'none');
    setStrokes(board.drawingStrokes || []);
    setQuestions(board.practiceQuestions || []);
    setMsg(null);
  };

  // Render drawing strokes on HTML5 canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0D1330';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle whiteboard coordinate dots
    ctx.fillStyle = 'rgba(148,163,184,0.18)';
    for (let x = 24; x < canvas.width; x += 28) {
      for (let y = 24; y < canvas.height; y += 28) {
        ctx.fillRect(x, y, 2, 2);
      }
    }

    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    }
  }, [strokes, selectedClassroomId]);

  const getCanvasPoint = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round(((ev.clientX - rect.left) / rect.width) * canvas.width),
      y: Math.round(((ev.clientY - rect.top) / rect.height) * canvas.height),
    };
  };

  const handlePointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canEdit) return;
    const pt = getCanvasPoint(ev);
    const stroke: WhiteboardStroke = {
      color: brushColor,
      width: brushSize,
      points: [pt],
    };
    drawingRef.current = stroke;
    setStrokes((prev) => [...prev, stroke]);
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canEdit || !drawingRef.current) return;
    const pt = getCanvasPoint(ev);
    drawingRef.current.points.push(pt);
    setStrokes((prev) => [...prev.slice(0, -1), { ...drawingRef.current!, points: [...drawingRef.current!.points] }]);
  };

  const handlePointerUp = () => {
    drawingRef.current = null;
  };

  const publishBoard = async () => {
    if (!selectedClassroomId) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/api/whiteboard/${selectedClassroomId}`, {
        method: 'PUT',
        body: JSON.stringify({
          lessonTitle,
          notesMarkdown,
          assignmentSummary,
          activeDiagram: diagramKey,
          drawingStrokes: strokes,
          practiceQuestions: questions,
        }),
      });
      playUiTone('success');
      setMsg('Live Classroom Whiteboard published to enrolled students!');
      await loadBoards();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save whiteboard.');
    } finally {
      setSaving(false);
    }
  };

  const activeBoard = boards.find((b) => b.classroomId === selectedClassroomId) || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-violet-400">
            Classroom-Specific Interactive Learning Surface · {canEdit ? 'Teacher Live Editor Mode' : 'Student Live View'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Presentation className="w-7 h-7 text-violet-400" />
            <span>Interactive Classroom Whiteboard</span>
          </h1>
        </div>
        {canEdit && selectedClassroomId && (
          <button
            type="button"
            disabled={saving}
            onClick={publishBoard}
            className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-bold inline-flex items-center gap-2 min-h-[44px]"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Publishing...' : 'Publish Whiteboard to Class'}</span>
          </button>
        )}
      </div>

      {/* Classroom Switcher */}
      <div className="flex flex-wrap gap-2">
        {boards.map((b) => (
          <button
            key={b.classroomId}
            type="button"
            onClick={() => selectBoard(b)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border min-h-[40px] ${
              selectedClassroomId === b.classroomId
                ? 'byb-glossy-btn text-white border-violet-400'
                : 'border-slate-300 dark:border-violet-400/25 text-slate-700 dark:text-indigo-200'
            }`}
          >
            {b.classroomName} ({b.roomCode})
          </button>
        ))}
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span>{err}</span>
          <button
            type="button"
            onClick={() => void loadBoards()}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !activeBoard && (
        <div className="byb-glass-panel rounded-2xl p-8 text-center text-sm text-slate-400">
          Loading classroom whiteboards...
        </div>
      )}

      {!loading && !err && !activeBoard && (
        <div className="byb-glass-panel rounded-2xl p-8 text-center text-sm text-slate-400">
          No classrooms found for this school yet.
        </div>
      )}

      {activeBoard && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Interactive Canvas + Built-In Visual Diagram */}
          <div className="lg:col-span-7 byb-glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono text-violet-400">
                  {activeBoard.classroomName} · {activeBoard.subject} · Updated by {activeBoard.updatedByName || 'Classroom Teacher'}
                </div>
                {canEdit ? (
                  <input
                    type="text"
                    value={lessonTitle}
                    onChange={(e) => setLessonTitle(e.target.value)}
                    className="mt-1 w-full px-3 py-1.5 rounded-lg border border-violet-400/35 bg-[#0B0F26] text-white font-display font-bold text-base"
                  />
                ) : (
                  <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">{lessonTitle}</h2>
                )}
              </div>
              {canEdit && (
                <div className="flex items-center gap-1.5">
                  {['#38BDF8', '#A78BFA', '#34D399', '#FBBF24', '#F472B6', '#FFFFFF'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setBrushColor(c)}
                      className={`w-6 h-6 rounded-md border-2 ${brushColor === c ? 'border-white scale-110' : 'border-transparent'}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <select
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                    className="px-2 py-1 rounded-lg bg-[#0B0F26] border border-violet-400/30 text-xs text-white"
                  >
                    <option value={2}>Fine</option>
                    <option value={4}>Medium</option>
                    <option value={7}>Marker</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                    className="p-1.5 rounded-lg border border-violet-400/30 text-indigo-200 hover:text-white"
                    title="Undo stroke"
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setStrokes([])}
                    className="p-1.5 rounded-lg border border-rose-400/30 text-rose-300 hover:text-rose-200"
                    title="Clear board"
                  >
                    <Eraser className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {canEdit && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-indigo-200 font-semibold">Visual Diagram:</span>
                {(['fraction-bars', 'bridge-truss', 'story-arc', 'none'] as const).map((dk) => (
                  <button
                    key={dk}
                    type="button"
                    onClick={() => setDiagramKey(dk)}
                    className={`px-2.5 py-1 rounded-lg border capitalize ${
                      diagramKey === dk ? 'bg-violet-600 text-white border-violet-400' : 'border-violet-400/20 text-indigo-200'
                    }`}
                  >
                    {dk.replace('-', ' ')}
                  </button>
                ))}
              </div>
            )}

            {diagramKey !== 'none' && renderDiagramSvg(diagramKey)}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-indigo-200/80">
                <span className="inline-flex items-center gap-1.5">
                  <Pencil className="w-3.5 h-3.5 text-sky-400" />
                  {canEdit ? 'Draw diagrams, equations, or highlights directly below:' : 'Live Teacher Chalk & Sketch Layer:'}
                </span>
                <span className="font-mono">{strokes.length} strokes</span>
              </div>
              <canvas
                ref={canvasRef}
                width={720}
                height={320}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className={`w-full h-[260px] rounded-xl border border-violet-400/35 touch-none ${
                  canEdit ? 'cursor-crosshair' : 'cursor-default'
                }`}
              />
            </div>
          </div>

          {/* Notes, Assignment Anchor & Practice Checkpoints */}
          <div className="lg:col-span-5 space-y-4">
            <div className="byb-glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-sky-400" />
                Lesson Notes & Assignment Focus
              </h3>
              {canEdit ? (
                <>
                  <textarea
                    rows={5}
                    value={notesMarkdown}
                    onChange={(e) => setNotesMarkdown(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-[#0B0F26] text-xs text-white font-mono"
                  />
                  <div>
                    <label className="block text-[11px] text-indigo-200 mb-1">Assignment Reminder</label>
                    <input
                      type="text"
                      value={assignmentSummary}
                      onChange={(e) => setAssignmentSummary(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-[#0B0F26] text-xs text-white"
                    />
                  </div>
                </>
              ) : (
                <>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-indigo-100 leading-relaxed bg-slate-50 dark:bg-[#0B0F26]/90 p-3.5 rounded-xl border border-slate-200 dark:border-violet-400/20">
                    {notesMarkdown}
                  </pre>
                  {assignmentSummary && (
                    <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-800 dark:text-amber-200 font-medium">
                      Assignment Focus: {assignmentSummary}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="byb-glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Board Practice Questions ({questions.length})
              </h3>
              <div className="space-y-2.5">
                {questions.map((q) => (
                  <div
                    key={q.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F26]/90 border border-slate-200 dark:border-violet-400/20 space-y-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-slate-900 dark:text-white">{q.prompt}</div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setQuestions((prev) => prev.filter((item) => item.id !== q.id))}
                          className="p-1 text-slate-400 hover:text-rose-400 shrink-0"
                          title="Remove practice question"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setRevealedHints((p) => ({ ...p, [q.id]: !p[q.id] }))}
                      className="text-[11px] font-semibold text-violet-500 dark:text-violet-300 hover:underline"
                    >
                      {revealedHints[q.id] ? 'Hide Guiding Hint' : 'Show Guiding Hint'}
                    </button>
                    {revealedHints[q.id] && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300">{q.hint}</div>
                    )}
                  </div>
                ))}
              </div>
              {canEdit && (
                <div className="pt-2 border-t border-violet-400/20 space-y-2">
                  <input
                    type="text"
                    value={newQPrompt}
                    onChange={(e) => setNewQPrompt(e.target.value)}
                    placeholder="Add practice question for the board..."
                    className="w-full px-3 py-1.5 rounded-lg border border-violet-400/30 bg-[#0B0F26] text-xs text-white"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newQHint}
                      onChange={(e) => setNewQHint(e.target.value)}
                      placeholder="Guiding hint..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-violet-400/30 bg-[#0B0F26] text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newQPrompt.trim()) return;
                        setQuestions((prev) => [
                          ...prev,
                          { id: `q-${Date.now().toString(36)}`, prompt: newQPrompt.trim(), hint: newQHint.trim() || 'Break it into smaller steps!' },
                        ]);
                        setNewQPrompt('');
                        setNewQHint('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 6. SCHOOL VIDEO BOARD BROADCAST SYSTEM (Distinct from Classroom Whiteboard!)
 * ========================================================================== */
export const SchoolVideoBoardView: React.FC<{
  user: AuthUser;
}> = ({ user }) => {
  const canPublish = user.role === 'school' || user.role === 'teacher' || user.role === 'admin';
  const [items, setItems] = useState<SchoolVideoBoardItem[]>([]);
  const [activeItem, setActiveItem] = useState<SchoolVideoBoardItem | null>(null);
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [narrationOn, setNarrationOn] = useState(false);
  const [category, setCategory] = useState<'all' | SchoolVideoBoardItem['category']>('all');
  const [showPublisher, setShowPublisher] = useState(false);
  const [pubTitle, setPubTitle] = useState('');
  const [pubCategory, setPubCategory] = useState<SchoolVideoBoardItem['category']>('sports');
  const [pubHeadline, setPubHeadline] = useState('');
  const [pubBody, setPubBody] = useState('');
  const [pubEventDate, setPubEventDate] = useState('');
  const [pubPinned, setPubPinned] = useState(true);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadBoard = async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiFetch<{ items: SchoolVideoBoardItem[] }>('/api/school/video-board');
      const list = res.items || [];
      setItems(list);
      setActiveItem((prev) => list.find((item) => item.id === prev?.id) || list[0] || null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load School Video Board.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBoard();
  }, [user.id]);

  // Auto-advance scenes when playing
  useEffect(() => {
    if (!playing || !activeItem) return;
    const scenes: BroadcastScene[] =
      activeItem.scenes.length > 0
        ? activeItem.scenes
        : [
            {
              id: 'fallback-1',
              heading: activeItem.subtitle || activeItem.title,
              narration: activeItem.description,
              visualCaption: activeItem.scheduleLabel || activeItem.eventDate || 'School Video Board Live',
              accentColor: '#6366F1',
              durationSec: 6,
            },
          ];
    const current = scenes[sceneIdx % scenes.length];
    if (narrationOn && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(`${current.heading}. ${current.narration}`);
        utter.rate = 0.98;
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore speech synthesis restrictions
      }
    }
    const timer = window.setTimeout(() => {
      setSceneIdx((prev) => (prev + 1) % scenes.length);
    }, Math.max(4, current.durationSec || 6) * 1000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [playing, activeItem?.id, sceneIdx, narrationOn]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const publishBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const accentColor =
        pubCategory === 'sports' ? '#F59E0B' : pubCategory === 'event' ? '#7C3AED' : '#0EA5E9';
      const mediaTheme: SchoolVideoBoardItem['mediaTheme'] =
        pubCategory === 'sports'
          ? 'stadium-gold'
          : pubCategory === 'event'
          ? 'royal-violet'
          : pubCategory === 'educational_video'
          ? 'science-emerald'
          : 'campus-sky';
      const scenes: BroadcastScene[] = [
        {
          id: 'sc-1',
          heading: pubHeadline.trim(),
          narration: pubBody.trim(),
          visualCaption: pubEventDate.trim() || 'Campus Broadcast Spotlight',
          accentColor,
          durationSec: 7,
        },
        {
          id: 'sc-2',
          heading: 'MARK YOUR CALENDAR',
          narration: pubEventDate.trim() || 'Check your student agenda for full details.',
          visualCaption: pubTitle.trim(),
          accentColor,
          durationSec: 6,
        },
      ];
      await apiFetch('/api/school/video-board', {
        method: 'POST',
        body: JSON.stringify({
          title: pubTitle.trim(),
          subtitle: pubHeadline.trim(),
          category: pubCategory,
          description: pubBody.trim(),
          scheduleLabel: pubEventDate.trim() || 'Campus Update',
          eventDate: pubEventDate.trim() || new Date().toISOString().slice(0, 10),
          mediaTheme,
          isPinned: pubPinned,
          scenes,
        }),
      });
      setPubTitle('');
      setPubHeadline('');
      setPubBody('');
      setPubEventDate('');
      setShowPublisher(false);
      playUiTone('success');
      setMsg('Broadcast published live to the School Video Board!');
      await loadBoard();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to publish broadcast.');
    }
  };

  const deleteBroadcast = async (id: string) => {
    try {
      await apiFetch(`/api/school/video-board/${id}`, { method: 'DELETE' });
      await loadBoard();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to remove broadcast.');
    }
  };

  const filtered = category === 'all' ? items : items.filter((i) => i.category === category);
  const activeScenes: BroadcastScene[] = activeItem?.scenes?.length
    ? activeItem.scenes
    : activeItem
    ? [
        {
          id: 'fallback-scene',
          heading: activeItem.subtitle || activeItem.title,
          narration: activeItem.description,
          visualCaption: activeItem.scheduleLabel || activeItem.eventDate || 'School Video Board Live',
          accentColor: '#6366F1',
          durationSec: 7,
        },
      ]
    : [];
  const currentScene = activeScenes[sceneIdx % Math.max(1, activeScenes.length)];

  const themeAccentHex = (theme?: SchoolVideoBoardItem['mediaTheme']) => {
    if (theme === 'stadium-gold') return '#D97706';
    if (theme === 'science-emerald') return '#059669';
    if (theme === 'arts-rose') return '#E11D48';
    if (theme === 'campus-sky') return '#0284C7';
    return '#4F46E5';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-violet-400">
            Campus-Wide Broadcast Network · Sports Games, School Events, Bell Schedules & Featured Teacher Videos
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Tv className="w-7 h-7 text-violet-400" />
            <span>School Video Board</span>
          </h1>
        </div>
        {canPublish && (
          <button
            type="button"
            onClick={() => setShowPublisher((v) => !v)}
            className="px-4 py-2.5 rounded-xl byb-glossy-btn text-white text-xs font-bold inline-flex items-center gap-1.5 min-h-[42px]"
          >
            <Radio className="w-4 h-4" />
            <span>{showPublisher ? 'Close Publisher' : 'Publish Campus Broadcast'}</span>
          </button>
        )}
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span>{err}</span>
          <button
            type="button"
            onClick={() => void loadBoard()}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="byb-glass-panel rounded-2xl p-8 text-center text-sm text-slate-400">
          Loading School Video Board broadcasts...
        </div>
      )}

      {showPublisher && canPublish && (
        <form onSubmit={publishBroadcast} className="byb-glass-panel rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Publish New School Video Board Broadcast
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={pubTitle}
              onChange={(e) => setPubTitle(e.target.value)}
              placeholder="Broadcast Title (e.g., Friday Night Football)"
              className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            />
            <select
              value={pubCategory}
              onChange={(e) => setPubCategory(e.target.value as SchoolVideoBoardItem['category'])}
              className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            >
              <option value="sports">Sports & Football Games</option>
              <option value="event">Campus Events</option>
              <option value="schedule">Bell & Exam Schedules</option>
              <option value="announcement">School Announcement</option>
              <option value="educational_video">Educational Video Spotlight</option>
            </select>
            <input
              type="text"
              value={pubEventDate}
              onChange={(e) => setPubEventDate(e.target.value)}
              placeholder="Date / Time (e.g., Friday · 6:30 PM)"
              className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            />
          </div>
          <input
            type="text"
            required
            value={pubHeadline}
            onChange={(e) => setPubHeadline(e.target.value)}
            placeholder="Big Screen Headline"
            className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
          />
          <textarea
            rows={2}
            required
            value={pubBody}
            onChange={(e) => setPubBody(e.target.value)}
            placeholder="Full broadcast details for students, teachers, and parents..."
            className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs"
          />
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-indigo-200">
              <input type="checkbox" checked={pubPinned} onChange={(e) => setPubPinned(e.target.checked)} />
              Pin to top of School Video Board
            </label>
            <button type="submit" className="px-4 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[40px]">
              Broadcast Now
            </button>
          </div>
        </form>
      )}

      {/* Playable Broadcast Jumbotron */}
      {activeItem && currentScene && (
        <div
          className="rounded-3xl overflow-hidden border border-violet-400/40 shadow-2xl"
          style={{
            background: `linear-gradient(135deg, #0D1029 0%, ${currentScene.accentColor || themeAccentHex(activeItem.mediaTheme)}66 55%, #090D24 100%)`,
          }}
        >
          <div className="p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-md bg-violet-600 text-white text-[11px] font-mono font-bold uppercase">
                  {activeItem.category.replace('_', ' ')}
                </span>
                {(activeItem.scheduleLabel || activeItem.eventDate) && (
                  <span className="text-xs font-mono text-amber-300 font-semibold">
                    {activeItem.scheduleLabel || activeItem.eventDate}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="px-3.5 py-2 rounded-xl bg-white text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 min-h-[38px]"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{playing ? 'Pause Broadcast' : 'Play Broadcast'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNarrationOn((n) => !n)}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[38px]"
                >
                  {narrationOn ? <Volume2 className="w-3.5 h-3.5 text-sky-300" /> : <VolumeX className="w-3.5 h-3.5" />}
                  <span>{narrationOn ? 'Voice On' : 'Voice Off'}</span>
                </button>
              </div>
            </div>

            <div className="py-4 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-sky-300">
                Scene {(sceneIdx % activeScenes.length) + 1} of {activeScenes.length} · {activeItem.title}
              </div>
              <h2 className="font-display text-2xl sm:text-4xl font-extrabold text-white leading-tight">
                {currentScene.heading}
              </h2>
              <p className="text-sm sm:text-base text-indigo-100 max-w-3xl leading-relaxed">
                {currentScene.narration}
              </p>
              {currentScene.visualCaption && (
                <div className="text-xs font-mono text-violet-200/90">
                  {currentScene.visualCaption}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/15">
              <div className="flex items-center gap-1.5">
                {activeScenes.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSceneIdx(idx)}
                    className={`h-2 rounded-full transition-all ${
                      idx === sceneIdx % activeScenes.length ? 'w-10 bg-sky-400' : 'w-4 bg-white/25 hover:bg-white/50'
                    }`}
                    aria-label={`Jump to broadcast scene ${idx + 1}`}
                  />
                ))}
              </div>
              <div className="text-xs text-indigo-200/80">
                Broadcast by {activeItem.authorName || 'School Administration'} · Audience: {activeItem.audience}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Category Filter & Broadcast Queue */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', 'All Channels'],
            ['sports', 'Sports & Football'],
            ['event', 'School Events'],
            ['schedule', 'Schedules'],
            ['announcement', 'Announcements'],
            ['educational_video', 'Teacher Video Lessons'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setCategory(key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border min-h-[38px] ${
              category === key
                ? 'byb-glossy-btn text-white border-violet-400'
                : 'border-slate-300 dark:border-violet-400/25 text-slate-700 dark:text-indigo-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((item) => (
          <div
            key={item.id}
            onMouseMove={handleSpotlightMove}
            onMouseLeave={handleSpotlightLeave}
            className={`byb-glass-panel byb-interactive-card rounded-2xl p-5 space-y-2.5 cursor-pointer ${
              activeItem?.id === item.id ? 'ring-2 ring-violet-400' : ''
            }`}
            onClick={() => {
              setActiveItem(item);
              setSceneIdx(0);
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase font-bold text-violet-400">
                {item.category.replace('_', ' ')} {item.isPinned ? '· PINNED' : ''}
              </span>
              <div className="flex items-center gap-2">
                {(item.scheduleLabel || item.eventDate) && (
                  <span className="text-[11px] font-mono text-amber-400">{item.scheduleLabel || item.eventDate}</span>
                )}
                {canPublish && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteBroadcast(item.id);
                    }}
                    className="p-1 rounded text-slate-400 hover:text-rose-400"
                    aria-label={`Delete ${item.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{item.title}</h3>
            <p className="text-xs text-slate-600 dark:text-indigo-200/80 line-clamp-2">{item.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ============================================================================
 * 7. TEACHER AI EDUCATIONAL VIDEO & LESSON CREATION STUDIO + STUDENT PLAYER
 * ========================================================================== */
export const TeacherVideoLessonStudioPanel: React.FC<{
  user: AuthUser;
  classrooms?: Array<{ id: string; name: string; subject: string }>;
  onRefreshDashboard?: () => void;
}> = ({ user, classrooms = [], onRefreshDashboard }) => {
  const canAuthor = user.role === 'teacher' || user.role === 'school' || user.role === 'admin';
  const [lessons, setLessons] = useState<TeacherVideoLesson[]>([]);
  const [activeLesson, setActiveLesson] = useState<TeacherVideoLesson | null>(null);
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<string | null>(null);

  // Authoring state
  const [topic, setTopic] = useState('');
  const [classroomId, setClassroomId] = useState(classrooms[0]?.id || 'class-math-5a');
  const [subject, setSubject] = useState('Mathematics');
  const [learningLevel, setLearningLevel] = useState<'Foundational' | 'Grade-Level' | 'Enriched'>('Grade-Level');
  const [instructions, setInstructions] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [scenes, setScenes] = useState<VideoLessonScene[]>([
    {
      sceneNumber: 1,
      title: 'Core Concept Hook',
      diagramType: 'concept-map',
      narrationScript: 'Let us explore why this concept matters in everyday life and how to visualize it clearly.',
      visualPrompt: 'Animated split-screen diagram showing real-world examples.',
      keyTakeaway: 'Identify the main relationship before solving.',
      durationSec: 12,
    },
    {
      sceneNumber: 2,
      title: 'Guided Worked Example',
      diagramType: 'step-visual',
      narrationScript: 'Now follow each step carefully and check your units along the way.',
      visualPrompt: 'Step-by-step glowing whiteboard walkthrough.',
      keyTakeaway: 'Break big problems into two verifiable checkpoints.',
      durationSec: 15,
    },
  ]);
  const [checkpoints, setCheckpoints] = useState<VideoLessonCheckpoint[]>([
    {
      id: 'cp-1',
      question: 'What is the best first step when solving a multi-step problem?',
      options: ['Guess immediately', 'Identify the known values and visual model', 'Skip checking units'],
      correctIndex: 1,
      explanation: 'Mapping known values into a visual model prevents careless errors.',
    },
  ]);
  const [publishToVideoBoard, setPublishToVideoBoard] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (classrooms.length > 0 && !classrooms.some((c) => c.id === classroomId)) {
      setClassroomId(classrooms[0].id);
      if (classrooms[0].subject) setSubject(classrooms[0].subject);
    }
  }, [classrooms]);

  const loadLessons = async () => {
    try {
      const res = await apiFetch<{ lessons: TeacherVideoLesson[] }>('/api/video-lessons');
      const list = res.lessons || [];
      setLessons(list);
      setActiveLesson((prev) => list.find((item) => item.id === prev?.id) || list[0] || null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load video lessons.');
    }
  };

  useEffect(() => {
    loadLessons();
  }, []);

  const deleteLesson = async (id: string) => {
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/teacher/video-lessons/${id}`, { method: 'DELETE' });
      setMsg('Video lesson removed.');
      await loadLessons();
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to delete video lesson.');
    }
  };

  useEffect(() => {
    if (!playing || !activeLesson) return;
    const list = activeLesson.scenes || [];
    if (list.length === 0) return;
    const timer = window.setTimeout(() => {
      setSceneIdx((prev) => {
        if (prev + 1 >= list.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [playing, activeLesson?.id, sceneIdx]);

  const generateWithGemini = async () => {
    if (topic.trim().length < 3) {
      setErr('Enter a lesson topic first (at least 3 characters).');
      return;
    }
    setGenerating(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        generated: {
          title?: string;
          scenes?: VideoLessonScene[];
          quiz?: VideoLessonCheckpoint[];
        };
      }>('/api/teacher/video-lessons/generate', {
        method: 'POST',
        body: JSON.stringify({
          topic: topic.trim(),
          subject,
          learningLevel,
          instructions: instructions.trim(),
        }),
      });
      if (res.generated?.title) setTitle(res.generated.title);
      if (Array.isArray(res.generated?.scenes) && res.generated.scenes.length > 0) setScenes(res.generated.scenes);
      if (Array.isArray(res.generated?.quiz) && res.generated.quiz.length > 0) setCheckpoints(res.generated.quiz);
      playUiTone('success');
      setMsg('AI Video Lesson Storyboard generated! Review, customize any scene, and click Publish.');
    } catch (e) {
      setErr(
        e instanceof Error
          ? `${e.message} (You can still author and publish your scenes manually below.)`
          : 'AI generation unavailable — manual authoring below is ready.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const publishLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !topic.trim()) {
      setErr('Provide a lesson title or topic before publishing.');
      return;
    }
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/api/teacher/video-lessons', {
        method: 'POST',
        body: JSON.stringify({
          classroomId,
          title: (title || topic).trim(),
          subject,
          learningLevel,
          instructions: (instructions || summary || `Interactive video lesson on ${(topic || title).trim()}.`).trim(),
          scenes,
          quiz: checkpoints,
          publishedToVideoBoard: publishToVideoBoard,
        }),
      });
      setTopic('');
      setTitle('');
      setSummary('');
      setInstructions('');
      playUiTone('success');
      setMsg(
        publishToVideoBoard
          ? 'Educational video lesson published to classroom AND featured on the School Video Board!'
          : 'Educational video lesson published to classroom!'
      );
      await loadLessons();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to publish video lesson.');
    } finally {
      setSaving(false);
    }
  };

  const submitStudentQuiz = async (lesson: TeacherVideoLesson, ev: React.MouseEvent<HTMLButtonElement>) => {
    setErr(null);
    setQuizResult(null);
    const total = lesson.quiz.length;
    try {
      const res = await apiFetch<{ ok: boolean; score: number; xpAwarded: number; creditsAwarded: number }>(
        `/api/student/video-lessons/${lesson.id}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({ answers: quizAnswers }),
        }
      );
      playUiTone('success');
      triggerCelebrationBurst(ev.currentTarget, 'emerald');
      const rewardStr =
        res.xpAwarded > 0 ? `+${res.xpAwarded} XP and +${res.creditsAwarded} CR awarded!` : 'Best score recorded!';
      setQuizResult(`Scored ${res.score}% across ${total} checkpoint(s)! ${rewardStr}`);
      await loadLessons();
      onRefreshDashboard?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to submit video lesson quiz.');
    }
  };

  const curScene = activeLesson?.scenes?.[sceneIdx % Math.max(1, activeLesson?.scenes?.length || 1)] || null;

  return (
    <div className="space-y-6">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-900 dark:text-amber-200">
          {err}
        </div>
      )}

      {canAuthor && (
        <form onSubmit={publishLesson} className="byb-glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-violet-400">
                AI-Assisted Storyboard, Narration Script & Comprehension Checkpoints
              </div>
              <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Film className="w-5 h-5 text-violet-400" />
                Teacher AI Educational Video Lesson Studio
              </h2>
            </div>
            <button
              type="button"
              disabled={generating}
              onClick={generateWithGemini}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold inline-flex items-center gap-1.5 min-h-[40px]"
            >
              <Wand2 className="w-4 h-4" />
              <span>{generating ? 'Generating Storyboard...' : 'Generate Video Script with AI'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Lesson Topic (e.g., Ratios & Proportions)"
              className="sm:col-span-2 px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            />
            <select
              value={classroomId}
              onChange={(e) => setClassroomId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            >
              {(classrooms.length > 0
                ? classrooms
                : [
                    { id: 'class-math-5a', name: 'Visual Mathematics & Fractions', subject: 'Mathematics' },
                    { id: 'class-sci-5a', name: 'Discovery Science & Ecosystems', subject: 'Science' },
                    { id: 'class-art-5b', name: 'Creative World & Story Studio', subject: 'Creative Arts' },
                  ]
              ).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={learningLevel}
              onChange={(e) => setLearningLevel(e.target.value as any)}
              className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            >
              <option value="Foundational">Foundational</option>
              <option value="Grade-Level">Grade-Level</option>
              <option value="Enriched">Enriched</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Published Video Title (auto-filled by AI or type custom)"
              className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            />
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject (e.g., Mathematics, Science, ELA)"
              className="px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs min-h-[40px]"
            />
          </div>

          <textarea
            rows={2}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Optional teaching goals, vocabulary, or student guidance for the AI generator..."
            className="w-full px-3 py-2 rounded-xl border border-violet-400/30 bg-white dark:bg-[#0B0F26] text-xs"
          />

          {/* Editable Storyboard Scenes Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-500 dark:text-indigo-200 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-violet-400" />
                Storyboard Scenes ({scenes.length}) — Fully Editable Before Publishing
              </div>
              <button
                type="button"
                onClick={() =>
                  setScenes((prev) => [
                    ...prev,
                    {
                      sceneNumber: prev.length + 1,
                      title: `Scene ${prev.length + 1}: Concept Deep Dive`,
                      diagramType: 'concept-map',
                      narrationScript: 'Explain the next key idea clearly with an example students can verify.',
                      visualPrompt: 'Animated classroom whiteboard highlight.',
                      keyTakeaway: 'Connect this step back to the lesson goal.',
                      durationSec: 14,
                    },
                  ])
                }
                className="px-2.5 py-1 rounded-lg border border-violet-400/40 text-violet-600 dark:text-violet-200 text-[11px] font-semibold hover:bg-violet-500/10"
              >
                + Add Scene
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {scenes.map((sc, i) => (
                <div key={i} className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F26]/90 border border-violet-400/20 space-y-1.5 text-xs">
                  <div className="flex items-center gap-2 border-b border-violet-400/20 pb-1">
                    <input
                      type="text"
                      value={sc.title}
                      onChange={(e) =>
                        setScenes((prev) => prev.map((item, idx) => (idx === i ? { ...item, title: e.target.value } : item)))
                      }
                      className="flex-1 font-bold bg-transparent text-slate-900 dark:text-white"
                    />
                    {scenes.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setScenes((prev) =>
                            prev
                              .filter((_, idx) => idx !== i)
                              .map((item, idx) => ({ ...item, sceneNumber: idx + 1 }))
                          )
                        }
                        className="p-1 text-slate-400 hover:text-rose-400"
                        title="Remove scene"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={sc.narrationScript}
                    onChange={(e) =>
                      setScenes((prev) =>
                        prev.map((item, idx) => (idx === i ? { ...item, narrationScript: e.target.value } : item))
                      )
                    }
                    className="w-full bg-transparent text-slate-600 dark:text-indigo-200 text-[11px]"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Editable Comprehension Quiz Checkpoints */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-500 dark:text-indigo-200 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-amber-400" />
                Comprehension Checkpoints ({checkpoints.length})
              </div>
              <button
                type="button"
                onClick={() =>
                  setCheckpoints((prev) => [
                    ...prev,
                    {
                      id: `cp-${Date.now().toString(36)}`,
                      question: 'What key step confirms your answer is reasonable?',
                      options: ['Check units and visual model', 'Skip reviewing', 'Guess quickly'],
                      correctIndex: 0,
                      explanation: 'Verifying units and the visual model ensures accuracy.',
                    },
                  ])
                }
                className="px-2.5 py-1 rounded-lg border border-amber-400/40 text-amber-700 dark:text-amber-300 text-[11px] font-semibold hover:bg-amber-500/10"
              >
                + Add Checkpoint
              </button>
            </div>
            <div className="space-y-2">
              {checkpoints.map((cp, ci) => (
                <div key={cp.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F26]/90 border border-violet-400/20 space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={cp.question}
                      onChange={(e) =>
                        setCheckpoints((prev) =>
                          prev.map((item, idx) => (idx === ci ? { ...item, question: e.target.value } : item))
                        )
                      }
                      placeholder="Checkpoint question..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-violet-400/25 bg-white dark:bg-[#081029] text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => setCheckpoints((prev) => prev.filter((_, idx) => idx !== ci))}
                      className="p-1 text-slate-400 hover:text-rose-400"
                      title="Remove checkpoint"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {cp.options.map((opt, oi) => (
                      <div key={oi} className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={`cp-correct-${cp.id}`}
                          checked={cp.correctIndex === oi}
                          onChange={() =>
                            setCheckpoints((prev) =>
                              prev.map((item, idx) => (idx === ci ? { ...item, correctIndex: oi } : item))
                            )
                          }
                          title="Mark as correct answer"
                        />
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) =>
                            setCheckpoints((prev) =>
                              prev.map((item, idx) =>
                                idx === ci
                                  ? { ...item, options: item.options.map((o, j) => (j === oi ? e.target.value : o)) }
                                  : item
                              )
                            )
                          }
                          className="flex-1 px-2 py-1 rounded border border-violet-400/20 bg-white dark:bg-[#081029] text-[11px]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-violet-400/20">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-indigo-200">
              <input
                type="checkbox"
                checked={publishToVideoBoard}
                onChange={(e) => setPublishToVideoBoard(e.target.checked)}
              />
              Also feature this lesson on the School Video Board
            </label>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[42px]"
            >
              {saving ? 'Publishing Lesson...' : 'Publish Video Lesson to Class'}
            </button>
          </div>
        </form>
      )}

      {/* Interactive Video Lesson Player + Library */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-2.5">
          <div className="text-xs font-semibold text-slate-500 dark:text-indigo-200">
            Published Classroom Video Lessons ({lessons.length})
          </div>
          {lessons.map((l) => (
            <div
              key={l.id}
              onClick={() => {
                setActiveLesson(l);
                setSceneIdx(0);
                setPlaying(false);
                setQuizResult(null);
              }}
              className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                activeLesson?.id === l.id
                  ? 'bg-indigo-600/20 border-violet-400 text-slate-900 dark:text-white'
                  : 'byb-glass-panel text-slate-700 dark:text-indigo-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-violet-400">
                <span>{l.subject} · {l.learningLevel}</span>
                <div className="flex items-center gap-1.5">
                  {l.studentCompleted && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                  {canAuthor && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteLesson(l.id);
                      }}
                      className="p-1 text-slate-400 hover:text-rose-400"
                      title={`Delete ${l.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="text-sm font-bold mt-0.5">{l.title}</div>
              <div className="text-[11px] text-slate-500 dark:text-indigo-200/75 mt-0.5">
                {l.teacherName || 'Classroom Teacher'} · {l.scenes.length} scenes · {l.quiz.length} quiz check(s)
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-8">
          {activeLesson && curScene ? (
            <div className="byb-glass-panel rounded-2xl p-6 space-y-5">
              <div className="rounded-2xl bg-gradient-to-br from-[#0F1535] via-[#1E1B4B] to-[#0A0F28] border border-violet-400/35 p-5 space-y-4 text-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono text-sky-300">
                    SCENE {curScene.sceneNumber} / {activeLesson.scenes.length} · {activeLesson.title}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPlaying((p) => !p)}
                      className="px-3 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-bold inline-flex items-center gap-1"
                    >
                      {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {playing ? 'Pause' : 'Play Lesson'}
                    </button>
                  </div>
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-extrabold">{curScene.title}</h3>
                <p className="text-sm text-indigo-100 leading-relaxed">{curScene.narrationScript}</p>
                <div className="p-3 rounded-xl bg-white/5 border border-violet-400/25 text-xs text-violet-200">
                  <strong className="text-sky-300">Visual Cue:</strong> {curScene.visualPrompt}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <span className="text-xs font-semibold text-emerald-300">
                    Key Takeaway: {curScene.keyTakeaway}
                  </span>
                  <div className="flex gap-1.5">
                    {activeLesson.scenes.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setSceneIdx(i)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-bold ${
                          i === sceneIdx ? 'bg-violet-500 text-white' : 'bg-white/10 text-indigo-200'
                        }`}
                      >
                        S{i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Comprehension Checkpoints */}
              {activeLesson.quiz.length > 0 && (
                <div className="space-y-3">
                  <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-400" />
                    Lesson Comprehension Checkpoints
                  </h4>
                  {activeLesson.quiz.map((cp) => (
                    <div
                      key={cp.id}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F26]/90 border border-slate-200 dark:border-violet-400/20 space-y-2 text-xs"
                    >
                      <div className="font-bold text-slate-900 dark:text-white">{cp.question}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {cp.options.map((opt, oi) => (
                          <button
                            key={oi}
                            type="button"
                            onClick={() => setQuizAnswers((p) => ({ ...p, [cp.id]: oi }))}
                            className={`p-2.5 rounded-lg border text-left font-medium ${
                              quizAnswers[cp.id] === oi
                                ? 'bg-violet-600 text-white border-violet-400'
                                : 'border-slate-300 dark:border-violet-400/20 text-slate-700 dark:text-indigo-200'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {quizResult && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-400/40 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                      {quizResult}
                    </div>
                  )}
                </div>
              )}

              {activeLesson.quiz.length === 0 && quizResult && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-400/40 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  {quizResult}
                </div>
              )}

              {(user.role === 'student' || user.role === 'guest') && (
                <button
                  type="button"
                  onClick={(e) => submitStudentQuiz(activeLesson, e)}
                  className="px-4 py-2.5 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[40px]"
                >
                  Complete Video Lesson & Claim +30 XP
                </button>
              )}
            </div>
          ) : (
            <div className="byb-glass-panel rounded-2xl p-6 text-xs text-slate-500 dark:text-indigo-200">
              Select a published video lesson on the left to watch and interact.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
