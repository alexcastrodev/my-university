import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ConceptFeature, FEATURE_ROUTES } from './concept-links';
import { marked, Renderer, Tokens } from 'marked';
import katex from 'katex';
import hljs from 'highlight.js/lib/core';
import java from 'highlight.js/lib/languages/java';
import csharp from 'highlight.js/lib/languages/csharp';
import plaintext from 'highlight.js/lib/languages/plaintext';
import rust from 'highlight.js/lib/languages/rust';
import go from 'highlight.js/lib/languages/go';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import yaml from 'highlight.js/lib/languages/yaml';
import json from 'highlight.js/lib/languages/json';
import sql from 'highlight.js/lib/languages/sql';
import dockerfile from 'highlight.js/lib/languages/dockerfile';

hljs.registerLanguage('java', java);
hljs.registerLanguage('csharp', csharp);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('go', go);
// Azure exam lessons (AI-200): Python SDK code, az CLI, Kubernetes/Container Apps YAML, JSON payloads, SQL/pgvector, Dockerfiles.
// KQL has no highlight.js grammar, so those fences fall back to plaintext.
hljs.registerLanguage('python', python);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('json', json);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('dockerfile', dockerfile);

const SHORT_CELL_CHARS = 32;

let lessonFolder = '';

const codeBlockRenderer = {
  code({ text, lang }: { text: string; lang?: string }) {
    if (lang === 'mermaid') {
      const encoded = encodeURIComponent(text);
      return `<div class="mermaid-diagram" data-mermaid-source="${encoded}"></div>`;
    }
    if (lang === 'viz') {
      const encoded = encodeURIComponent(text);
      return `<div class="concept-viz" data-viz-source="${encoded}"></div>`;
    }
    const language = lang && hljs.getLanguage(lang) ? lang : 'plaintext';
    const highlighted = hljs.highlight(text, { language }).value;
    return `<pre><div class="code-lang">${language}</div><code class="hljs language-${language}">${highlighted}</code></pre>`;
  },
  // `[Sagas](saga-pattern)` names a lesson of the same track. The browser would resolve it against
  // `<base href>`, the site root, so the track's path goes in front (no leading slash: it keeps the locale).
  link(this: Renderer, token: Tokens.Link) {
    const href = lessonFolder && /^[a-z0-9-]+$/.test(token.href) ? lessonFolder + token.href : token.href;
    return Renderer.prototype.link.call(this, { ...token, href });
  },
  // Wide tables scroll inside their own frame instead of pushing the page sideways on mobile.
  table(this: Renderer, token: Tokens.Table) {
    return `<div class="md-table">${Renderer.prototype.table.call(this, token)}</div>`;
  },
  // Short cells (dates, versions, labels) stay on one line so a narrow screen scrolls the
  // table instead of breaking "14 de novembro de 2028" into three lines. Prose cells still wrap.
  tablecell(this: Renderer, token: Tokens.TableCell) {
    const html = Renderer.prototype.tablecell.call(this, token);
    return token.text.length <= SHORT_CELL_CHARS ? html.replace(/^<(t[dh])/, '<$1 class="md-nowrap"') : html;
  },
};
marked.use({ renderer: codeBlockRenderer });

const wikiLinkExtension = {
  name: 'wikiLink',
  level: 'inline' as const,
  start(src: string) { return src.indexOf('[['); },
  tokenizer(src: string) {
    const match = /^\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]+?))?\]\]/.exec(src);
    if (!match) return undefined;
    const slug = match[1].trim();
    const label = (match[2] ?? slug).trim();
    return { type: 'wikiLink', raw: match[0], slug, label } as any;
  },
  renderer(token: any) {
    const m = /^(\d+)-(\d+)(?:-|$)/.exec(token.slug);
    const lessonId = m ? `j25-${m[1]}-${m[2]}` : token.slug;
    return `<a class="wiki-link" data-lesson-id="${lessonId}" href="#lesson/${lessonId}">${token.label}</a>`;
  },
};
marked.use({ extensions: [wikiLinkExtension] });

