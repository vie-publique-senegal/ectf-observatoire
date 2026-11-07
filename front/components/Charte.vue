<script setup lang="ts">
// Sélecteur de charte du POC (bouton dans la bande + panneau latéral). Mémorisé sur l'appareil,
// partageable par lien : ?palette=terre&police=canada
import { PALETTES, FONTS, CHARTE_CLE, CHARTE_REPLI, tokensCharte } from '~/utils/charte.js'

// Charte imposée à tous les visiteurs (choix du 7 nov. 2026) : Indigo textile + Public Sans.
// Sélecteur masqué : passer CHOIX_VISIBLE à true pour le réafficher (choix mémorisé et lien ?palette= reviennent avec lui).
const DEFAUT = { p: 'indigo', f: 'public' }
const CHOIX_VISIBLE = false
const cur = useState('charte', () => ({ ...DEFAUT }))
const ouvert = ref(false)
const onglet = ref<'p' | 'f'>('p')
const route = useRoute()
const btn = ref<HTMLButtonElement>()
let apercu = false

const palette = computed(() => PALETTES.find((x: any) => x.id === cur.value.p) || PALETTES[0])
const police = computed(() => FONTS.find((x: any) => x.id === cur.value.f) || FONTS[0])
const groupes = (liste: any[]) => liste.reduce((acc: any[], x: any) => {
  const g = acc[acc.length - 1]
  if (g && g.g === x.g) g.items.push(x); else acc.push({ g: x.g, items: [x] })
  return acc
}, [])

function el(tag: string, id: string) {
  let e = document.getElementById(id)
  if (!e) { e = document.createElement(tag); e.id = id; document.body.appendChild(e) }
  return e
}
function chargerPolice(f: any) {
  if (f.base) return
  const l = el('link', 'charte-font-' + f.id) as HTMLLinkElement
  l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=' + f.q + '&display=swap'
}
function appliquer() {
  const p = palette.value, f = police.value
  el('style', 'charte-pal').textContent = p.base ? '' : tokensCharte(p)
  chargerPolice(f)
  el('style', 'charte-fnt').textContent = f.base ? '' : ':root{--font-sans:' + f.body + ',' + CHARTE_REPLI + ';--font-head:' + (f.head || f.body) + ',' + CHARTE_REPLI + '}'
  try { localStorage.setItem(CHARTE_CLE, JSON.stringify(cur.value)) } catch {}
}
function ouvrir() {
  if (!apercu) { apercu = true; FONTS.forEach(chargerPolice) }
  ouvert.value = true
  nextTick(() => document.getElementById('charte-x')?.focus())
}
function fermer() { ouvert.value = false; btn.value?.focus() }
function dire(t: string) {
  const e = document.getElementById('toast'); if (!e) return
  e.textContent = t; e.hidden = false; clearTimeout((dire as any).t); (dire as any).t = setTimeout(() => (e.hidden = true), 2200)
}
function retablir() { cur.value = { ...DEFAUT }; dire('Charte par défaut rétablie') }
function copierLien() {
  const u = location.origin + location.pathname + '?palette=' + cur.value.p + '&police=' + cur.value.f + location.hash
  const fait = () => dire('Lien copié')
  try { navigator.clipboard.writeText(u).then(fait, () => window.prompt('Lien à partager', u)) } catch { window.prompt('Lien à partager', u) }
}
const echap = (e: KeyboardEvent) => { if (e.key === 'Escape' && ouvert.value) fermer() }

onMounted(() => {
  // lien partagé > choix mémorisé > charte par défaut (seulement si le sélecteur est visible)
  if (CHOIX_VISIBLE) try { const s = JSON.parse(localStorage.getItem(CHARTE_CLE) || 'null'); if (s) cur.value = Object.assign({}, cur.value, s) } catch {}
  const q = CHOIX_VISIBLE ? route.query : {}
  if (PALETTES.some((x: any) => x.id === q.palette)) cur.value.p = String(q.palette)
  if (FONTS.some((x: any) => x.id === q.police)) cur.value.f = String(q.police)
  appliquer()
  document.addEventListener('keydown', echap)
})
onBeforeUnmount(() => document.removeEventListener('keydown', echap))
watch(cur, appliquer, { deep: true })
</script>

<template>
  <template v-if="CHOIX_VISIBLE">
  <button id="charte-btn" ref="btn" type="button" class="charte-btn" aria-haspopup="dialog" @click="ouvrir">
    <span class="dots" aria-hidden="true"><i v-for="c in [palette.brand, palette.teal, palette.cat[2]]" :key="c" :style="{ background: c }" /></span>
    <span class="lb">{{ palette.n }} · {{ police.n.split(' + ')[0] }}</span>
    <span class="sr">Changer la charte graphique</span>
  </button>
  <Teleport to="body">
    <div class="charte-veil" :hidden="!ouvert" @click="fermer" />
    <aside id="charte" class="charte" role="dialog" aria-label="Charte graphique" :hidden="!ouvert">
      <div class="charte-h"><h2>Charte graphique</h2><button id="charte-x" type="button" class="charte-x" @click="fermer">Fermer</button></div>
      <div class="charte-b">
        <p>Choisissez une palette et une police : tout le site change immédiatement, y compris les cartes et les graphiques. Le choix reste mémorisé sur cet appareil.</p>
        <div class="charte-tabs" role="tablist">
          <button id="ct-p" type="button" role="tab" :aria-selected="onglet === 'p'" @click="onglet = 'p'">Palette</button>
          <button id="ct-f" type="button" role="tab" :aria-selected="onglet === 'f'" @click="onglet = 'f'">Police</button>
        </div>
        <div id="cp-p" :hidden="onglet !== 'p'">
          <div v-for="g in groupes(PALETTES)" :key="g.g" class="charte-g">
            <h3>{{ g.g }}</h3>
            <button v-for="p in g.items" :key="p.id" type="button" class="ch-opt" :data-ch-p="p.id" :aria-pressed="cur.p === p.id" @click="cur.p = p.id">
              <b>{{ p.n }}</b><small>{{ p.d }}</small>
              <span class="sw5" aria-hidden="true"><i v-for="(c, i) in [p.brand, p.accent, p.teal, p.cat[2], p.seq[1]]" :key="i" :style="{ background: c }" /></span>
            </button>
          </div>
        </div>
        <div id="cp-f" :hidden="onglet !== 'f'">
          <div v-for="g in groupes(FONTS)" :key="g.g" class="charte-g">
            <h3>{{ g.g }}</h3>
            <button v-for="f in g.items" :key="f.id" type="button" class="ch-opt" :data-ch-f="f.id" :aria-pressed="cur.f === f.id" @click="cur.f = f.id">
              <b>{{ f.n }}</b><small>{{ f.d }}</small>
              <span class="aa" aria-hidden="true" :style="{ fontFamily: (f.head || f.body) + ',' + CHARTE_REPLI, fontWeight: 700 }">Aa</span>
              <span class="smp" :style="{ fontFamily: f.body + ',' + CHARTE_REPLI }">Taux d’exécution budgétaire : 68,4 % · Kédougou</span>
            </button>
          </div>
        </div>
      </div>
      <div class="charte-f"><button id="charte-reset" type="button" @click="retablir">Revenir à la charte par défaut</button><button id="charte-link" type="button" class="pri" @click="copierLien">Copier le lien de ce choix</button></div>
    </aside>
  </Teleport>
  </template>
</template>
