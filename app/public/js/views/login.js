import { api } from '../api.js';
import { toast } from '../ui.js';

/** Page de connexion avec boutons de démo rapide (Prompt 3). */
export function renderLogin(root, ctx) {
  root.innerHTML = `
  <div class="login-screen">
    <form class="login-card" id="login-form">
      <div class="login-logo">G<span class="brand-dot">·</span>Courrier</div>
      <h1>Registre du Courrier Administratif</h1>
      <p class="sub">Connexion sécurisée — Service Courrier</p>

      <div class="demo-btns">
        <button type="button" class="btn ghost small demo-btn" data-email="chef@courrier.local" data-pwd="Chef@2026">
          🏛 Chef de Service (démo)
        </button>
        <button type="button" class="btn ghost small demo-btn" data-email="operateur@courrier.local" data-pwd="Saisie@2026">
          ✏️ Opérateur de Saisie (démo)
        </button>
      </div>

      <label class="input-field">Identifiant (email)
        <input type="email" name="email" autocomplete="username" required placeholder="prenom.nom@administration">
      </label>
      <label class="input-field">Mot de passe
        <input type="password" name="password" autocomplete="current-password" required placeholder="••••••••">
      </label>
      <p id="login-error" class="field error" hidden></p>
      <button class="btn accent block" type="submit">Se connecter</button>
      <p class="hint">Les boutons ci-dessus remplissent automatiquement les champs avec les comptes de démonstration.</p>
    </form>
  </div>`;

  const form = root.querySelector('#login-form');
  const errBox = form.querySelector('#login-error');

  // Boutons démo : préremplissage instantané des champs.
  form.querySelectorAll('.demo-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      form.elements.email.value = btn.dataset.email;
      form.elements.password.value = btn.dataset.pwd;
      errBox.hidden = true;
    });
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    errBox.hidden = true;
    const fd = new FormData(form);
    try {
      const { user } = await api.login(String(fd.get('email')), String(fd.get('password')));
      toast(`Bienvenue, ${user.full_name} (${user.role === 'CHEF_SERVICE' ? 'Chef de Service' : 'Opérateur de Saisie'})`);
      ctx.onLogin(user);
    } catch (err) {
      errBox.hidden = false;
      errBox.textContent = err.message;
      toast(err.message, 'error');
    }
  });
}
