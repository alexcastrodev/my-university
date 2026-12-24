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
console.log(`${total} diagrams, ${broken} broken`);
process.exit(broken || !total ? 1 : 0);
