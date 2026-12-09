<script setup lang="ts">
import { FEATURES, SAFETY } from '~/data/site';
import catalog from '~/data/catalog.json';

definePageMeta({ layout: 'marketing' });

const { siteUrl, repoUrl } = useRuntimeConfig().public;
const title = 'local.hud: run your dev databases once';
const description = `Run MongoDB, PostgreSQL, Redis and ${catalog.counts.tools - 3} more dev tools once on your machine, shared by every project and managed from one page. Open source.`;

useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  ogType: 'website',
  ogUrl: `${siteUrl}/`,
  ogImage: `${siteUrl}/og.jpg`,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: 'The local.hud mark and wordmark',
  twitterCard: 'summary_large_image',
  twitterImage: `${siteUrl}/og.jpg`,
});
useHead({
  link: [{ rel: 'canonical', href: `${siteUrl}/` }],
  script: [
    {
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'local.hud',
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'macOS, Linux',
        description,
        license: 'https://opensource.org/licenses/MIT',
        url: `${siteUrl}/`,
        codeRepository: repoUrl,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      }),
    },
  ],
});
</script>

<template>
  <div>
    <MarketingHeroSection />
    <MarketingProblemFix />
    <MarketingSection id="features">
      <MarketingSectionHeading eyebrow="What you get" title="A control room for your local stack." />
      <MarketingFeatureGrid :items="FEATURES" />
    </MarketingSection>
    <MarketingCatalogSection />
    <MarketingProjectsSection />
    <MarketingAgentsSection />
    <MarketingSection>
      <MarketingSectionHeading eyebrow="Safe by default" title="Built for a machine you also live on." />
      <MarketingFeatureGrid :items="SAFETY" min="sm" />
    </MarketingSection>
    <MarketingOpenSourceSection />
    <MarketingFaqSection />
    <MarketingFinalCta />
  </div>
</template>
