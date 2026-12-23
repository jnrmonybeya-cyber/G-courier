import { api } from './api.js';
import { usePermissions } from './usePermissions.js';
import { navigationConfig, navFor } from './navigationConfig.js';
import { renderLogin } from './views/login.js';
import { renderForbidden } from './views/forbidden.js';
import { renderDashboard } from './views/dashboard.js';
import { renderMails } from './views/mails.js';
import { renderMailDetail } from './views/mail-detail.js';
import { renderSaisie } from './views/saisie.js';
import { renderUsers } from './views/users.js';
import { esc, navIcon, iconSearch, iconBell, iconGear, iconArrowRight, initialsOf, asideSkeleton } from './ui.js';

/* ------------------------------------------------------------------ *
 * Routes applicatives : chacune déclare la permission requise.
 * Garde de route : non connecté -> /login ; permission manquante -> 403.
 * ------------------------------------------------------------------ */
const ROUTES = [
  { path: /^\/login$/,              view: renderLogin,     isPublic: true },
  { path: /^\/dashboard$/,         view: renderDashboard, perm: 'stats.view',    title: 'Tableau de bord' },
  { path: /^\/courriers$/,          view: renderMails,      perm: 'mails.viewOwn', title: 'Registre des courriers' },
  { path: /^\/courriers\/(\d+)$/,   view: renderMailDetail, perm: 'mails.viewOwn', title: 'Détail du courrier', detail: true },
  { path: /^\/saisie$/,            view: renderSaisie,     perm: 'mails.create',  title: 'Saisie rapide' },
  { path: /^\/saisie\/(\d+)$/,      view: renderSaisie,    perm: 'mails.create',  title: 'Correction de saisie', detail: true },
  { path: /^\/utilisateurs$/,       view: renderUsers,      perm: 'users.manage', title: 'Utilisateurs / Équipe' }
];

const app = document.getElementById('app');
const state = { user: null, permissions: usePermissions(null) };
let globalSearchBound = false;

const ctx = {
  get permissions() { return state.permissions; },
  navigate(path) { history.pushState({}, '', path); render(); },
  refresh() { render(); },
  onLogin(user) { state.user = user; state.permissions = usePermissions(user); ctx.navigate(defaultHome(user.role)); }
};

function defaultHome(role) {
  return role === 'CHEF_SERVICE' ? '/dashboard' : '/saisie';
}

/* --------- Shell 3 colonnes : sidebar sombre / centre / panneau droit --------- */

