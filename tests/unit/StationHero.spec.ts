import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import StationHero from '../../src/components/common/StationHero.vue';
import { radioVisualization } from '../../src/features/radio/stores/radioVisualization';
import { IDLE_VISUALIZER_BARS } from '../../src/features/radio/services/shoutstream-player';
import { renderStationDial, STATION_DIAL_WAVE, STATION_HERO_STYLES } from '../../shared/station-hero.mjs';

afterEach(() => { radioVisualization.value = IDLE_VISUALIZER_BARS; });

describe('StationHero', () => {
  it('renders a single accessible title, description, actions and station dial', () => {
    const wrapper = mount(StationHero, {
      props: { title: 'Programs', description: 'Explore our programs', titleId: 'programs-title', background: '' },
      slots: { default: '<a href="#programs">Explore programs</a>' },
    });
    expect(wrapper.attributes('aria-labelledby')).toBe('programs-title');
    expect(wrapper.findAll('h1')).toHaveLength(1);
    expect(wrapper.get('#programs-title').text()).toBe('Programs');
    expect(wrapper.get('.station-hero-description').text()).toBe('Explore our programs');
    expect(wrapper.get('.station-hero-actions a').attributes('href')).toBe('#programs');
    expect(wrapper.get('.station-hero-dial').attributes('aria-hidden')).toBe('true');
    expect(wrapper.get('.station-dial-wave path').attributes('d')).toBe(STATION_DIAL_WAVE);
    expect(wrapper.attributes('style')).toContain('backgroundMic.webp');
    wrapper.unmount();
  });
  it('synchronizes the programs hero waveform with the active radio player', async () => {
    const wrapper = mount(StationHero, {
      props: { title: 'Programs', description: 'Explore our programs', titleId: 'programs-title' },
    });
    const path = () => wrapper.get('.station-dial-wave path').attributes('d');
    expect(path()).toBe(STATION_DIAL_WAVE);
    radioVisualization.value = [{ height: 27, opacity: 0.9 }, { height: 6, opacity: 0.5 }];
    await flushPromises();
    expect(path()).not.toBe(STATION_DIAL_WAVE);
    radioVisualization.value = IDLE_VISUALIZER_BARS;
    await flushPromises();
    expect(path()).toBe(STATION_DIAL_WAVE);
    wrapper.unmount();
  });
  it('keeps server and Vue hero styling and dial consistent', () => {
    const html = new DOMParser().parseFromString(renderStationDial(), 'text/html');
    expect(html.querySelector('.station-dial-frequency')?.textContent).toBe('90.2FM');
    expect(html.querySelector('.station-dial-wave path')?.getAttribute('d')).toBe(STATION_DIAL_WAVE);
    expect(readFileSync('src/assets/styles/station-hero.css', 'utf8').trim()).toBe(STATION_HERO_STYLES.trim());
  });
});
