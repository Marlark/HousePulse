'use strict';

// The pl texts of the Phase Current widget. Loaded on demand by index.html (see loadLanguage).
STRINGS.pl = {
  loading: 'Ładowanie…',
  starting: 'HousePulse się uruchamia…',
  error: 'Nie udało się pobrać wartości. Ponowna próba za chwilę…',
  notConfigured: 'Dodaj widżet Przepływ energii i wybierz licznik sieciowy. Ten widżet korzysta z jego urządzeń.',
  noCurrent: 'Brak jeszcze prądów fazowych. W widżecie Przepływ energii wybierz licznik podający prąd na każdej fazie.',
  title: 'Prąd fazowy',
  phase: 'Faza {n}',
  maxToday: 'maks. {value} dzisiaj',
  warning: '{phase}: {value} o {time}, blisko bezpiecznika głównego {fuse}.',
  redLine: 'Czerwona linia: {share} bezpiecznika głównego ({value}).',
  noFuse: 'Ustaw bezpiecznik główny w widżecie Przepływ energii, aby widzieć zapas.',
  curveTitle: 'Ostatnie 24 godziny',
  curveHighest: 'Maksimum: {value} o {time}',
  curveNote: 'Średnia z kwadransa, więc krótkie piki wyglądają na niższe, niż były. Dotknij fazy ponownie, aby zamknąć.',
  curveEmpty: 'Brak jeszcze krzywej. Wypełnia się w miarę pomiarów HousePulse.',
  tapHint: 'Dotknij fazy, aby zobaczyć jej krzywą z 24 godzin.',
};
