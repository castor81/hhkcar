# HHKcar – gépjárműigénylő és diszpécser rendszer

NKE HHK Katonai Távoktatási és Vizsgaközpont. **Verzió: v1.0.0 (2026-12-07)**

## Felépítés
| Réteg | Technológia |
|---|---|
| Frontend | statikus HTML + natív ES-modulok (build nélkül), Vercel |
| API | Supabase edge function `hhkcar-api` (`supabase/functions/hhkcar-api/index.ts`) |
| Adatbázis | Supabase Postgres, külön **`hhkcar` séma** (`supabase/migrations/`) – a PostgREST felé nincs kitéve |
| E-mail | n8n webhook → „KTVK email” Gmail-fiók (`MAIL_WEBHOOK_URL`) |

## Szerepkörök
* **master** – a diszpécser teljes felülete + felhasználók regisztrálása (automatikus PIN), napló, analitika. Azonosító: `master`.
* **diszpécser** – napi bontású igénylista (az Excel-minta oszlopai), Excel/PDF export, megerősítés kérése e-mailben, törlés, havi felhívás. Azonosító: `diszpecser`.
* **felhasználó** – mobilbarát igényűrlap; belépés e-mail + hatjegyű PIN.

A master és a diszpécser jelszava **nincs a repóban**: az adatbázisban PBKDF2-hash formájában tárolódik. Módosítás: belépés után *Jelszó módosítása*.

## Biztonsági megfontolások
* Jelszó/PIN: PBKDF2-SHA256 (120 000 iteráció), egyedi sóval; 5 hibás próba után 15 perc zárolás.
* Munkamenet: HMAC-aláírt token, 12 óra.
* Napló: adatbázis-trigger tiltja az UPDATE/DELETE/TRUNCATE műveletet (a mastert is).
* Az e-mailes „Igény megerősítése / törlése” gombok aláírt, egyszer használható hivatkozások (14 nap); a művelet egy köztes oldalon véglegesíthető, így a levélszkennerek nem hajtják végre.

## Edge function titkok (Supabase → Edge Functions → Secrets)
| Név | Szerep |
|---|---|
| `MAIL_WEBHOOK_URL` | az n8n „HHKcar levélküldő” workflow production webhook URL-je |
| `MAIL_WEBHOOK_TOKEN` | (opcionális) megosztott token, az `x-hhkcar-token` fejlécben megy |
| `APP_URL` | (opcionális) az alkalmazás URL-je a levelekben; alapértelmezés: lásd `index.ts` |
| `SESSION_SECRET` | (opcionális) munkamenet-kulcs; ha nincs, a szolgáltatáskulcsból származik |

## Telepítés
* Frontend: GitHub `main` → Vercel automatikus deploy.
* Edge function: `supabase functions deploy hhkcar-api --no-verify-jwt`.
* Séma: `supabase/migrations/*.sql` (a kezdő felhasználókat nem tartalmazza).