// LaTeX math rendered with KaTeX (plain string output, so it works under SSR too): `$$...$$` as display math (its own block or
// inline), `$...$` as inline math. Inline delimiters follow Pandoc's rule (no space right inside
// the dollars, no digit right after the closing one) so prices like "$5 or $10" stay plain text.
// A literal dollar in prose is written `\$`; dollars inside code spans and blocks are untouched.
function renderMath(tex: string, displayMode: boolean): string {
  return katex.renderToString(tex.trim(), { displayMode, throwOnError: false, output: 'htmlAndMathml' });
}

const blockMathExtension = {
  name: 'blockMath',
  level: 'block' as const,
  start(src: string) {
    const match = /^\$\$/m.exec(src);
    return match ? match.index : undefined;
  },
  tokenizer(src: string) {
    const match = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
    if (!match) return undefined;
    return { type: 'blockMath', raw: match[0], text: match[1] } as any;
  },
  renderer(token: any) {
    return `<div class="math-display">${renderMath(token.text, true)}</div>\n`;
  },
};

const inlineMathExtension = {
  name: 'inlineMath',
  level: 'inline' as const,
  start(src: string) {
    const match = /(?<![\\\w$])\$/.exec(src);
    return match ? match.index : undefined;
  },
  tokenizer(src: string) {
    const display = /^\$\$([^$]+?)\$\$/.exec(src);
    if (display) return { type: 'inlineMath', raw: display[0], text: display[1], displayMode: true } as any;
    const match = /^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<![\s\\])\$(?![\d$])/.exec(src);
    if (!match) return undefined;
    return { type: 'inlineMath', raw: match[0], text: match[1], displayMode: false } as any;
  },
  renderer(token: any) {
    return token.displayMode
      ? `<span class="math-display">${renderMath(token.text, true)}</span>`
      : renderMath(token.text, false);
  },
};
marked.use({ extensions: [blockMathExtension, inlineMathExtension] });

let deepDiveDefinitions: Map<string, string> = new Map();
let deepDiveTriggers: { id: string; phrase: string }[] = [];

const deepDiveDefinitionExtension = {
  name: 'deepDiveDefinition',
  level: 'block' as const,
  start(src: string) {
    const match = /^\[\^([\w-]+)\]:/m.exec(src);
    return match ? match.index : undefined;
  },
  tokenizer(src: string) {
    const match = /^\[\^([\w-]+)\]:[ \t]*([\s\S]*?)(?=\n\[\^[\w-]+\]:|\n#{1,6} |$)/.exec(src);
    if (!match) return undefined;
    return { type: 'deepDiveDefinition', raw: match[0], id: match[1], body: match[2].trim() } as any;
  },
  renderer(token: any) {
    deepDiveDefinitions.set(token.id, marked.parse(token.body) as string);
    return '';
  },
};

const deepDiveTriggerExtension = {
  name: 'deepDiveTrigger',
  level: 'inline' as const,
  start(src: string) { return src.indexOf('{{'); },
  tokenizer(src: string) {
    const match = /^\{\{([^{}]+)\}\}\[\^([\w-]+)\]/.exec(src);
    if (!match) return undefined;
    return { type: 'deepDiveTrigger', raw: match[0], phrase: match[1], id: match[2] } as any;
  },
  renderer(token: any) {
    deepDiveTriggers.push({ id: token.id, phrase: token.phrase });
    return `<span class="deep-dive-trigger" data-deepdive-id="${token.id}">${token.phrase}</span>`;
  },
};
marked.use({ extensions: [deepDiveDefinitionExtension, deepDiveTriggerExtension] });

export function parseMarkdown(
  sanitizer: DomSanitizer,
  raw: string,
  feature?: ConceptFeature,
): { html: SafeHtml; deepDives: { id: string; phrase: string; html: SafeHtml }[] } {
  deepDiveDefinitions = new Map();
  deepDiveTriggers = [];
  lessonFolder = feature ? `${FEATURE_ROUTES[feature].slice(1)}/` : '';
  const rawHtml = marked.parse(raw) as string;
  const deepDives = deepDiveTriggers
    .filter(({ id }) => deepDiveDefinitions.has(id))
    .map(({ id, phrase }) => ({
      id,
      phrase,
      html: sanitizer.bypassSecurityTrustHtml(deepDiveDefinitions.get(id)!),
    }));
  return { html: sanitizer.bypassSecurityTrustHtml(rawHtml), deepDives };
}
