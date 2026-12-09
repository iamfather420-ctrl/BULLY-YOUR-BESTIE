/**
 * BULLY YOUR BESTIE — MIGRATION V11:
 * - After-School Friend Room Visiting, Live Hangout Activities & Positive Guestbook
 * - School-Approved Google Play & Virtual Arcade Terminal Cartridges
 * - Portal Hopper & Voxel Fort Rush built-in games
 */
import type Database from 'better-sqlite3';

interface SeedPlayApp {
  slug: string;
  title: string;
  developer: string;
  category: string;
  ageRating: string;
  description: string;
  packageId: string;
  terminalGameKey: 'portal-hopper' | 'voxel-fort' | 'kart-dash' | 'logic-circuit' | 'rocket-coop' | 'pattern-pulse';
  accentColor: string;
}

const SEED_PLAY_APPS: SeedPlayApp[] = [
  {
    slug: 'minecraft-education',
    title: 'Minecraft Education',
    developer: 'Mojang / Microsoft Education',
    category: '3D Voxel & STEM Building',
    ageRating: 'Everyone 10+',
    description: 'Build worlds together, practice coding, and collaborate on STEM designs in a school-safe sandbox.',
    packageId: 'com.mojang.minecraftedu',
    terminalGameKey: 'voxel-fort',
    accentColor: '#16A34A',
  },
  {
    slug: 'scratchjr-studio',
    title: 'ScratchJr Coding Studio',
    developer: 'Scratch Foundation',
    category: 'Creative Coding & Logic',
    ageRating: 'Everyone',
    description: 'Snap interactive coding blocks together to create stories, logic circuits, and playable mini-games.',
    packageId: 'org.scratchjr.android',
    terminalGameKey: 'logic-circuit',
    accentColor: '#0284C7',
  },
  {
    slug: 'portal-physics-lab',
    title: 'Bridge & Portal Physics Lab',
    developer: 'School STEM Arcade',
    category: 'Spatial Physics & Portals',
    ageRating: 'Everyone',
    description: 'Master momentum, angles, and linked blue-and-orange portal puzzles to reach the goal chamber.',
    packageId: 'com.google.android.apps.science.scijournal',
    terminalGameKey: 'portal-hopper',
    accentColor: '#0EA5E9',
  },
  {
    slug: 'khan-academy-kids',
    title: 'Khan Academy Kids',
    developer: 'Khan Academy',
    category: 'Reading, Math & SEL',
    ageRating: 'Everyone',
    description: 'Joyful, zero-ad reading, phonics, math, and social-emotional learning quests for growing minds.',
    packageId: 'org.khankids.android',
    terminalGameKey: 'rocket-coop',
    accentColor: '#7C3AED',
  },
  {
    slug: 'duolingo-abc',
    title: 'Duolingo ABC',
    developer: 'Duolingo',
    category: 'Phonics & Early Literacy',
    ageRating: 'Everyone',
    description: 'Bite-sized phonics, letter sounds, and interactive story adventures built for stigma-free reading.',
    packageId: 'com.duolingo.literacy',
    terminalGameKey: 'pattern-pulse',
    accentColor: '#EA580C',
  },
  {
    slug: 'prodigy-math',
    title: 'Prodigy Math Quest',
    developer: 'Prodigy Education',
    category: 'Math Adventure',
    ageRating: 'Everyone',
    description: 'Curriculum-aligned math quests and friendly school challenges with zero loot boxes.',
    packageId: 'com.prodigygame.prodigy',
    terminalGameKey: 'kart-dash',
    accentColor: '#2563EB',
  },
];

