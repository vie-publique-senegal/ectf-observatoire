<script setup lang="ts">
// Squelette affiché pendant le premier chargement de /api/public/portail.
// Reprend la silhouette de la vue demandée (accueil, fiche territoire, autres pages)
// pour que la page ne « saute » pas quand les données arrivent.
const props = defineProps<{ vue: string }>()
const forme = computed(() => (props.vue === 'home' ? 'home' : props.vue === 'fiche' ? 'fiche' : 'liste'))
</script>

<template>
  <div class="sq" aria-busy="true" aria-live="polite">
    <span class="sr">Chargement des données…</span>

    <template v-if="forme === 'home'">
      <div class="acc" aria-hidden="true">
        <section class="acc-hero acc-band"><div class="acc-hero-in">
          <div class="stack">
            <i class="sq-b sq-fonce" style="width:92%;height:38px" />
            <i class="sq-b sq-fonce" style="width:70%;height:38px" />
            <i class="sq-b sq-fonce" style="width:84%;height:16px;margin-top:8px" />
          </div>
          <div class="stack">
            <i class="sq-b sq-fonce" style="width:40%;height:14px" />
            <i class="sq-b" style="width:100%;height:56px;background:var(--surface-000)" />
            <div class="sq-row"><i v-for="w in [90, 60, 80, 140]" :key="w" class="sq-b" :style="{ width: w + 'px', height: '32px', background: 'var(--surface-000)' }" /></div>
          </div>
        </div></section>
        <section class="acc-sec">
          <i class="sq-b" style="width:160px;height:28px" />
          <div class="acc-une">
            <div v-for="n in 4" :key="n" class="stack"><i class="sq-b" style="width:100%;height:150px" /><i class="sq-b" style="width:60%;height:12px" /><i class="sq-b" style="width:90%;height:18px" /></div>
          </div>
        </section>
        <section class="acc-sec acc-duo">
          <div class="acc-maj"><i class="sq-b" style="width:260px;height:28px" /><i v-for="l in 5" :key="l" class="sq-b" :style="{ width: 100 - l * 7 + '%', height: '16px', marginTop: '14px' }" /></div>
          <div class="acc-cles"><i v-for="l in 4" :key="l" class="sq-b" style="width:70%;height:40px;margin-top:16px;opacity:.25" /></div>
        </section>
      </div>
    </template>

    <template v-else-if="forme === 'fiche'">
      <section class="card stack" aria-hidden="true">
        <i class="sq-b" style="width:180px;height:12px" />
        <i class="sq-b" style="width:42%;height:34px" />
        <i class="sq-b" style="width:65%;height:14px" />
        <div class="sq-row" style="margin-top:12px"><i v-for="n in 5" :key="n" class="sq-b" style="width:110px;height:32px" /></div>
      </section>
      <div class="grid g4" aria-hidden="true">
        <div v-for="n in 4" :key="n" class="kpi">
          <i class="sq-b" style="width:55%;height:30px" />
          <i class="sq-b" style="width:85%;height:14px;margin-top:6px" />
        </div>
      </div>
      <div class="grid g2" aria-hidden="true">
        <div v-for="n in 2" :key="n" class="card stack"><i class="sq-b" style="width:45%;height:20px" /><i class="sq-b" style="width:100%;height:180px" /></div>
      </div>
    </template>

    <template v-else>
      <section class="stack" aria-hidden="true">
        <i class="sq-b" style="width:min(320px,70%);height:30px" />
        <i class="sq-b" style="width:min(560px,90%);height:14px" />
        <div class="sq-row" style="margin-top:8px"><i class="sq-b sq-pill" style="flex:1;max-width:420px;height:44px" /><i class="sq-b sq-pill" style="width:140px;height:44px" /></div>
      </section>
      <div class="grid g3" aria-hidden="true">
        <div v-for="n in 6" :key="n" class="card stack">
          <i class="sq-b" style="width:60%;height:18px" />
          <i class="sq-b" style="width:92%;height:12px" />
          <i class="sq-b" style="width:75%;height:12px" />
          <i class="sq-b" style="width:40%;height:28px;margin-top:6px" />
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.sq{display:flex;flex-direction:column;gap:28px}
.sq-b{display:block;border-radius:var(--r-sm);background:var(--surface-200);position:relative;overflow:hidden;max-width:100%}
.sq-b::after{content:'';position:absolute;inset:0;transform:translateX(-100%);
  background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--surface-000) 55%,transparent),transparent);
  animation:sq-vague 1.4s ease-in-out infinite}
.sq-pill{border-radius:999px}
.sq-fonce{background:var(--line)}
.sq-row{display:flex;gap:12px;flex-wrap:wrap}
.sq-carte{width:100%;aspect-ratio:1.45;border-radius:var(--r-lg)}
.kpi .sq-b+.sq-b,.card .sq-b{flex-shrink:0}
@keyframes sq-vague{to{transform:translateX(100%)}}
@media (prefers-reduced-motion:reduce){.sq-b::after{animation:none}.sq-b{animation:sq-pouls 1.6s ease-in-out infinite alternate}}
@keyframes sq-pouls{to{opacity:.6}}
</style>
