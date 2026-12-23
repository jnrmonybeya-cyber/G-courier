/**
 * Source UNIQUE de la navigation de l'application.
 * Chaque entrée porte la permission nécessaire : la sidebar n'affiche
 * un onglet que si le rôle connecté détient cette permission.
 * La même clé est vérifiée côté serveur (server/rbac.js) et par le
 * garde de routes (public/js/app.js) : ajouter un module = ajouter une
 * seule entrée ici, et le masquage par rôle est automatique.
 */
export const navigationConfig = [
  { id: 'dashboard',   label: 'Tableau de bord', icon: '▤', path: '/dashboard',     perm: 'stats.view' },
  { id: 'courriers',   label: 'Registre des courriers', icon: '✉', path: '/courriers', perm: 'mails.viewOwn' },
  { id: 'saisie',      label: 'Saisie rapide', icon: '＋', path: '/saisie',        perm: 'mails.create' },
  { id: 'utilisateurs', label: 'Utilisateurs / Équipe', icon: '⛉', path: '/utilisateurs', perm: 'users.manage' }
];

/** Renvoie les onglets visibles pour un ensemble de permissions données. */
export function navFor(can) {
  return navigationConfig.filter(item => can(item.perm));
}
