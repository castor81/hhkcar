# Változásnapló

## v1.3.0 – 2026-12-07
* Master: Excel import a Felhasználók oldalon. Mintaexcel letöltése, .xlsx feltöltése (húzással is), a felhasználók soronként megjelennek a kitöltött adatokkal és generált PIN-kóddal (szerkeszthető, újragenerálható). Soronként pulzáló „Regisztráció” és „Regisztráció + kiküldés” gomb; ellenőrzés (hibás vagy duplikált e-mail, már regisztrált cím), „Összes: regisztráció + kiküldés”, eredmény letöltése Excelben (PIN-ekkel).

## v1.2.1 – 2026-12-07
* Jelszó / PIN módosítása: látható kulcs-gomb a fejlécben (master, diszpécser, felhasználó), megjelenítés-ikon, erősségjelzés és hibaüzenetek a párbeszédablakban.
* Rövid (12 karakternél rövidebb) jelszóval belépő master / diszpécser figyelmeztető sávot kap a jelszó módosítására.

## v1.2.0 – 2026-12-07
* Arculat: az NKE emblémája a fejlécben, a belépő és a visszaigazoló oldalon, valamint favicon (assets/).

## v1.1.3 – 2026-12-07
* Az igénylő e-mailes „Törlés kérése” válasza már nem töröl: új „Törlést kért” állapot, pirosan jelölve a diszpécseri listán (aktív igények között marad). A tényleges törlés joga a diszpécseré / masteré.
* Migráció: 20261207_002_delete_requested.sql.

## v1.1.2 – 2026-12-07
* Javítás: az e-mailes megerősítő oldal (respond.html) üres maradt, mert a CSP tiltotta az inline scriptet – a kód külső fájlba (js/respond.js, js/theme-init.js) került.
* Diszpécseri lista: a megerősített igény sora zöld, a törölt (pl. igénylő által e-mailben törölt) soré piros; igénylői törlés beérkezésekor a „Törölt igények” szakasz automatikusan kinyílik.

## v1.1.1 – 2026-12-07
* Mobil UI: a háttér villogásának javítása – érintőképernyőn / keskeny kijelzőn statikus háttér, kisebb üvegblur-erősség (az animált, elmosott foltok és a backdrop-filter együtt képkockánként újrafestettek).

## v1.1.0 – 2026-12-07
* Diszpécseri lista: automatikus (20 mp-es) és fókuszváltáskor történő frissítés + kézi frissítés gomb; az igénylő e-mailes megerősítése / törlése így megjelenik, értesítéssel.
* Felhasználók menü a diszpécsernek is; felhasználótörlés gomb (diszpécser és master). A törölt felhasználó igényei megmaradnak, a napló rögzíti a törlést.
* Analitika: a szűrősáv elemei nem fedik egymást.
* n8n levélküldő workflow exportja: docs/n8n-hhkcar-mail.json (a token cserélendő).

## v1.0.0 – 2026-12-07
* Első kiadás: háromszintű hozzáférés (master / diszpécser / felhasználó), PIN-es belépés.
* Felhasználói igényűrlap: térképes hely- és menetvonal-kijelölés (zászlók), naptár + idő, görgethető számlapok, kétlépcsős véglegesítés, másolat e-mailben.
* Diszpécser: napi bontású lista az Excel-minta szerint, Excel/PDF export, megerősítés kérése e-mailben, törölt igények, havi felhívás dupla megerősítéssel.
* Master: felhasználói regisztráció PIN-generálással és e-mailes kiküldéssel, append-only napló, analitika dashboard.
* Glassmorph / fluid UI, sötét–világos váltó.
