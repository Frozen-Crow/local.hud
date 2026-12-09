<script setup lang="ts">
import { FAQ } from '~/data/site';
</script>

<template>
  <MarketingSection id="faq">
    <div class="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
      <MarketingSectionHeading eyebrow="Questions" title="Before you install." />
      <div class="border-t border-line">
        <UiDisclosure v-for="item in FAQ" :key="item.q" :title="item.q">{{ item.a }}</UiDisclosure>
      </div>
    </div>
  </MarketingSection>
</template>
