/** Utilitaires UI : icônes SVG, badges, toasts, squelettes, donut, panneau droit. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* -------- Icônes SVG inline (stroke 1.5px, aucune dépendance) -------- */
const svg = (inner, size = 18) =>
  `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const iconSearch    = () => svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16);
export const iconBell      = () => svg('<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>');
export const iconGear      = () => svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.82-.33 1.6 1.6 0 0 0-1 1.47V21a2 2 0 1 1-4 0v-.09a1.6 1.6 0 0 0-1-1.47 1.6 1.6 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .33-1.82 1.6 1.6 0 0 0-1.47-1H3a2 2 0 1 1 0-4h.09a1.6 1.6 0 0 0 1.47-1 1.6 1.6 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.82.33h.09a1.6 1.6 0 0 0 1-1.47V3a2 2 0 1 1 4 0v.09a1.6 1.6 0 0 0 1 1.47 1.6 1.6 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.33 1.82v.09a1.6 1.6 0 0 0 1.47 1H21a2 2 0 1 1 0 4h-.09a1.6 1.6 0 0 0-1.47 1z"/>');
export const iconFolder    = () => svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', 22);
export const iconArrowRight= () => svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>', 14);
export const iconLock      = () => svg('<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>', 46);
export const iconInbox     = () => svg('<path d="M12 3v8"/><path d="m8 7 4 4 4-4"/><rect x="3" y="11" width="18" height="10" rx="2"/>', 16);
export const iconSend      = () => svg('<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>', 16);
export const iconCheck     = () => svg('<path d="m4 12 5 5L20 6"/>', 16);
export const iconAlert     = () => svg('<path d="M12 9v4"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>', 16);
export const iconUpload    = () => svg('<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>', 22);
export const iconArchive   = () => svg('<rect x="2" y="4" width="20" height="4" rx="1"/><path d="M4 8v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>', 16);

const NAV_ICONS = {
  dashboard:    '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  courriers:    '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  saisie:       '<path d="M12 5v14"/><path d="M5 12h14"/>',
  utilisateurs: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.5a3.5 3.5 0 0 1 0 7"/><path d="M17.5 14.5a6.5 6.5 0 0 1 4 5.5"/>'
};
export const navIcon = (id) => svg(NAV_ICONS[id] || NAV_ICONS.courriers);

/* -------- Avatars -------- */
const AV_TONES = ['av-blue', 'av-mint', 'av-coral', 'av-amber', 'av-slate'];

export function initialsOf(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0] ? p[0].toUpperCase() : '').join('') || '?';
}
export function avatarHtml(name, tone = 0, cls = '') {
  return `<span class="avatar ${AV_TONES[tone % AV_TONES.length]} ${cls}" title="${esc(name || '')}">${esc(initialsOf(name))}</span>`;
}
export function avatarStack(names) {
  const list = (names || []).slice(0, 4);
  if (!list.length) return avatarHtml('Service Courrier', 3);
  return `<span class="avatars">${list.map((n, i) => avatarHtml(n, i)).join('')}</span>`;
}

/* -------- Donut chart SVG (pur, sans lib externe) --------
 * segments = [{ value, color, label }]  — partition additive réelle.
 * La légende liste chaque segment sous l\u2019anneau. */
export function donutChart(segments, pct, label = 'Traités') {
  const R = 54, C = 2 * Math.PI * R;
  const total = segments.reduce((s, x) => s + Math.max(Number(x.value) || 0, 0), 0) || 1;
  let acc = 0;
  const arcs = segments.map((s) => {
    const len = (Math.max(Number(s.value) || 0, 0) / total) * C;
    const arc = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${s.color}" stroke-width="16" stroke-linecap="butt"
      stroke-dasharray="${Math.max(len - 2, 0)} ${C}" stroke-dashoffset="${-acc}"/>`;
    acc += len;
    return arc;
  }).join('');
  const legendItems = segments.map(s =>
    `<span class="donut-legend-item"><span class="donut-swatch" style="background:${s.color}"></span>${esc(s.label || '')} <strong>${Number(s.value) || 0}</strong></span>`
  ).join('');
  return `<div class="donut-wrap">
    <svg class="donut-chart" viewBox="0 0 140 140" role="img" aria-label="Taux de traitement ${Math.round(Number(pct) || 0)}%">
      <circle cx="70" cy="70" r="${R}" fill="none" stroke="#EEF1F7" stroke-width="16"/>
      <g transform="rotate(-90 70 70)">${arcs}</g>
      <text class="donut-value" x="70" y="68" text-anchor="middle">${Math.round(Number(pct) || 0)}%</text>
      <text class="donut-label" x="70" y="86" text-anchor="middle">${esc(label)}</text>
    </svg>
    <div class="donut-legend">${legendItems}</div>
  </div>`;
}

export function statRow(label, value, iconSvg, tone) {
  return `<div class="stat-row"><span class="stat-ico tone-${esc(tone)}">${iconSvg}</span>
    <span class="stat-label">${esc(label)}</span><span class="stat-value">${Number(value) || 0}</span></div>`;
}

