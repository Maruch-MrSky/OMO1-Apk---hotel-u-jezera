# Instrukce projektu: Malý hotel u jezera (Prototyp IS)

Tento projekt je prototypová webová aplikace pro předmět Objektové modelování vycházející z TO-BE BPMN modelu a analytického zadání Ú5.

## Technologická pravidla
- **Stack:** Čisté HTML5, CSS3 (bez externích frameworků) a Vanilla JavaScript (ES Modules, `type="module"`).
- **Spustitelnost:** Bez build kroku a bez backendu – musí fungovat přes VS Code Live Server i po nasazení na GitHub Pages (používej výhradně relativní cesty `./...`).
- **Perzistence:** `localStorage` pod klíčem `maly_hotel_jezera_db_v1`.
- **Jazyk UI:** Kompletně v češtině (kód, identifikátory a komentáře mohou být česky/anglicky, ale drž jednotnou konvenci napříč moduly).
- **Vymezení rozsahu (FR-18 – Won't):** NEIMPLEMENTUJ placenou SMS bránu pro odesílání PINů ani automatický export faktur do externího účetního systému.

## Struktura projektu
- `index.html`
- `css/styles.css`
- `js/core/constants.js` (výčty stavů, role, BPMN ID, české labely)
- `js/models/seedData.js` (výchozí demo data)
- `js/core/store.js` (práce s `localStorage`, CRUD, kontrola dostupnosti)
- `js/services/mockExternalServices.js` (simulace platební brány, chytrého zámku, e-mailů a fakturace)
- `js/core/processEngine.js` (stavový automat a kroky Hotelového IS)
- `js/views/guestView.js`
- `js/views/receptionView.js`
- `js/views/cleanerView.js`
- `js/views/simulatorPanel.js`
- `js/app.js`
- `README.md`

## Datové entity a povolené hodnoty stavů
Používej vždy konstanty z `js/core/constants.js`:
- **Pokoj (`stav`):** `VOLNY` ("volný"), `REZERVOVANY` ("rezervovaný"), `OBSAZENY` ("obsazený"), `UKLID` ("úklid"), `UDRZBA` ("údržba")
- **Rezervace (`stav`):** `CEKA_NA_PLATBU` ("čekající na platbu"), `POTVRZENA` ("potvrzená"), `PROBIHAJICI` ("probíhající"), `UKONCENA` ("ukončená"), `ZRUSENA` ("zrušená"), `PROPADLA` ("propadlá")
- **Platba (`stav`):** `CEKAJICI` ("čekající"), `ZAPLACENA` ("zaplacená"), `ZAMITNUTA` ("zamítnutá"), `VRACENA` ("vrácená", simulovaná refundace)
- **PIN (`stav`):** `AKTIVNI` ("aktivní"), `POUZITY` ("použitý"), `DEAKTIVOVANY` ("deaktivovaný")
- **Úklid (`vysledek`):** `CEKA` ("čeká na úklid"), `BEZ_ZAVAD` ("bez závad"), `ZAVADA` ("závada")
- **Role:** `HOST`, `RECEPCNI`, `UKLIZECKA`

## Neprolomitelné doménové invarianty
1. `datumOdjezdu` musí být striktně pozdější než `datumPrijezdu`.
2. Stejný pokoj nesmí mít dvě časově se překrývající aktivní rezervace (`CEKA_NA_PLATBU`, `POTVRZENA`, `PROBIHAJICI`). Pokoj ve stavu `UDRZBA` nelze nabízet k rezervaci (AC-01, AC-10).
3. Povolené přechody stavů rezervace:
   - `CEKA_NA_PLATBU` -> `POTVRZENA` | `ZRUSENA`
   - `POTVRZENA` -> `PROBIHAJICI` | `PROPADLA` | `ZRUSENA` (storno recepcí před datem příjezdu)
   - `PROBIHAJICI` -> `UKONCENA`
4. Pokoj po pobytu lze nastavit na `VOLNY` pouze po dokončení úklidu s výsledkem `BEZ_ZAVAD`; pokoj rezervovaný pro zrušenou rezervaci před příjezdem se uvolní bez úklidu. Při `ZAVADA` přejde pokoj do `UDRZBA`.
5. Po deaktivaci PINu jej chytrý zámek nesmí přijmout (AC-05).
6. Údaje o platební kartě se NIKDY neukládají.
7. Role `UKLIZECKA` nesmí mít v UI přístup k osobním údajům hostů (jméno, příjmení, e-mail, telefon) ani k PIN kódům (NFR-02).

## BPMN identifikátory pro AuditLog a JSDoc komentáře
- UC-01: `Task_Host_Rezervovat`, `Task_Host_Zaplatit`, `Task_IS_Potvrdit`, `Task_IS_Zrusit`
- UC-02: `GW_Triaz`, `Task_Rec_Odbavit`, `Task_IS_PIN`, `Catch_Vstup`, `Catch_Timer_Noshow`, `Task_IS_Noshow`
- UC-03: `Task_Host_Checkout`, `Catch_Checkout`, `Catch_Timer_Checkout`, `GW_AND_Split`, `Task_IS_Deaktivovat`, `Task_IS_Faktura`
- UC-04: `Task_Ukl_Uklidit`, `Task_Ukl_Potvrdit`, `GW_Zavada`, `Task_IS_Uvolnit`, `Task_IS_Zavada`

