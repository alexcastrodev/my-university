#!/usr/bin/env node
// Parses every ```mermaid block of the content. A block that does not parse shows
// "Diagram could not be rendered." to the reader, and no other test notices it.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import mermaid from 'mermaid';

const root = join(import.meta.dirname, '../backend/src/seed/data');
let total = 0;
let broken = 0;
for (const file of readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.md'))) {
  for (const [, source] of readFileSync(join(root, file), 'utf8').matchAll(/^```mermaid\n(.*?)^```/gms)) {
    total++;
    try {
      await mermaid.parse(source);
    } catch (error) {
      broken++;
      console.error(`${file}\n${error.message}\n`);
    }
  }
}
// A page without appRenderConceptViz shows the source of a ```viz block instead of the animation.
const views = join(import.meta.dirname, 'src/app');
for (const file of readdirSync(views, { recursive: true }).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(join(views, file), 'utf8');
  if (html.includes('appRenderMermaid') && !html.includes('appRenderConceptViz')) {
    broken++;
    console.error(`${file}: appRenderMermaid without appRenderConceptViz\n`);
  }
}
console.log(`${total} diagrams, ${broken} broken`);
process.exit(broken || !total ? 1 : 0);
