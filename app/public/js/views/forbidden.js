import { esc, iconLock } from '../ui.js';

/** Page 403 : affichée quand un rôle tente d'atteindre une route réservée par URL directe. */
export function renderForbidden(root, ctx, attempt) {
  root.innerHTML = `
  <div class="forbidden">
    <span class="f-ico">${iconLock()}</span>
    <div class="code">403</div>
    <h2>Accès refusé</h2>
    <p class="muted">Votre rôle (${esc(ctx.permissions.roleLabel)}) ne permet pas d'ouvrir <code>${esc(attempt || 'cette page')}</code>.</p>
    <p class="small muted">Cette tentative a également été bloquée par l'API : aucun onglet ni endpoint réservé au Chef de Service n'est accessible à un Opérateur de Saisie.</p>
    <div class="actions" style="justify-content:center">
      <a class="btn accent" href="${ctx.permissions.isChef ? '/dashboard' : '/saisie'}">Revenir à mon espace</a>
    </div>
  </div>`;
}
