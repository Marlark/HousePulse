'use strict';

// The sv texts of the Phase Current widget. Loaded on demand by index.html (see loadLanguage).
STRINGS.sv = {
  loading: 'Hämtar…',
  starting: 'HousePulse startar…',
  error: 'Kunde inte hämta värdena. Försöker igen strax…',
  notConfigured: 'Lägg till widgeten HousePulse Live och välj en elmätare. Den här widgeten följer dess enheter.',
  noCurrent: 'Inga fasströmmar ännu. Välj en mätare som rapporterar ström per fas i widgeten HousePulse Live.',
  title: 'Fasström',
  phase: 'Fas {n}',
  maxToday: 'max {value} idag',
  warning: '{phase} nådde {value} kl. {time}, nära huvudsäkringen på {fuse}.',
  redLine: 'Röd linje: {share} av huvudsäkringen ({value}).',
  noFuse: 'Ange huvudsäkringen i widgeten HousePulse Live för att se hur nära du är.',
  curveTitle: 'Senaste 24 timmarna',
  curveHighest: 'Högst: {value} kl. {time}',
  curveNote: 'Medelvärde per kvart, så korta toppar syns lägre än de var. Tryck på fasen igen för att stänga.',
  curveEmpty: 'Ingen kurva ännu. Den fylls på när HousePulse mäter.',
  tapHint: 'Tryck på en fas för dess 24-timmarskurva.',
};
