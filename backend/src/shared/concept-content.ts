import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { DEFAULT_LANGUAGE, Language, SUPPORTED_LANGUAGES } from './language';

export interface ConceptSection {
  title: string;
  content: string;
}

/** Which supported languages have a content file for this slug, discovered from what's actually in its folder. */
export function readAvailableLanguages(
  dataDir: string,
  slug: string,
): Language[] {
  const dir = join(dataDir, 'content', slug);
  if (!existsSync(dir)) return [];
  const files = new Set(readdirSync(dir));
  return SUPPORTED_LANGUAGES.filter((lang) => files.has(`${lang}.md`));
}

/** Resolves the content file to serve for a slug/language, falling back to English when the translation is missing. */
export function resolveContentPath(
  dataDir: string,
  slug: string,
  lang: Language,
): { path: string; language: Language } {
  const preferred = join(dataDir, 'content', slug, `${lang}.md`);
  if (lang !== DEFAULT_LANGUAGE && existsSync(preferred)) {
    return { path: preferred, language: lang };
  }
  return {
    path: join(dataDir, 'content', slug, `${DEFAULT_LANGUAGE}.md`),
    language: DEFAULT_LANGUAGE,
  };
}

/** Strips a wrapping pair of double quotes — needed because a YAML scalar containing `:` (e.g. a title) must be quoted, but this frontmatter reader is a plain regex, not a YAML parser. */
function unquote(value: string | null): string | null {
  if (
    value &&
    value.length >= 2 &&
    value.startsWith('"') &&
    value.endsWith('"')
  ) {
    return value.slice(1, -1);
  }
  return value;
}

/**
 * Extracts a fixed set of top-level scalar fields from a content file's frontmatter block by
 * line-matching a fixed field list, not full YAML parsing — deliberately: several existing
 * content files have unquoted titles containing a colon, which is invalid YAML a real parser
 * would reject outright, but which a line regex tolerates fine. Only scalar fields are
 * supported; structured frontmatter (arrays, nested objects) is out of scope here and every
 * concept module sources that kind of metadata from concepts.json instead.
 */
export function parseFrontmatter<F extends string>(
  raw: string,
  fields: readonly F[],
): { body: string } & Record<F, string | null> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
  const frontmatterBlock = match ? match[1] : '';
  const body = match ? match[2] : raw;

  const values = {} as Record<F, string | null>;
  for (const field of fields) {
    const re = new RegExp(`^${field}:\\s*(.+)$`, 'm');
    values[field] = unquote(re.exec(frontmatterBlock)?.[1]?.trim() ?? null);
  }
  return { body, ...values };
}

/** Splits a markdown body into its `## `-delimited sections; a `## ` inside a code fence is content, not a section. */
export function splitSections(body: string): ConceptSection[] {
  // same length, so the indexes found here are valid in `body`
  const masked = body.replace(/^```[\s\S]*?^```/gm, (fence) => fence.replace(/^## /gm, '   '));
  const matches = [...masked.matchAll(/^## (.+)$/gm)];
  return matches.map((match, i) => {
    const contentStart = (match.index ?? 0) + match[0].length;
    const contentEnd =
      i + 1 < matches.length
        ? (matches[i + 1].index ?? body.length)
        : body.length;
    return {
      title: match[1].trim(),
      content: body.slice(contentStart, contentEnd).trim(),
    };
  });
}

/** Title of the `## Lab` section; its markdown is served as `lab`, apart from the concept sections. */
export const LAB_SECTION_TITLE = 'Lab';

/** Splits a markdown body into its sections, pulling the `## Lab` one out into `lab` so only the Lab tab shows it. */
export function splitLabSection(body: string): {
  sections: ConceptSection[];
  lab?: string;
} {
  const all = splitSections(body);
  const lab = all.find((section) => section.title === LAB_SECTION_TITLE);
  return {
    sections: all.filter((section) => section !== lab),
    ...(lab && { lab: lab.content }),
  };
}

type ConceptContent<F extends string> = {
  language: Language;
  availableLanguages: Language[];
  body: string;
} & Record<F, string | null>;

/**
 * Content ships inside the image and never changes while the process runs, so in production
 * every slug/language is read and parsed once and served from memory afterwards. Without this,
 * list endpoints (and the activity title lookups, which fan out over every track) re-read
 * hundreds of files with blocking fs calls on each request. Outside production the cache stays
 * off so edited markdown shows up on the next request without a restart.
 */
export const CONTENT_CACHE_ENABLED = process.env.NODE_ENV === 'production';
const contentCache = new Map<string, ConceptContent<string>>();

/** Reads and parses the resolved content file for a slug/language: language resolution, frontmatter fields, and the raw markdown body, in one call. */
export function readConceptContent<F extends string>(
  dataDir: string,
  slug: string,
  lang: Language,
  fields: readonly F[],
): ConceptContent<F> {
  if (!CONTENT_CACHE_ENABLED) {
    return loadConceptContent(dataDir, slug, lang, fields);
  }
  const key = `${dataDir}\0${slug}\0${lang}\0${fields.join(',')}`;
  let cached = contentCache.get(key);
  if (!cached) {
    cached = loadConceptContent(dataDir, slug, lang, fields);
    contentCache.set(key, cached);
  }
  return cached;
}

function loadConceptContent<F extends string>(
  dataDir: string,
  slug: string,
  lang: Language,
  fields: readonly F[],
): ConceptContent<F> {
  const availableLanguages = readAvailableLanguages(dataDir, slug);
  const { path, language } = resolveContentPath(dataDir, slug, lang);
  const raw = readFileSync(path, 'utf-8');
  const parsed = parseFrontmatter(raw, fields);
  return { language, availableLanguages, ...parsed };
}
