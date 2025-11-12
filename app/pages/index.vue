<template>
  <!-- Delegate to existing Home page component to serve as root route -->
  <Home />
</template>

<script setup lang="ts">
// Re-use the existing Home page implementation for the / route
import Home from "./Home.vue";
</script>
