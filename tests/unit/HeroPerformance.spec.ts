import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { useRandomBackground } from '../../src/composables/useRandomBackground';

describe('initial hero rendering', () => {
  it('selects the same non-empty background before and after mounting', async () => {
    const beforeMount = useRandomBackground().currentBackground.value;
    const wrapper = mount({
      setup: () => useRandomBackground(),
      template: '<section :style="{ backgroundImage: `url(\'${currentBackground}\')` }" />',
    });
    expect(beforeMount).toContain('/images/background/backgroundMic.webp');
    expect(wrapper.element.getAttribute('style')).toContain(beforeMount);
    await wrapper.vm.$nextTick();
    expect(wrapper.element.getAttribute('style')).toContain(beforeMount);
    wrapper.unmount();
  });
});
