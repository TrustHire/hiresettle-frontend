import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, LOCALES } from './config';
import en from '../../messages/en.json';
import es from '../../messages/es.json';
import fr from '../../messages/fr.json';

type Messages = { [key: string]: string | Messages };

const MESSAGES: Record<(typeof LOCALES)[number], Messages> = { en, es, fr };

/** Flatten nested messages into `{ 'a.b.c': 'value' }`. */
function flatten(messages: Messages, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(messages)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flatten(value as Messages, path));
    } else {
      out[path] = value;
    }
  }
  return out;
}

/** Sorted, de-duplicated `{placeholder}` names used in a message. */
function placeholders(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  const names = Array.from(value.matchAll(/\{\s*([A-Za-z0-9_]+)[^}]*\}/g), (m) => m[1]);
  return Array.from(new Set(names)).sort();
}

const reference = flatten(MESSAGES[DEFAULT_LOCALE]);
const referenceKeys = Object.keys(reference);

describe.each(LOCALES)('messages/%s.json', (locale) => {
  const flat = flatten(MESSAGES[locale]);
  const keys = Object.keys(flat);

  it(`has no keys missing compared to ${DEFAULT_LOCALE}.json`, () => {
    const missing = referenceKeys.filter((key) => !(key in flat));
    expect(missing, `Missing keys in ${locale}.json: ${missing.join(', ')}`).toEqual([]);
  });

  it(`has no keys that are not in ${DEFAULT_LOCALE}.json`, () => {
    const extra = keys.filter((key) => !(key in reference));
    expect(extra, `Extra keys in ${locale}.json: ${extra.join(', ')}`).toEqual([]);
  });

  it('has no empty or non-string values', () => {
    const empty = keys.filter((key) => typeof flat[key] !== 'string' || (flat[key] as string).trim() === '');
    expect(empty, `Empty or non-string values in ${locale}.json: ${empty.join(', ')}`).toEqual([]);
  });

  it(`uses the same {placeholder} variables as ${DEFAULT_LOCALE}.json`, () => {
    const mismatched = referenceKeys
      .filter((key) => key in flat)
      .filter((key) => placeholders(flat[key]).join(',') !== placeholders(reference[key]).join(','))
      .map(
        (key) =>
          `${key} (${DEFAULT_LOCALE}: {${placeholders(reference[key]).join('}, {')}}; ` +
          `${locale}: {${placeholders(flat[key]).join('}, {')}})`,
      );
    expect(mismatched, `Placeholder mismatch in ${locale}.json: ${mismatched.join('; ')}`).toEqual([]);
  });
});
