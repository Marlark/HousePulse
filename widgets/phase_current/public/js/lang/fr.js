'use strict';

// The fr texts of the Phase Current widget. Loaded on demand by index.html (see loadLanguage).
STRINGS.fr = {
  loading: 'Chargement…',
  starting: 'HousePulse démarre…',
  error: 'Impossible de charger les valeurs. Nouvel essai bientôt…',
  notConfigured: 'Ajoutez le widget Flux énergétique et choisissez un compteur de réseau. Ce widget suit ses appareils.',
  noCurrent: 'Pas encore de courant par phase. Choisissez dans le widget Flux énergétique un compteur qui indique le courant de chaque phase.',
  title: 'Courant par phase',
  phase: 'Phase {n}',
  maxToday: 'max {value} aujourd\'hui',
  warning: '{phase} a atteint {value} à {time}, près du fusible principal de {fuse}.',
  redLine: 'Ligne rouge : {share} du fusible principal ({value}).',
  noFuse: 'Indiquez le fusible principal dans le widget Flux énergétique pour voir la marge.',
  curveTitle: 'Dernières 24 heures',
  curveHighest: 'Maximum : {value} à {time}',
  curveNote: 'Moyenne par quart d\'heure : les pointes courtes paraissent donc plus basses qu\'elles ne l\'étaient. Touchez à nouveau la phase pour fermer.',
  curveEmpty: 'Pas encore de courbe. Elle se remplit au fil des mesures de HousePulse.',
  tapHint: 'Touchez une phase pour sa courbe sur 24 heures.',
};
