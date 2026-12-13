import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import MarkdownEditor from '../src/components/MarkdownEditor.vue';

const wrappers: VueWrapper[] = [];
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.restoreAllMocks(); });
function open(modelValue = '', extra = {}) {
  const wrapper: VueWrapper = mount(MarkdownEditor, { props: { id: 'test-markdown', modelValue, ...extra, 'onUpdate:modelValue': (value: string) => wrapper.setProps({ modelValue: value }) } });
  wrappers.push(wrapper);
  return wrapper;
}
const button = (wrapper: VueWrapper, label: string) => wrapper.findAll('button').find(item => item.text() === label)!;

describe('shared CMS Markdown editor', () => {
  it('shows a live contextual preview while keeping the Markdown source editable', async () => {
    const source = '## تفاصيل البرنامج\n\n**حوار مجتمعي**\n\n- الحلقة الأولى';
    const wrapper = open(source, { direction: 'rtl', lang: 'ar', headingLevel: 3 });
    await button(wrapper, 'Preview content').trigger('click');
    expect(wrapper.get('.markdown-preview h3').text()).toBe('تفاصيل البرنامج');
    expect(wrapper.get('.markdown-content strong').text()).toBe('حوار مجتمعي');
    expect(wrapper.get('textarea').element).toHaveProperty('value', source);
    await wrapper.get('textarea').setValue('## عنوان جديد\n\n*مقدمة*');
    expect(wrapper.get('.markdown-preview h3').text()).toBe('عنوان جديد');
    expect(wrapper.get('.markdown-preview em').text()).toBe('مقدمة');
  });

  it('checks pasted syntax by line without changing the source or enabling HTML', async () => {
    const source = '##Missing space\n\n**Unfinished\n\n<img src=x onerror=alert(1)>';
    const wrapper = open(source);
    await wrapper.get('textarea').trigger('paste'); await flushPromises();
    expect(wrapper.get('.markdown-check').classes()).toContain('has-issues');
    expect(wrapper.get('.markdown-check').text()).toContain('Line 1');
    await button(wrapper, 'Preview content').trigger('click');
    expect(wrapper.find('.markdown-preview img,.markdown-preview script').exists()).toBe(false);
    expect(wrapper.get('.markdown-preview').text()).toContain('<img src=x onerror=alert(1)>');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('formats selections and enforces each field’s own length limit without truncating', async () => {
    const wrapper = open('Radio', { maxLength: 9 });
    const editor = wrapper.get('textarea').element as HTMLTextAreaElement;
    editor.setSelectionRange(0, 5);
    await button(wrapper, 'Bold').trigger('click'); await flushPromises();
    expect(editor.value).toBe('**Radio**');
    expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe('Radio');
    editor.setSelectionRange(0, 9);
    await button(wrapper, 'Italic').trigger('click');
    expect(wrapper.get('.markdown-error').text()).toContain('9-character limit');
    expect(editor.value).toBe('**Radio**');
    expect(wrapper.get('textarea').attributes('maxlength')).toBe('9');
  });

  it('uses safe destinations when adding a link and preserves existing external field semantics', async () => {
    const wrapper = open('التفاصيل', { lang: 'ar', direction: 'rtl', describedBy: 'existing-help existing-error', invalid: true });
    const editor = wrapper.get('textarea').element as HTMLTextAreaElement;
    editor.setSelectionRange(0, editor.value.length);
    const prompt = vi.spyOn(window, 'prompt').mockReturnValueOnce('javascript:alert(1)').mockReturnValueOnce('https://rayanfm.net/programs/');
    await button(wrapper, 'Add link').trigger('click');
    expect(wrapper.get('.markdown-error').text()).toContain('HTTP or HTTPS');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    await button(wrapper, 'Add link').trigger('click'); await flushPromises();
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(editor.value).toBe('[التفاصيل](https://rayanfm.net/programs/)');
    expect(wrapper.get('textarea').attributes('aria-describedby')).toContain('existing-help existing-error');
    expect(wrapper.get('textarea').attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('textarea').attributes('lang')).toBe('ar');
  });

  it('prevents formatting changes while disabled and retains oversized values for parent validation', async () => {
    const source = 'Text longer than the limit';
    const wrapper = open(source, { disabled: true, maxLength: 5 });
    await button(wrapper, 'Bold').trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    expect(wrapper.get('textarea').element).toHaveProperty('value', source);
    expect(wrapper.get('textarea').attributes('disabled')).toBeDefined();
  });

  it('separates a bare link inserted at the caret from neighboring words', async () => {
    const wrapper = open('Radio text');
    const editor = wrapper.get('textarea').element as HTMLTextAreaElement;
    editor.setSelectionRange(5, 5);
    vi.spyOn(window, 'prompt').mockReturnValue('https://rayanfm.net/');
    await button(wrapper, 'Add link').trigger('click'); await flushPromises();
    expect(editor.value).toBe('Radio https://rayanfm.net/ text');
    await button(wrapper, 'Preview content').trigger('click');
    expect(wrapper.get('.markdown-preview a').attributes('href')).toBe('https://rayanfm.net/');
  });

  it('formats code containing backticks without losing the selected literal content', async () => {
    const source = 'Use `station`';
    const wrapper = open(source);
    const editor = wrapper.get('textarea').element as HTMLTextAreaElement;
    editor.setSelectionRange(4, source.length);
    await button(wrapper, 'Code').trigger('click'); await flushPromises();
    expect(editor.value).toBe('Use `` `station` ``');
    await button(wrapper, 'Preview content').trigger('click');
    expect(wrapper.get('.markdown-preview code').text()).toBe('`station`');
  });
});
