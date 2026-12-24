import { DomSanitizer } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { ConceptFeature } from './concept-links';
import { parseMarkdown } from './markdown';

function render(raw: string, feature?: ConceptFeature): string {
  const { html } = parseMarkdown(TestBed.inject(DomSanitizer), raw, feature);
  return (html as unknown as { changingThisBreaksApplicationSecurity: string }).changingThisBreaksApplicationSecurity;
}

describe('parseMarkdown lesson links', () => {
  it('points a bare slug at the lesson of the same track, relative to the locale base', () => {
    expect(render('See [Sagas](saga-pattern).', 'system-design')).toContain('href="system-design/system-design-concepts/saga-pattern"');
    expect(render('See [Sort](mergesort).', 'algorithms-concepts')).toContain('href="algorithms/algorithms-concepts/mergesort"');
  });

  it('leaves every other link alone', () => {
    const html = render('[a](https://example.com/x) [b](/spring-concepts/y) [c](#part)', 'system-design');
    expect(html).toContain('href="https://example.com/x"');
    expect(html).toContain('href="/spring-concepts/y"');
    expect(html).toContain('href="#part"');
  });

  it('does not carry the track over to the next call', () => {
    render('[a](saga-pattern)', 'system-design');
    expect(render('[a](saga-pattern)')).toContain('href="saga-pattern"');
  });
});
