# Vaskelista

Ukentlig vaskeliste for kollektivet (Alexander, Olav, Ånund og Simon).
Man skanner en QR-kode, velger navnet sitt første gang og ser hvilken sone man har, hva som må gjøres og hvor lenge det er igjen.
Sonene byttes hver 2. uke. Når man trykker «Ferdig», vises scoreboardet, rangert etter andel vaskede uker (fra «Skinnende ren» til «Skitten og sur»).
Første gang man logger inn, får man en knapp for å laste ned **ntfy**, som gir et automatisk varsel søndag kl. 18 hvis man ikke har vasket.

**Fravær:** under «Min uke» legger man inn fra- og til-dato (f.eks. juleferie). Er man borte minst 4 av ukas 7 dager, slipper man den uka.
De som er hjemme vasker da bare de viktigste sonene (standard: Bad oppe → Bad nede → Kjøkken → Fellesareal). Den som har en sone som fortsatt skal vaskes, beholder den. De andre flyttes til den viktigste ledige sonen. Ingen får mer enn én sone.
Uker man er borte teller ikke mot en på scoreboardet. Prioriteringen kan endres under Admin.

Står `config.js` tom, kjører siden i **demomodus** med eksempeldata i nettleseren (admin-PIN `1234`).

## Filer

| Fil | Innhold |
|---|---|
| `index.html`, `style.css`, `app.js` | Selve siden |
| `config.js` | Supabase-adresse og -nøkkel |
| `supabase/schema.sql` | Tabeller, tilgangsregler, admin-funksjoner og automatiske ntfy-varsler |
| `print/` | QR-plakaten |

## 1. Sett opp Supabase (ca. 10 min)

1. Gå til [supabase.com](https://supabase.com), logg inn med GitHub og opprett et nytt prosjekt (gratisplanen holder). Velg region **Europe (Frankfurt/Stockholm)**.
2. I Supabase: **SQL Editor → New query**, lim inn hele `supabase/schema.sql` som den er, og trykk **Run**.
3. Sett admin-PIN: **Table Editor → admin_secret** → endre `pin` fra `BYTT-MEG` til din egen kode.
   Ikke skriv PIN-en i `schema.sql`, for repoet er offentlig.
4. Gå til **Project Settings → API** (eller **API Keys**) og kopier:
   - **Project URL**
   - **anon public**-nøkkelen (eller **publishable**-nøkkelen). Bruk *aldri* `service_role`/`secret`.
5. Lim dem inn i `config.js`. Anon-nøkkelen er laget for å ligge åpent i nettsider, så den kan committes.

> Supabase setter gratisprosjekter på pause etter en uke uten trafikk. Siden brukes hver uke, så det bør ikke skje, men skulle det skje, trykker du «Restore» i Supabase.

## 2. Publiser på GitHub Pages

Repoet ligger på skolekontoen `aanund11` og pushes via SSH-aliaset `github-skole`:

```bash
git remote add origin git@github-skole:aanund11/Vaskeliste.git
git push -u origin main
```

Gå så til **Settings → Pages → Source: Deploy from a branch → main / (root)**.
Etter et minutt ligger siden på **https://aanund11.github.io/Vaskeliste/**, og det er den adressen QR-plakaten i `print/` peker til.

## 3. Første gangs oppsett på siden

1. Åpne siden, trykk **Admin** nederst og skriv inn PIN-en.
2. **Rullering:** velg første mandag og hvem som starter på hvilken sone. Tabellen viser de neste åtte ukene. Trykk **Lagre rullering** (dette lagrer også sidens adresse, som brukes i påminnelsen).
3. **Oppgaver per sone:** én oppgave per linje, og trykk **Lagre sone N**.
4. **Tidligere uker:** glemte noen å trykke «Ferdig», velg uka og trykk **Registrer** ved navnet.
5. **QR-kode:** skriv ut `print/vaskelista-plakat.pdf` og heng den opp.

Alle får også en personlig lenke (`…/Vaskeliste/?m=olav`) når de trykker på navnet sitt øverst. Den logger dem rett inn, også på en ny telefon.

## 4. Varsler søndag kl. 18 (ntfy)

Supabase sender varslene selv via [ntfy.sh](https://ntfy.sh). Ingen telefon trenger å stå på.

- Hver person har sitt eget emne, `<ntfy_prefix>-<id>` (f.eks. `vaskelista-3f9a1c2b7d-olav`). Prefikset lages tilfeldig når `schema.sql` kjøres, så emnene er vanskelige å gjette.
- Første gang man velger navnet sitt, vises en knapp til ntfy i App Store, emnet med kopiknapp og en knapp for testvarsel. Siden finnes senere ved å trykke på navnet øverst.
- `pg_cron` kjører `send_reminders()` søndager kl. 16 og 17 UTC, og funksjonen sender bare når klokka er 18 i Norge (dekker sommer- og vintertid). De som er borte eller har trykket «Ferdig», får ingen melding.
- Meldingen har tittelen **«🤖 Automatisk melding fra Vaskelista»**, en overdreven tekst som varierer fra uke til uke, og en linje om at den er generert av en robot og ikke skrevet av noen i kollektivet. Trykker man på varselet, åpnes siden.

**Test utsendelsen** i Supabase → SQL Editor (sender til alle som ikke er ferdige denne uka, uansett klokkeslett):

```sql
select send_reminders(true);
```

Se hvem som ville fått varsel, uten å sende noe:

```sql
select missing_this_week();
```

## Om sikkerhet

Dette er en kollektivside, ikke en bank. Alle med lenken kan se navn, ntfy-emner og scoreboard, og kan krysse av for hvem som helst (bare for inneværende uke).
Rullering, soner, oppgaver og tidligere uker kan bare endres med admin-PIN-en, som sjekkes i databasen og aldri sendes til nettleseren.
