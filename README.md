# Vaskelista

Ukentlig vaskeliste for kollektivet (Alexander, Olav, Ånund og Simon).
Man skanner en QR-kode, velger navnet sitt første gang og ser hvilken sone man har, hva som må gjøres og hvor lenge det er igjen.
Sonene byttes hver 2. uke. Når man trykker «Ferdig», vises scoreboardet: den med høyest andel vaskede uker får en blank figur, den med lavest får en skitten figur med fluer.

**Fravær:** under «Min uke» legger man inn fra- og til-dato (f.eks. juleferie). Er man borte minst 4 av ukas 7 dager, slipper man den uka.
De som er hjemme vasker da bare de viktigste sonene (standard: Bad oppe → Bad nede → Kjøkken → Fellesareal). Den som har en sone som fortsatt skal vaskes, beholder den. De andre flyttes til den viktigste ledige sonen. Ingen får mer enn én sone.
Uker man er borte teller ikke mot en på scoreboardet. Prioriteringen kan endres under Admin.

Står `config.js` tom, kjører siden i **demomodus** med eksempeldata i nettleseren (admin-PIN `1234`).

## Filer

| Fil | Innhold |
|---|---|
| `index.html`, `style.css`, `app.js` | Selve siden |
| `characters.js` | De seks karakterene i fire tilstander |
| `config.js` | Supabase-adresse og -nøkkel |
| `supabase/schema.sql` | Tabeller, tilgangsregler, admin-funksjoner og påminnelsesfunksjonen |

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
git remote add origin git@github-skole:aanund11/vaskeliste.git
git push -u origin main
```

Gå så til **Settings → Pages → Source: Deploy from a branch → main / (root)**.
Etter et minutt ligger siden på **https://aanund11.github.io/vaskeliste/**, og det er den adressen QR-plakaten i `print/` peker til.

## 3. Første gangs oppsett på siden

1. Åpne siden, trykk **Admin** nederst og skriv inn PIN-en.
2. **Rullering:** velg første mandag og hvem som starter på hvilken sone. Tabellen viser de neste åtte ukene. Trykk **Lagre rullering** (dette lagrer også sidens adresse, som brukes i påminnelsen).
3. **Oppgaver per sone:** én oppgave per linje, og trykk **Lagre sone N**.
4. **QR-kode:** trykk **Skriv ut plakat** og heng den opp.

Alle får også en personlig lenke (`…/vaskeliste/?m=olav`) under profilen sin. Den logger dem rett inn, også på en ny telefon.

## 4. Påminnelse søndag kl. 14 (Snarveier på din iPhone)

Supabase-funksjonen `missing_this_week` returnerer alle som ikke har trykket «Ferdig» denne uka, med telefonnummer og en ferdig skrevet melding.
Meldingen starter med **«🤖 AUTOMATISK MELDING FRA VASKELISTA»**, er en overdreven standardtekst som varierer fra uke til uke, og slutter med at den er generert av en robot og at ingen i kollektivet har skrevet den.
Det er din iPhone som sender den, gratis som iMessage eller SMS.

**Opprett automasjonen:**

1. Åpne **Snarveier → Automatisering → +** (Ny automatisering) → **Tidspunkt**.
2. Velg **14:00**, **Ukentlig**, bare **søndag**. Velg **Kjør umiddelbart** og slå av **Varsle når den kjøres**. Trykk **Neste → Ny tom snarvei**.
3. Legg til handlingene:
   1. **Hent innhold i URL**
      - URL: `https://<prosjekt>.supabase.co/rest/v1/rpc/missing_this_week`
      - Vis mer → Metode: **POST**
      - Overskrifter: `apikey` = *anon-nøkkelen*, `Content-Type` = `application/json`
      - Forespørselsinnhold: **JSON** (tomt)
   2. **Gjenta med hvert objekt** i *Innhold i URL*
   3. Inni løkken: **Hent ordbokverdi** → *Verdi* for nøkkel `phone` i *Gjentaobjekt*
   4. **Hent ordbokverdi** → *Verdi* for nøkkel `message` i *Gjentaobjekt*
   5. **Send melding**: melding = *Ordbokverdi* (message), mottakere = *Ordbokverdi* (phone). Slå av **Vis når kjøres**.
4. Test den ved å trykke ▶︎ på snarveien en dag noen ikke har trykket «Ferdig». (Uten mottakere sender den ingenting.)

Du kan også teste funksjonen fra Mac:

```bash
curl -s -X POST "https://<prosjekt>.supabase.co/rest/v1/rpc/missing_this_week" -H "apikey: <anon-nøkkel>" -H "Content-Type: application/json" -d '{}'
```

**Begrensninger:** telefonen må være på og ha nett søndag kl. 14. Meldingen sendes fra ditt nummer, derfor står det tydelig at det er en automatisk robotmelding. Står du selv på lista, sender den til ditt eget nummer.

## Om sikkerhet

Dette er en kollektivside, ikke en bank. Alle med lenken kan se navn, telefonnummer og scoreboard, og kan krysse av for hvem som helst (bare for inneværende uke).
Rullering, soner og oppgaver kan bare endres med admin-PIN-en, som sjekkes i databasen og aldri sendes til nettleseren.
