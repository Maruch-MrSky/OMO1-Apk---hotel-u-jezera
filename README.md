# Malý hotel u jezera

Prototyp hotelového informačního systému s rolemi Host, Recepční a Uklízečka. Aplikace běží jako statická webová stránka, bez backendu a bez kroku sestavení.

**Autoři:** Jan Branda, Marek Mrskoč

## Spuštění

### Lokálně ve VS Code

1. Otevřete složku projektu ve Visual Studio Code.
2. Nainstalujte rozšíření **Live Server**, pokud ho ještě nemáte.
3. V průzkumníku klikněte pravým tlačítkem na `index.html` a zvolte **Open with Live Server**.

Otevření přes HTTP je potřeba pro správné fungování JavaScript ES modulů. Data se ukládají do `localStorage` aktuálního prohlížeče pod klíčem `maly_hotel_jezera_db_v1`. Tlačítko **Resetovat demo data** obnoví předvyplněné scénáře.

### GitHub Pages

1. Nahrajte projekt do kořenové složky větve `main`.
2. V repozitáři otevřete **Settings → Pages**.
3. V části **Build and deployment** nastavte **Deploy from a branch**.
4. Vyberte větev `main` a složku `/(root)`, poté změnu uložte.
5. Po dokončení nasazení otevřete URL zobrazenou v nastavení Pages.

Projekt nepoužívá build nástroj a HTML, CSS i JavaScript moduly používají relativní cesty, takže fungují i pod cestou GitHub Pages.

## Role a demo scénáře

Aktivní roli a uživatele lze přepnout v horní navigaci.

| Role | Možnosti |
| --- | --- |
| **Host** | Vytvoří rezervaci, simuluje úspěšnou i zamítnutou platbu, dokončí online check-in, vyzkouší PIN zámku, provede check-out a zobrazí své e-maily a faktury. Rezervace jsou filtrovány podle přihlášeného hosta. |
| **Recepční** | Vyhledává a filtruje rezervace, odbavuje hosta a vydává PIN nebo záložní kartu při výpadku, sleduje pokoje a závady a prohlíží faktury. |
| **Uklízečka** | Vidí úkoly úklidu bez údajů hostů a PINů. Může potvrdit úklid bez závad, nahlásit závadu nebo upozornit recepci, že host zůstal na pokoji. |

Výchozí data obsahují pokoje 101–106, tři hosty, recepční Kláru Veselou a uklízečku Marii Horákovou. Připravené rezervace zahrnují čekající platbu (`reservation-pending`), potvrzenou rezervaci pro recepční odbavení (`reservation-reception`), potvrzenou rezervaci s online check-inem a PINem (`reservation-online`) a probíhající pobyt pro check-out (`reservation-occupied`). Pokoj 104 čeká na úklid, pokoj 105 je v údržbě po zaznamenané závadě a je připravena ukázková faktura.

## TO-BE proces a akceptační kritéria

| Kritérium | Pokrytí v prototypu |
| --- | --- |
| **AC-01** | Dostupnost kontroluje platný rozsah pobytu, překryvy aktivních rezervací i pokoje v údržbě. |
| **AC-02** | Host může simulovat přijetí i zamítnutí platby a opakovat zamítnutý pokus. Platební brána je simulovaná; údaje platební karty se nezadávají ani neukládají. |
| **AC-03** | Simulátor IS umožňuje vyvolat zrušení rezervace čekající na platbu po uplynutí časového limitu (`Task_IS_Zrusit`). |
| **AC-04** | Online check-in i recepční odbavení vydají PIN; při výpadku zámku nebo sítě může recepční vydat záložní fyzickou kartu. |
| **AC-05** | Simulátor chytrého zámku ověřuje PIN, jeho stav a dobu platnosti; deaktivovaný PIN odmítne. Chytrý zámek je pouze lokální simulace. |
| **AC-06** | Simulátor IS spustí No-show u potvrzené rezervace po datu příjezdu a deaktivuje aktivní PIN. |
| **AC-07** | Host může provést check-out a simulátor může spustit časovaný check-out. Vznikne faktura, deaktivují se PINy a pokoj se předá do úklidu. |
| **AC-08** | Uklízečka dokončí úklid bez závad jediným stiskem; závada vyžaduje rozbalení formuláře a odeslání, tedy nejvýše dva kroky. |
| **AC-09** | Dokončení úklidu bez závad uvolní pokoj. Změny storu okamžitě překreslí aktivní pohledy. |
| **AC-10** | Nahlášená závada předá pokoj do údržby a pokoj se nenabízí k rezervaci. Recepční může použít označenou doplňkovou akci pro předání pokoje zpět k úklidu; tato akce je **mimo základní TO-BE**. |
| **AC-11** | Check-out vystaví fakturu a vytvoří záznam simulovaného e-mailu, který je dostupný hostovi a recepci. E-mail se do skutečné schránky neposílá. |
| **AC-12** | Host vidí pouze své rezervace a nevidí interní stav pokoje. Pohled uklízečky nečte ani nevykresluje hosty, rezervace, ceny, kontaktní údaje ani PINy. Jde o omezení UI, nikoli bezpečnostní hranici serveru. |
| **AC-13** | Recepční může fulltextově hledat podle hosta, ID rezervace a pokoje a filtrovat podle stavu rezervace i online check-inu. |

Recepce může zrušit rezervaci čekající na platbu nebo potvrzenou rezervaci před datem příjezdu. U potvrzené rezervace se deaktivuje PIN, do platební historie se přidá simulovaná plná refundace a host obdrží potvrzovací e-mail. Stav zaplacené transakce zůstává zachován jako historie původní platby; refundace je samostatný záznam.

**NFR-01, NFR-03 a NFR-04:** přihlášení je simulováno výběrem role a uživatele; změny storu okamžitě aktualizují pohledy. Všechna zobrazená data a časy používají formát `dd.mm.rrrr HH:mm` (u samotného data `dd.mm.rrrr`); hostovský výběr termínu zachovává nativní kalendář a zobrazuje formátované datum. Rozhraní uklízečky používá dotyková tlačítka alespoň 48 px, při 360px viewportu se horizontálně neposouvá a úklid bez závad dokončí jedním krokem (závada nejvýše dvěma). Plovoucí simulátor se skryje, pokud by překryl ovládací prvky uklízečky.

### Simulované části a omezení

- Platební brána, chytrý zámek, e-mail a časovače jsou simulované v prohlížeči; aplikace nevolá externí služby.
- Refundace je simulovaný záznam platební historie a e-mail se ukládá jen do místní schránky aplikace. SMS brána není implementována.
- Stav aplikace se ukládá do `localStorage` **bez šifrování**. Používejte pouze demo data, nikoli skutečné osobní nebo platební údaje.
- Neodesílají se SMS ani se neprovádí export do účetního systému.
- Dokončení údržby a předání pokoje zpět do úklidu je doplňková funkce mimo základní TO-BE proces.
- Panel **Simulátor IS & BPMN Log** umožňuje testovat časové události a výpadky; auditní log zobrazuje zaznamenané události včetně BPMN ID.
