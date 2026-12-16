import { describe, expect, it } from 'vitest';
import { compileStyle, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

describe('program card RTL styles', () => {
  it('rotates only the details arrow, never the page or its RTL containers', () => {
    const source = readFileSync(new URL('../../src/features/programs/components/ProgramCard.vue', import.meta.url), 'utf8');
    const { descriptor } = parse(source);
    const result = compileStyle({
      source: descriptor.styles[0].content,
      filename: 'ProgramCard.vue',
      id: 'data-v-regression',
      scoped: true,
    });
    expect(result.errors).toEqual([]);
    const rotationRules = result.code.match(/[^{}]+\{[^{}]*rotate\(180deg\)[^{}]*\}/g) || [];
    expect(rotationRules).toHaveLength(1);
    const selector = rotationRules[0]?.split('{')[0]?.trim();
    expect(selector).toBe('[dir="rtl"] .details-arrow[data-v-regression]');
  });
});
