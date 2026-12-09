<!-- The shell of every marketing page: header, the page, footer. -->
<script setup lang="ts">
const asset = useAsset();
useHead({ link: [{ rel: 'icon', type: 'image/svg+xml', href: asset('/favicon.svg') }] });
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-void text-ink">
    <MarketingSiteHeader />
    <main id="top" class="flex-1"><slot /></main>
    <MarketingSiteFooter />
  </div>
</template>
