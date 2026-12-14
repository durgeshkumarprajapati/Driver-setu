import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import en from '../../messages/en.json';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') || p.endsWith('.ts') ? [p] : [];
  });
}

function has(path: string): boolean {
  let cur: unknown = en;
  for (const part of path.split('.')) {
    if (typeof cur !== 'object' || cur === null || !(part in cur)) return false;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string';
}

describe('i18n key usage', () => {
  it('every statically-referenced t("key") exists in en.json', () => {
    const missing: string[] = [];
    for (const file of walk('src')) {
      const src = readFileSync(file, 'utf8');
      // const tX = useTranslations('ns') / await getTranslations('ns')
      const re =
        /const\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*'([\w.]+)'\s*\)/g;
      for (const m of src.matchAll(re)) {
        const [, fn, ns] = m;
        const call = new RegExp(`\\b${fn}\\(\\s*'([\\w.]+)'`, 'g');
        for (const c of src.matchAll(call)) {
          if (!has(`${ns}.${c[1]}`)) missing.push(`${file}: ${ns}.${c[1]}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
