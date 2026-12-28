import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import ArticleVisualEditor from '../src/components/ArticleVisualEditor.vue';
import { renderArticleMarkdown } from '../../shared/article-markdown.mjs';

const wrappers: VueWrapper[] = [];
async function open(source = 'A report', disabled = false) {
  const wrapper = mount(ArticleVisualEditor, { props: { id: 'article-canvas', modelValue: source, disabled, describedBy: 'article-help', placeholder: 'Write an article' } });
  wrappers.push(wrapper); await flushPromises(); return wrapper;
}
function updates(wrapper: VueWrapper) { return (wrapper.emitted('update:modelValue') || []).map(event => event[0] as string); }
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()));

describe('Visual article editor', () => {
  it('loads formatted text, code and media without changing the saved source or executing HTML', async () => {
    const source = '## A report\n\n**Important** and *emphasis*.\n\n- First\n- Second\n\n> A quote\n\n```html\n<b>literal code</b>\n```\n\n![Station](https://example.com/station.jpg)\n\n@[Report](https://youtu.be/Abcdefg1234)\n\n<script>attack()</script>\n\n';
    const wrapper = await open(source);
    expect(wrapper.get('h2').text()).toBe('A report');
    expect(wrapper.get('strong').text()).toBe('Important');
    expect(wrapper.findAll('li')).toHaveLength(2);
    expect(wrapper.get('blockquote').text()).toBe('A quote');
    expect(wrapper.get('pre code').text()).toBe('<b>literal code</b>');
    expect(wrapper.get('img.article-image').attributes('src')).toBe('https://example.com/station.jpg');
    expect(wrapper.get('.article-video iframe').attributes('src')).toBe('https://www.youtube-nocookie.com/embed/Abcdefg1234');
    expect(wrapper.find('script').exists()).toBe(false);
    expect(wrapper.text()).toContain('<script>attack()</script>');
    expect(updates(wrapper)).toEqual([]);
    wrapper.vm.insert('link', 'https://example.com/read', 'Read', { from: 1, to: 1 }); await flushPromises();
    const saved = updates(wrapper).at(-1)!;
    expect(saved).toContain('```html\n<b>literal code</b>\n```');
    expect(saved).toContain('![Station](https://example.com/station.jpg)');
    expect(saved).toContain('@[Report](https://youtu.be/Abcdefg1234)');
    expect(saved).toContain('- First\n- Second');
    expect(renderArticleMarkdown(saved)).not.toContain('<script>');
  });

  it('toggles selected formatting visually and retains Undo/Redo through parent echoes', async () => {
    const wrapper = await open();
    wrapper.vm.restoreSelection({ from: 3, to: 9 });
    wrapper.vm.format('bold'); await flushPromises();
    expect(wrapper.get('strong').text()).toBe('report');
    expect(updates(wrapper).at(-1)).toBe('A **report**');
    await wrapper.setProps({ modelValue: 'A **report**' });
    expect(wrapper.vm.selection()).toMatchObject({ from: 3, to: 9 });
    wrapper.vm.format('bold'); await flushPromises();
    expect(wrapper.find('strong').exists()).toBe(false);
    expect(updates(wrapper).at(-1)).toBe('A report');
    wrapper.vm.undo(); await flushPromises();
    expect(wrapper.find('strong').exists()).toBe(true);
    wrapper.vm.redo(); await flushPromises();
    expect(wrapper.find('strong').exists()).toBe(false);
  });

  it('starts a clean history when another source document replaces the content', async () => {
    const wrapper = await open();
    const initial = wrapper.emitted('state-change')!.at(-1)![0] as { canUndo: boolean };
    expect(initial.canUndo).toBe(false);
    wrapper.vm.restoreSelection({ from: 3, to: 9 }); wrapper.vm.format('italic');
    await wrapper.setProps({ modelValue: 'Another article' });
    const count = updates(wrapper).length;
    const state = wrapper.emitted('state-change')!.at(-1)![0] as { canUndo: boolean; canRedo: boolean };
    expect(state).toMatchObject({ canUndo: false, canRedo: false });
    wrapper.vm.undo(); await flushPromises();
    expect(wrapper.get('#article-canvas').text()).toBe('Another article');
    expect(updates(wrapper)).toHaveLength(count);
  });

  it('preserves source-supported links and media when editing surrounding text', async () => {
    const wrapper = await open('[Read **the report**](https://example.com/read?a=1&b=2)\n\n@[Clip](https://media.example.com/clip.mp4)');
    wrapper.vm.insert('image', 'https://example.com/a.jpg', 'A photo', { from: 1, to: 1 }); await flushPromises();
    const saved = updates(wrapper).at(-1)!;
    const html = renderArticleMarkdown(saved);
    expect(html).toContain('href="https://example.com/read?a=1&amp;b=2"');
    expect(html).toContain('<strong>the report</strong>');
    expect(html).toContain('<video controls');
    expect(saved).toContain('@[Clip](https://media.example.com/clip.mp4)');
    expect(saved).toContain('![A photo](https://example.com/a.jpg)');
  });

  it('pastes HTML as inert text and Markdown as visible formatting', async () => {
    const wrapper = await open('');
    await wrapper.get('#article-canvas').trigger('paste', { clipboardData: { getData: (kind: string) => kind === 'text/plain' ? '<img src=x onerror=attack()><iframe src="https://evil.example/"></iframe>' : '<img src=x onerror=attack()>' } });
    expect(wrapper.find('img').exists()).toBe(false); expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.text()).toContain('<img src=x onerror=attack()>');
    await wrapper.setProps({ modelValue: updates(wrapper).at(-1)! });
    await wrapper.setProps({ modelValue: '' });
    await wrapper.get('#article-canvas').trigger('paste', { clipboardData: { getData: (kind: string) => kind === 'text/plain' ? '**A report**' : '' } });
    expect(wrapper.get('strong').text()).toBe('A report');
    expect(updates(wrapper).at(-1)).toBe('**A report**');
  });

  it('handles pasted video URLs as selectable and deletable embedded video nodes', async () => {
    const wrapper = await open('');
    await wrapper.get('#article-canvas').trigger('paste', { clipboardData: { getData: () => 'https://youtu.be/Abcdefg1234' } });
    expect(wrapper.get('.article-video iframe').attributes('src')).toBe('https://www.youtube-nocookie.com/embed/Abcdefg1234');
    expect(updates(wrapper).at(-1)).toBe('@[Video](https://youtu.be/Abcdefg1234)');
    wrapper.vm.restoreSelection({ from: 1, to: 2 });
    await wrapper.get('#article-canvas').trigger('keydown', { key: 'Backspace', code: 'Backspace' });
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(updates(wrapper).at(-1)).toBe('');
  });

  it('enforces the Markdown character limit and rejects unsafe insertions without changing the article', async () => {
    const wrapper = await open('x'.repeat(20000));
    wrapper.vm.restoreSelection({ from: 1, to: 20001 }); wrapper.vm.format('bold');
    expect(wrapper.find('strong').exists()).toBe(false);
    expect(wrapper.emitted('format-error')!.at(-1)![0]).toContain('20,000');
    expect(wrapper.vm.insert('video', 'https://youtu.be/Abcdefg1234', 'Video', { from: 1, to: 1 })).toBe(false);
    expect(wrapper.vm.insert('link', 'javascript:attack()', 'Unsafe', { from: 1, to: 1 })).toBe(false);
    expect(wrapper.vm.insert('image', 'https://example.com/attack.svg', 'Unsafe', { from: 1, to: 1 })).toBe(false);
    expect(updates(wrapper)).toEqual([]);
    await wrapper.setProps({ modelValue: 'A corrected article' });
    expect(wrapper.find('.article-visual-error').exists()).toBe(false);
    expect(updates(wrapper)).toEqual([]);
  });

  it('exposes accessible initial attributes and keeps workflow-disabled articles read only', async () => {
    const wrapper = await open('A report', true);
    const surface = wrapper.get('#article-canvas');
    expect(surface.attributes()).toMatchObject({ contenteditable: 'false', 'aria-disabled': 'true', 'aria-readonly': 'true', 'aria-describedby': 'article-help', role: 'textbox', 'aria-multiline': 'true' });
    wrapper.vm.format('bold'); wrapper.vm.undo();
    expect(wrapper.vm.insert('video', 'https://youtu.be/Abcdefg1234', 'Video', { from: 1, to: 1 })).toBe(false);
    await surface.trigger('paste', { clipboardData: { getData: () => '**Changed**' } });
    expect(surface.text()).toBe('A report'); expect(updates(wrapper)).toEqual([]);
  });
});