/** Remplit le panneau droit depuis n\u2019importe quelle vue. */
export function asidePanel(html) {
  const host = document.getElementById('aside');
  if (host) host.innerHTML = html;
}
export function asideSkeleton() {
  return `${donutChart([
    { value: 6, color: '#2DCE98', label: 'Validés' },
    { value: 3, color: '#FFA800', label: 'En attente' },
    { value: 2, color: '#4E8DF5', label: 'Assignés' }
  ], 0)}
  <div class="panel-block">${skeletonRows(4)}</div>`;
}

/* -------- Enums & libellés (source unique partagée avec le serveur) -------- */

/** Machine à états (Prompt 3) */
export const STATUS_LABELS = {
  RECU:    'Reçu',
  ASSIGNE: 'Assigné',
  VALIDE:  'Validé',
  REJETE:  'Rejeté',
  ARCHIVE: 'Archivé'
};
export const PRIORITY_LABELS = { BASSE: 'Basse', NORMALE: 'Normale', URGENTE: 'Urgente' };
export const DIRECTION_LABELS = { IN: 'Entrant', OUT: 'Sortant' };
export const ACTION_LABELS = {
  CREATION:    'Création',
  MODIFICATION:'Modification',
  RESOUMISSION:'Re-soumission',
  VALIDATION:  'Validation',
  REJET:       'Rejet',
  ASSIGNATION: 'Assignation',
  ARCHIVAGE:   'Archivage'
};

export function statusBadge(status) {
  return `<span class="badge st-${esc(status)}">${esc(STATUS_LABELS[status] || status)}</span>`;
}
export function priorityBadge(priority) {
  return `<span class="badge pr-${esc(priority)}">${esc(PRIORITY_LABELS[priority] || priority)}</span>`;
}
export function directionBadge(direction) {
  return `<span class="badge dir-${esc(direction)}">${esc(DIRECTION_LABELS[direction] || direction)}</span>`;
}

/** Pastille carrée colorée : urgence > statut > direction. */
export function rowDot(mail) {
  if (!mail) return '<span class="row-dot dot-RECU">?</span>';
  let key = mail.direction === 'IN' ? 'IN' : 'OUT';
  if (mail.priority === 'URGENTE') key = 'URGENTE';
  else if (mail.status === 'REJETE') key = 'REJETE';
  else if (mail.status === 'ARCHIVE') key = 'ARCHIVE';
  else if (mail.status === 'VALIDE') key = 'VALIDE';
  else if (mail.status === 'ASSIGNE') key = 'ASSIGNE';
  return `<span class="row-dot dot-${esc(key)}">${mail.direction === 'IN' ? 'E' : 'S'}</span>`;
}

/* -------- Dialogue d\u2019assignation (agent obligatoire) -------- */
export function openAssignDialog(agents) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'dialog-backdrop';
    backdrop.innerHTML = `
      <form class="dialog" role="dialog" aria-modal="true" aria-label="Assigner le courrier">
        <h4>Assigner le courrier</h4>
        <label class="input-field">Agent de traitement *
          <select name="assignedToId" required>
            <option value="">— Choisir un agent actif —</option>
            ${agents.map(u => `<option value="${u.id}">${esc(u.full_name)}${u.department ? ` — ${esc(u.department)}` : ''} (${u.role === 'CHEF_SERVICE' ? 'Chef' : 'Opérateur'})</option>`).join('')}
          </select>
        </label>
        <label class="input-field">Consigne / commentaire
          <textarea name="comment" rows="3" placeholder="Motif, consigne de traitement…"></textarea>
        </label>
        <div class="actions">
          <button type="button" class="btn ghost small" data-cancel>Annuler</button>
          <button type="submit" class="btn accent small">Assigner</button>
        </div>
      </form>`;
    const close = (v) => { backdrop.remove(); resolve(v); };
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(null); });
    backdrop.querySelector('[data-cancel]').addEventListener('click', () => close(null));
    backdrop.querySelector('.dialog').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const assignedToId = Number(fd.get('assignedToId'));
      if (!assignedToId) { toast('Sélectionnez un agent de traitement avant d\u2019assigner.', 'error'); return; }
      close({ assignedToId, comment: String(fd.get('comment') || '') });
    });
    document.body.appendChild(backdrop);
  });
}

/* -------- Toasts, squelettes, états vides -------- */
export function toast(message, kind = 'success') {
  const host = document.getElementById('toasts');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast ${kind === 'error' ? 'error' : ''}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
export function skeletonRows(n = 4) {
  return Array.from({ length: n }, () => '<div class="skeleton" style="height:38px"></div>').join('');
}
export function emptyState(text) {
  return `<div class="empty">${esc(text)}</div>`;
}
export function fmtDate(value) {
  if (!value) return '—';
  return String(value).replace('T', ' ').slice(0, 16);
}
