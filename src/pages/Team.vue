<template>
  <div class="team-page">
    <StaffTeam page-header />
  </div>
</template>

<script setup lang="ts">
import StaffTeam from '../components/about/StaffTeam.vue';
import { useSeo } from '../composables/useSeo';

useSeo();
</script>
