/**
 * BULLY YOUR BESTIE — REPOSITORY HYGIENE & SECRET EXPOSURE GUARD
 *
 * Prevents regressions in CI and local development by failing if:
 * 1. Sensitive database, backup, recovery-envelope, private key, or real .env files
 *    are tracked in Git (or present in source trees).
 * 2. Hardcoded high-confidence credentials/keys appear in tracked source files.
 *
 * Security rule: NEVER print matched secret values to stdout/stderr.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface HygieneViolation {
  file: string;
  rule: string;
  detail: string;
}

const FORBIDDEN_PATH_RULES: Array<{ rule: string; test: (relPath: string) => boolean; detail: string }> = [
  {
    rule: 'FORBIDDEN_DATA_DIR_ARTIFACT',
    test: (p) => /^data\//i.test(p),
    detail: 'Database/runtime data directory files must never be tracked in source control.',
  },
  {
    rule: 'FORBIDDEN_SQLITE_ARTIFACT',
    test: (p) => /\.(sqlite|sqlite3|sqlite-wal|sqlite-shm|db|db-wal|db-shm)$/i.test(p),
    detail: 'SQLite database or WAL/SHM files must never be committed.',
  },
  {
    rule: 'FORBIDDEN_BACKUP_ARTIFACT',
    test: (p) => /\.(bak|backup)$/i.test(p),
    detail: 'Database or system backup files must never be committed.',
  },
  {
    rule: 'FORBIDDEN_RECOVERY_ENVELOPE',
    test: (p) => /recovery-envelope/i.test(path.basename(p)),
    detail: 'Credential rotation recovery envelopes contain sensitive tokens and must never be committed.',
  },
  {
    rule: 'FORBIDDEN_DOTENV_FILE',
    test: (p) => {
      const base = path.basename(p);
      return /^\.env(\..+)?$/i.test(base) && base.toLowerCase() !== '.env.example';
    },
    detail: 'Real .env files must never be committed (only .env.example with placeholders is allowed).',
  },
  {
    rule: 'FORBIDDEN_PRIVATE_KEY_FILE',
    test: (p) => /\.(pem|key|p12|pfx)$/i.test(p),
    detail: 'Private key or certificate bundle files must never be committed.',
  },
];

const SECRET_CONTENT_RULES: Array<{ rule: string; pattern: RegExp; detail: string }> = [
  {
    rule: 'HARDCODED_GOOGLE_API_KEY',
    pattern: new RegExp('AIza' + '[0-9A-Za-z_-]{35}'),
    detail: 'Potential hardcoded Google/Gemini API key detected.',
  },
  {
    rule: 'HARDCODED_PRIVATE_KEY_BLOCK',
    pattern: new RegExp('-----BEGIN ' + '(?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----'),
    detail: 'Embedded private key PEM block detected.',
  },
  {
    rule: 'HARDCODED_GITHUB_TOKEN',
    pattern: new RegExp('ghp_' + '[A-Za-z0-9]{36}'),
    detail: 'Potential hardcoded GitHub personal access token detected.',
  },
  {
    rule: 'HARDCODED_STRIPE_LIVE_KEY',
    pattern: new RegExp('sk_live_' + '[A-Za-z0-9]{20,}'),
    detail: 'Potential hardcoded live payment secret key detected.',
  },
];

const SCANNABLE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
  '.md',
  '.html',
  '.css',
  '.sh',
  '.txt',
]);

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.aistudio']);

function walkRelativeFiles(
  rootDir: string,
  currentDir: string,
  ignoreRuntimeDataDir: boolean,
  out: string[]
) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (ignoreRuntimeDataDir && rel === 'data') continue;
      walkRelativeFiles(rootDir, abs, ignoreRuntimeDataDir, out);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
}

function getCandidateFiles(
  rootDir: string,
  opts?: { useGitTrackedFiles?: boolean; ignoreRuntimeDataDir?: boolean }
): { mode: 'git-tracked' | 'filesystem-walk'; files: string[] } {
  const hasGitDir = fs.existsSync(path.join(rootDir, '.git'));
  if (opts?.useGitTrackedFiles !== false && hasGitDir) {
    const raw = execFileSync('git', ['ls-files', '-z'], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    const files = raw
      .split('\0')
      .map((f) => f.trim())
      .filter(Boolean);
    return { mode: 'git-tracked', files };
  }

  const files: string[] = [];
  walkRelativeFiles(rootDir, rootDir, opts?.ignoreRuntimeDataDir ?? true, files);
  return { mode: 'filesystem-walk', files };
}

export function scanDirectoryForHygieneViolations(
  rootDir: string,
  opts?: { useGitTrackedFiles?: boolean; ignoreRuntimeDataDir?: boolean }
): { mode: 'git-tracked' | 'filesystem-walk'; scannedCount: number; violations: HygieneViolation[] } {
  const { mode, files } = getCandidateFiles(rootDir, opts);
  const violations: HygieneViolation[] = [];

  for (const rel of files) {
    for (const pathRule of FORBIDDEN_PATH_RULES) {
      if (pathRule.test(rel)) {
        violations.push({
          file: rel,
          rule: pathRule.rule,
          detail: pathRule.detail,
        });
      }
    }

    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const stat = fs.statSync(abs);
    if (!stat.isFile() || stat.size > 512 * 1024) continue;

    const ext = path.extname(rel).toLowerCase();
    const base = path.basename(rel).toLowerCase();
    if (!SCANNABLE_EXTENSIONS.has(ext) && base !== '.env.example') continue;

    let content = '';
    try {
      content = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }

    for (const secretRule of SECRET_CONTENT_RULES) {
      if (secretRule.pattern.test(content)) {
        violations.push({
          file: rel,
          rule: secretRule.rule,
          detail: secretRule.detail,
        });
      }
    }
  }

  return {
    mode,
    scannedCount: files.length,
    violations,
  };
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  const rootDir = process.cwd();
  const result = scanDirectoryForHygieneViolations(rootDir);
  if (result.violations.length > 0) {
    console.error(
      `[HYGIENE FAIL] Detected ${result.violations.length} violation(s) across ${result.scannedCount} files (${result.mode}):`
    );
    for (const v of result.violations) {
      console.error(`  - [${v.rule}] ${v.file}: ${v.detail}`);
    }
    process.exit(1);
  }
  console.log(
    `[HYGIENE PASS] Scanned ${result.scannedCount} files (${result.mode}) — 0 forbidden database, backup, recovery-envelope, or hardcoded secret exposures detected.`
  );
}
