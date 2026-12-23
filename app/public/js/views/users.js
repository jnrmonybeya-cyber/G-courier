import { api } from '../api.js';
import { toast, esc, skeletonRows, emptyState, avatarHtml, asidePanel } from '../ui.js';

/** Gestion des comptes — Chef de Service uniquement (Prompt 3 : champ department). */
export function renderUsers(root, ctx) {
  root.innerHTML = `
  <section class="view-block">
    <div class="section-head">
      <h3>Équipe &amp; comptes</h3>
      <span class="see-all" id="users-count"></span>
    </div>
    <div class="mail-card" id="users">${skeletonRows(6)}</div>
  </section>`;

  // Formulaire de création dans le panneau droit.
  asidePanel(`
    <div class="panel-block">
      <h4 class="panel-title">Créer un utilisateur</h4>
      <form class="stack" id="user-form">
        <label class="input-field">Nom complet * (2 car. min.)
          <input name="full_name" required minlength="2" placeholder="Ex. : Fatou Ndiaye">
        </label>
        <label class="input-field">Identifiant (email) *
          <input type="email" name="email" required placeholder="fatou.ndiaye@courrier.local">
        </label>
        <label class="input-field">Service / département *
          <input name="department" required placeholder="Ex. : Secrétariat, Archives, Direction">
        </label>
        <label class="input-field">Rôle *
          <select name="role">
            <option value="OPERATEUR_SAISIE">Opérateur de Saisie — onglets chef masqués</option>
            <option value="CHEF_SERVICE">Chef de Service Courrier</option>
          </select>
        </label>
        <label class="input-field">Mot de passe temporaire * (8 car. min.)
          <input name="tempPassword" minlength="8" required placeholder="Temporaire@2026">
        </label>
        <p id="user-error" class="field error" hidden></p>
        <button class="btn accent block" type="submit">Créer le compte</button>
        <p class="hint">Un compte <strong>Opérateur de Saisie</strong> ne voit jamais les modules réservés au Chef (Tableau de bord, Utilisateurs) ni les actions de validation/assignation. Ce masquage est appliqué automatiquement dès la première connexion.</p>
      </form>
    </div>`);

  const load = async () => {
    try {
      const { users } = await api.users();
      const el = document.getElementById('users');
      if (el) el.innerHTML = users.length ? table(users) : emptyState('Aucun compte enregistré.');
      const countEl = document.getElementById('users-count');
      if (countEl) countEl.textContent = `${users.length} compte(s)`;
      document.querySelectorAll('[data-toggle]').forEach(btn  => btn.addEventListener('click', () => toggle(btn, ctx)));
      document.querySelectorAll('[data-role]').forEach(sel    => sel.addEventListener('change', () => changeRole(sel, ctx)));
      document.querySelectorAll('[data-reset]').forEach(btn   => btn.addEventListener('click', () => resetPwd(btn, ctx)));
    } catch (err) { toast(err.message, 'error'); }
  };

  const userForm = document.getElementById('user-form');
  if (userForm) {
    userForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const errBox = document.getElementById('user-error');
      errBox.hidden = true;
      try {
        const { user } = await api.createUser(Object.fromEntries(fd.entries()));
        toast(`Compte créé : ${user.email} (${user.role === 'CHEF_SERVICE' ? 'Chef' : 'Opérateur'}, ${user.department || 'sans service'}). Transmettez le mot de passe de façon sécurisée.`);
        ev.target.reset();
        load();
      } catch (err) {
        errBox.hidden = false;
        errBox.textContent = err.message;
        toast(err.message, 'error');
      }
    });
  }

  load();
}

function table(users) {
  return `<table class="mail-table">
    <thead><tr><th></th><th>Nom</th><th>Service</th><th>Identifiant</th><th>Rôle</th><th>Statut</th><th></th></tr></thead>
    <tbody>${users.map(u => `<tr>
      <td class="c-dot">${avatarHtml(u.full_name, u.id)}</td>
      <td><span class="row-subject">${esc(u.full_name)}</span></td>
      <td class="small muted">${esc(u.department || '—')}</td>
      <td class="small muted">${esc(u.email)}</td>
      <td>
        <select data-role data-id="${u.id}" title="Changer le rôle">
          <option value="OPERATEUR_SAISIE" ${u.role === 'OPERATEUR_SAISIE' ? 'selected' : ''}>Opérateur de Saisie</option>
          <option value="CHEF_SERVICE"     ${u.role === 'CHEF_SERVICE'     ? 'selected' : ''}>Chef de Service</option>
        </select>
      </td>
      <td><span class="badge ${u.is_active ? 'st-VALIDE' : 'st-REJETE'}">${u.is_active ? 'Actif' : 'Inactif'}</span></td>
      <td class="c-actions">
        <button class="btn small ghost" data-toggle data-id="${u.id}" data-active="${u.is_active ? 1 : 0}">
          ${u.is_active ? 'Désactiver' : 'Activer'}
        </button>
        <button class="btn small ghost" data-reset data-id="${u.id}">MDP</button>
      </td>
    </tr>`).join('')}</tbody></table>`;
}

async function toggle(btn, ctx) {
  try {
    await api.patchUser(Number(btn.dataset.id), { is_active: btn.dataset.active !== '1' });
    toast('Statut du compte mis à jour.');
    ctx.refresh();
  } catch (err) { toast(err.message, 'error'); }
}

async function changeRole(sel, ctx) {
  try {
    await api.patchUser(Number(sel.dataset.id), { role: sel.value });
    toast('Rôle mis à jour. La navigation de cet utilisateur s\u2019adaptera à sa prochaine connexion.');
    ctx.refresh();
  } catch (err) { toast(err.message, 'error'); ctx.refresh(); }
}

async function resetPwd(btn, ctx) {
  const pwd = prompt('Nouveau mot de passe temporaire (8 caractères minimum) :');
  if (!pwd) return;
  try {
    await api.patchUser(Number(btn.dataset.id), { tempPassword: pwd });
    toast('Mot de passe réinitialisé.');
  } catch (err) { toast(err.message, 'error'); }
}
