<script setup lang="ts">
/**
 * The launch film, on YouTube. The page shows its poster until someone
 * presses play, so YouTube's player (and its requests) load only then.
 * The privacy-enhanced domain sets no cookies before playback.
 */
const VIDEO_ID = '2EER8OSqfP4';
const asset = useAsset();
const POSTER = asset('/film/poster.jpg');
const embed = `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0&modestbranding=1`;
const watch = `https://youtu.be/${VIDEO_ID}`;
const started = ref(false);
</script>

<template>
  <figure class="relative mx-auto w-full max-w-5xl">
    <div class="relative aspect-video overflow-hidden rounded-2xl border border-line bg-void shadow-[0_60px_140px_-40px_#000,0_0_100px_rgba(85,207,196,0.18)]">
      <iframe
        v-if="started"
        class="size-full"
        :src="embed"
        title="local.hud launch film"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowfullscreen
        referrerpolicy="strict-origin-when-cross-origin"
      />
      <button v-else type="button" class="group absolute inset-0" @click="started = true">
        <img :src="POSTER" alt="" class="size-full object-cover" width="1280" height="720" />
        <span class="absolute inset-0 grid place-items-center bg-void/20 transition-colors group-hover:bg-void/5">
          <span class="inline-flex items-center gap-3 rounded-full bg-void/85 px-6 py-3.5 text-[15px] font-semibold text-ink shadow-[0_0_0_1px_var(--color-line),0_0_40px_rgba(85,207,196,0.35)] backdrop-blur">
            <svg viewBox="0 0 20 20" class="size-4 text-accent" fill="currentColor" aria-hidden="true"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.34-5.89a1.5 1.5 0 0 0 0-2.54L6.3 2.84Z" /></svg>
            Watch the launch film · 2:47
          </span>
        </span>
      </button>
    </div>
    <figcaption class="mt-3 text-center text-sm text-muted">
      <a :href="watch" target="_blank" rel="noreferrer" class="hover:text-ink">Watch on YouTube</a>
    </figcaption>
  </figure>
</template>
