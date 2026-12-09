<template>
  <MarketingSection glow="amber">
    <div class="grid gap-14 md:grid-cols-2">
      <MarketingSectionHeading eyebrow="Without it" title="Every project brings its own databases." tone="amber">
        Five projects, each with its own compose file, add up to 15 containers: five MongoDBs, four Redises, three Postgres, three mail catchers. About 4 GB of memory, mostly idle, and a different port for every one.
      </MarketingSectionHeading>
      <MarketingSectionHeading eyebrow="With local.hud" title="One of each, shared by all of them.">
        Each tool runs once, in the versions you pick. Every project reaches it at one address, like
        <code class="rounded-md border border-line bg-panel px-1.5 font-mono text-[0.88em] text-ink">mongo-7.hud.localhost:27107</code>,
        that works the same from a container and from an app on your Mac.
      </MarketingSectionHeading>
    </div>
  </MarketingSection>
</template>