function shell(contentHtml, activePath) {
  const navItems = navFor(state.permissions.can);
  const isChef = state.permissions.isChef;
  const html = `
  <aside class="sidebar">
    <div class="brand">
      <div class="brand-name">G<span class="brand-dot">·</span>Courrier</div>
      <p class="brand-sub">Registre &amp; validation du service</p>
    </div>
    <nav class="nav">
      ${navItems.map(item => `
        <a class="nav-item ${activePath === item.path ? 'active' : ''}" href="${item.path}">
          ${navIcon(item.id)}<span>${esc(item.label)}</span>
        </a>`).join('')}
    </nav>
    <div class="sidebar-quick">
      <p class="quick-title">Raccourcis</p>
      <a class="quick-link" href="/saisie?direction=IN">${iconArrowRight()} Saisir Entrant</a>
      <a class="quick-link" href="/saisie?direction=OUT">${iconArrowRight()} Saisir Sortant</a>
    </div>
    <a class="sidebar-cta" href="/saisie"><span class="cta-plus">＋</span> Nouveau courrier</a>
    <p class="side-foot">Navigation filtrée par rôle : ${navItems.length} module(s) visible(s) sur ${navigationConfig.length}.</p>
  </aside>
  <main class="content">
    <header class="topbar">
      <div class="search-bar">${iconSearch()}<input id="global-search" type="search" placeholder="Rechercher un courrier, une référence…" aria-label="Recherche globale"></div>
      <div class="topbar-title"><h2>${esc(state.routeTitle || '')}</h2></div>
      <div class="topbar-actions">
        <span class="role-badge ${isChef ? 'chef' : ''}">${esc(state.permissions.roleLabel)}</span>
        <button class="btn ghost small" id="logout">Déconnexion</button>
      </div>
    </header>
    <div class="page" id="view">${contentHtml || ''}</div>
  </main>
  <aside class="sidepanel">
    <header class="panel-head">
      <span class="bell-wrap icon-btn">${iconBell()}<span class="notif-dot"></span></span>
      <span class="icon-btn">${iconGear()}</span>
      <span class="avatar me" title="${esc(state.user.full_name)}">${esc(initialsOf(state.user.full_name))}</span>
      <div class="panel-user">
        <strong>${esc(state.user.full_name)}</strong>
        <span>${esc(state.permissions.roleLabel)}</span>
      </div>
    </header>
    <div class="panel-body" id="aside">
      ${asideSkeleton()}
    </div>
  </aside>`;

  // Recherche globale de la topbar : hors registre, « Entrée » bascule vers
  // /courriers?q=… ; sur le registre, la vue filtre elle-même en direct.
  if (!globalSearchBound) {
    globalSearchBound = true;
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || !ev.target || ev.target.id !== 'global-search') return;
      if (location.pathname === '/courriers') return;
      const q = ev.target.value.trim();
      history.pushState({}, '', `/courriers${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      render();
    });
  }
  return html;
}

/* ---------------- Routeur + gardes ---------------- */

async function render() {
  const path = location.pathname;

  // Garde 1 — session : sans utilisateur authentifié, seule la page de connexion existe.
  if (!state.user) {
    let user = null;
    try { ({ user } = await api.me()); } catch { /* non authentifié */ }
    state.user = user && user.id ? user : null;
    state.permissions = usePermissions(state.user);
    if (!state.user) {
      if (path !== '/login') history.replaceState({}, '', '/login');
      return renderLoginOnly();
    }
  }

  // Garde 2 — redirection post-connexion vers l'espace propre au rôle.
  if (path === '/login') {
    history.replaceState({}, '', defaultHome(state.user.role));
    return render();
  }

  const route = ROUTES.find(r => r.path.test(path));
  if (!route || route.isPublic) {
    history.replaceState({}, '', defaultHome(state.user.role));
    return render();
  }

  // Garde 3 — RBAC : route réservée à un rôle non détenu -> page 403 propre
  // (les endpoints correspondants sont également bloqués côté serveur).
  if (route.perm && !state.permissions.can(route.perm)) {
    state.routeTitle = 'Accès refusé';
    app.innerHTML = shell('', null);
    bindLogout();
    renderForbidden(app.querySelector('#view'), ctx, path);
    return;
  }

  // Rendu autorisé.
  state.routeTitle = route.title || '';
  const match = path.match(route.path);
  app.innerHTML = shell('', activeNavPath(path));
  bindLogout();
  const container = app.querySelector('#view');
  if (route.detail) route.view(container, ctx, Number(match[1]));
  else route.view(container, ctx);
}

function renderLoginOnly() {
  state.routeTitle = 'Connexion';
  renderLogin(app, ctx);
}

function activeNavPath(path) {
  if (path.startsWith('/courriers')) return '/courriers';
  if (path.startsWith('/saisie')) return '/saisie';
  if (path.startsWith('/utilisateurs')) return '/utilisateurs';
  if (path.startsWith('/dashboard')) return '/dashboard';
  return null;
}

function bindLogout() {
  const btn = app.querySelector('#logout');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    try { await api.logout(); } catch { /* la session expire de toute façon */ }
    state.user = null;
    state.permissions = usePermissions(null);
    history.pushState({}, '', '/login');
    render();
  });
}

document.addEventListener('click', (ev) => {
  const a = ev.target.closest('a[href^="/"]');
  if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
  if (!a.getAttribute('href').startsWith('/api/')) {
    ev.preventDefault();
    history.pushState({}, '', a.getAttribute('href'));
    render();
  }
});
window.addEventListener('popstate', render);
render();