export function applyMigrationV11(targetDb: Database.Database): void {
  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS room_hangout_activities (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      room_owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_name TEXT NOT NULL,
      action_type TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_room_hangout_owner_time
      ON room_hangout_activities(room_owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS room_guestbook_notes (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      room_owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL,
      note TEXT NOT NULL,
      sticker TEXT NOT NULL DEFAULT 'star',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_room_guestbook_owner
      ON room_guestbook_notes(room_owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS arcade_play_apps (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      developer TEXT NOT NULL,
      category TEXT NOT NULL,
      age_rating TEXT NOT NULL DEFAULT 'Everyone',
      description TEXT NOT NULL,
      play_url TEXT NOT NULL,
      package_id TEXT NOT NULL,
      terminal_game_key TEXT NOT NULL DEFAULT 'kart-dash',
      accent_color TEXT NOT NULL DEFAULT '#2563EB',
      approved_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_arcade_play_apps_school
      ON arcade_play_apps(school_id);
  `);

  const hasMig11 = targetDb.prepare('SELECT 1 FROM schema_migrations WHERE version = 11').get();
  if (!hasMig11) {
    targetDb.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (11, ?, ?)').run(
      'after_school_hangout_portals_and_arcade_terminal',
      new Date().toISOString()
    );
  }

  // Register the 2 brand-new Terminal Games (Portal Chamber Hopper & Voxel Fort Rush) in games catalog
  targetDb
    .prepare(
      `INSERT OR IGNORE INTO games (game_key, title, category, description, controls_hint, coop_supported)
       VALUES
         ('portal-hopper', 'Portal Chamber Hopper', 'Spatial Physics', 'Fire Blue and Orange Portals to conserve momentum, collect Kindness Cores, and solve Aperture-inspired physics chambers.', 'Arrow/WASD Move · Space Jump · Click/Q Blue Portal · E Orange Portal', 1),
         ('voxel-fort', 'Voxel Fort Rush', 'Creative Builder', 'Gather wood, stone, and crystal blocks to build walls, ramps, and shield towers around your Bestie Base before each wave.', 'Click Grid to Build · 1/2/3 Material · Space Activate Pulse Shield', 1)`
    )
    .run();

  const schools = targetDb.prepare('SELECT id FROM schools').all() as Array<{ id: string }>;
  if (schools.length === 0) return;

  const now = new Date().toISOString();
  const insertPlay = targetDb.prepare(
    `INSERT OR IGNORE INTO arcade_play_apps (
      id, school_id, title, developer, category, age_rating, description,
      play_url, package_id, terminal_game_key, accent_color, approved_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const s of schools) {
    const approver = s.id === 'school-horizon' ? 'admin-owner' : null;
    for (const app of SEED_PLAY_APPS) {
      insertPlay.run(
        `play-${s.id}-${app.slug}`,
        s.id,
        app.title,
        app.developer,
        app.category,
        app.ageRating,
        app.description,
        `https://play.google.com/store/apps/details?id=${app.packageId}`,
        app.packageId,
        app.terminalGameKey,
        app.accentColor,
        approver,
        now
      );
    }
  }

  // Seed a welcoming after-school guestbook note between Maya & Leo so the Principal demo immediately shines
  const hasMaya = targetDb.prepare("SELECT 1 FROM users WHERE id = 'student-maya'").get();
  const hasLeo = targetDb.prepare("SELECT 1 FROM users WHERE id = 'student-leo'").get();
  if (hasMaya && hasLeo) {
    targetDb
      .prepare(
        `INSERT OR IGNORE INTO room_guestbook_notes (id, school_id, room_owner_id, author_id, author_name, note, sticker, created_at)
         VALUES
           ('gb-seed-leo-to-maya', 'school-horizon', 'student-maya', 'student-leo', 'Leo Vance', 'Awesome trophy shelf and sky portal, Maya! Ready to team up on math homework and Portal Chamber Hopper after school!', 'trophy', ?),
           ('gb-seed-maya-to-leo', 'school-horizon', 'student-leo', 'student-maya', 'Maya Lin', 'Love your arcade setup and reading corner, Leo! Let us build a two-story bridge connecting our treehouse towers!', 'sparkle', ?)`
      )
      .run(now, now);

    targetDb
      .prepare(
        `INSERT OR IGNORE INTO room_hangout_activities (id, school_id, room_owner_id, actor_id, actor_name, action_type, message, created_at)
         VALUES
           ('ha-seed-1', 'school-horizon', 'student-maya', 'student-leo', 'Leo Vance', 'admire_trophy', 'Leo Vance cheered Maya Lin’s Literacy & Kindness achievements!', ?),
           ('ha-seed-2', 'school-horizon', 'student-leo', 'student-maya', 'Maya Lin', 'high_five', 'Maya Lin sent an after-school Bestie High-Five in Leo’s room!', ?)`
      )
      .run(now, now);

    // Ensure Maya's primary world already showcases a Bedroom-to-House-to-World starter with Blue & Orange Portals!
    const mayaWorld = targetDb
      .prepare("SELECT id, objects_json FROM virtual_worlds WHERE owner_student_id = 'student-maya' ORDER BY updated_at DESC LIMIT 1")
      .get() as { id: string; objects_json: string } | undefined;
    if (mayaWorld) {
      try {
        const objs = JSON.parse(mayaWorld.objects_json || '[]') as Array<any>;
        const hasPortals = objs.some((o) => o.type === 'portal_blue' || o.type === 'portal_orange');
        if (!hasPortals && objs.length < 10) {
          objs.push(
            { id: 'wo-seed-portal-blue', type: 'portal_blue', label: 'Blue School Portal', x: -4.2, y: 0, z: 3.4, rotationY: 0.4, color: '#0EA5E9' },
            { id: 'wo-seed-portal-orange', type: 'portal_orange', label: 'Orange Sky-Deck Portal', x: 4.4, y: 0, z: -3.2, rotationY: -2.4, color: '#F97316' },
            { id: 'wo-seed-house-wing', type: 'house_wing', label: 'Expanded House Porch', x: 0, y: 0, z: -3.8, rotationY: 0, color: '#D97706' }
          );
          targetDb.prepare('UPDATE virtual_worlds SET objects_json = ? WHERE id = ?').run(JSON.stringify(objs), mayaWorld.id);
        }
      } catch {
        // leave untouched if malformed
      }
    }
  }

  // Document in Control Center Feature Inventory
  targetDb
    .prepare(
      `INSERT OR IGNORE INTO feature_inventory (
        id, feature_name, phase, status, completed_functionality, missing_functionality,
        backend_status, db_status, frontend_status, test_summary, known_defects,
        dependencies, evidence, updated_at
      ) VALUES (
        'feat-portals-hangout-terminal',
        '3D Portal World Expansion, After-School Friend Visits & Virtual Arcade Terminal',
        'Phase 14 — Enterprise 3D Worlds, Live Friend Hangouts & Arcade Console',
        'IMPLEMENTED',
        ?,
        'None',
        'CONNECTED',
        'SQLite v11 (room_hangout_activities, room_guestbook_notes, arcade_play_apps)',
        'IMPLEMENTED',
        'Covered by tests/hangout-world-arcade.test.ts',
        'None recorded',
        'None',
        'Bedroom-to-house-to-world modular builder with linked Blue/Orange portals, real-time SSE after-school friend room visiting with achievement showcase, and Virtual Arcade Console Terminal with school-approved Google Play discovery.',
        ?
      )`
    )
    .run(
      'PBR 3D world upgrades, Bedroom-to-House-to-World voxel/portal expansion, real-time SSE after-school friend room visits with visible achievements & moderated guestbooks, and playable Virtual Arcade Console Terminal with Portal Chamber Hopper, Voxel Fort Rush, and school-approved Google Play catalog.',
      now
    );
}
