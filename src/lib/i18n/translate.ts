/**
 * lib/i18n/translate.ts
 *
 * Framework-free message lookup shared by the React i18n context and plain
 * utilities (e.g. countdown formatters in `@/lib/utils`). Kept out of the
 * `'use client'` provider module so it can be imported anywhere without
 * creating an import cycle.
 */

import { DEFAULT_LOCALE, type Locale } from './config';
import en from '../../messages/en.json';
import es from '../../messages/es.json';
import fr from '../../messages/fr.json';

export type Messages = typeof en;

const MESSAGES: Record<Locale, Messages> = { en, es, fr };

export type Vars = Record<string, string | number>;

function lookup(messages: unknown, key: string): string | undefined {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
      messages,
    );
  return typeof value === 'string' ? value : undefined;
}

function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Translate `key` for `locale`, falling back to English and then to the key itself. */
export function translate(locale: Locale, key: string, vars?: Vars): string {
  const template = lookup(MESSAGES[locale], key) ?? lookup(MESSAGES[DEFAULT_LOCALE], key) ?? key;
  return interpolate(template, vars);
}

/**
 * Translate a pluralised message. `key` points at an object whose children are
 * CLDR plural categories (`one`, `other`, …); the category is chosen with
 * `Intl.PluralRules` for `count`, falling back to `other`. `{count}` is always
 * available for interpolation.
 */
export function translatePlural(locale: Locale, key: string, count: number, vars?: Vars): string {
  const category = new Intl.PluralRules(locale).select(count);
  const allVars = { count, ...vars };
  const hasCategory =
    lookup(MESSAGES[locale], `${key}.${category}`) !== undefined ||
    lookup(MESSAGES[DEFAULT_LOCALE], `${key}.${category}`) !== undefined;
  return translate(locale, `${key}.${hasCategory ? category : 'other'}`, allVars);
}
