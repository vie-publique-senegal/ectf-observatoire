<script setup lang="ts">
definePageMeta({ layout: 'gestion' })
useHead({ title: 'Connexion · Espace gestion ONDDL' })
const route = useRoute()
const moi = useMoi()
const email = ref('')
const motDePasse = ref('')
const erreur = ref('')
const envoi = ref(false)
async function connexion() {
  erreur.value = ''
  envoi.value = true
  try {
    moi.value = await $fetch('/api/gestion/connexion', { method: 'POST', body: { email: email.value, password: motDePasse.value } }) as any
    await navigateTo((route.query.suite as string) || '/gestion')
  } catch (e: any) {
    erreur.value = e?.data?.statusMessage ?? 'Connexion impossible'
  } finally {
    envoi.value = false
  }
}
</script>

<template>
  <div class="stack l" style="max-width:480px;margin:0 auto">
    <div class="stack">
      <h1>Espace gestion</h1>
      <p class="muted">Connectez-vous avec votre compte de l'atelier de l'Observatoire (analyste, validateur ou administrateur).</p>
    </div>
    <form class="card stack" @submit.prevent="connexion">
      <label class="field">Adresse électronique<input v-model="email" type="email" autocomplete="username" required></label>
      <label class="field">Mot de passe<input v-model="motDePasse" type="password" autocomplete="current-password" required></label>
      <p v-if="erreur" class="err small" role="alert">{{ erreur }}</p>
      <button class="btn pri" type="submit" :disabled="envoi">{{ envoi ? 'Connexion…' : 'Se connecter' }}</button>
    </form>
    <p class="cap">Les comptes sont créés par l'administrateur dans l'atelier Directus. Mot de passe oublié : demandez-lui une réinitialisation.</p>
  </div>
</template>
