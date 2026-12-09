# REMI: Solo + Online Multiplayer

Remi (rummy 51) u browseru: Node.js + Express + Socket.IO. Spremno za GitHub + Render.

## Pokretanje lokalno
```bash
npm install
npm start      # http://localhost:3000
npm test       # unit testovi pravila + simulacija stotina bot partija
```

## Render
1. Cijeli projekat (ne samo `public`) u GitHub repozitorij.
2. Render → New → Web Service → poveži repo. Build: `npm install`, Start: `npm start`.
3. Ne upisuj port (Render dodjeljuje `PORT`). Health check: `/health`.
4. Besplatni plan "uspava" servis; za bržu prvu konekciju stavi ping na `/health` (npr. UptimeRobot).

## Pravila
- 108 karata (2 špila + 4 džokera). 14 karata po igraču, prvi igrač 15 (ne izvlači, samo odbacuje); prvi igrač se mijenja svaku rundu.
- Potez: izvuci (špil ili odbačena) → iznesi/dodaj → odbaci kartu.
- Grupa: 3-4 karte istog ranga, različite boje. Niz: 3+ uzastopnih iste boje; As nizak ili visok, nema K-A-2.
- Džoker: najviše 1 po kombinaciji, vrijedi koliko karta koju zamjenjuje; može se zamijeniti pravom kartom sa stola (mora se odmah iskoristiti); ne uzima se iz odbačenih; ne možeš zatvoriti džokerom.
- Otvaranje: **51+ boda zbirom svih kombinacija iznesenih u istom potezu**. Prije otvaranja nema dodavanja na sto.
- Odbačenu kartu smiješ uzeti samo ako je odmah iskoristiš (server to provjerava).
- Zatvaranje: odbacivanjem zadnje karte. Kazna ostalima = zbir karata (A=11, J/Q/K=10, džoker=25); ko se nije otvorio = 100. **Zatvaranje iz ruke** (otvaranje + zatvaranje u istom potezu) duplira kazne.
- Partija: do 101 / 201 / 301 bodova ili jedna runda; pobjeđuje najmanji zbir.
- ↶ Poništi vraća potez na početak (poslije izvlačenja).

Konstante za prilagođavanje pravila su na vrhu `public/game.js` (`OPEN_MIN`, `OPEN_PENALTY`, `JOKER_PTS`).

## Šta je novo u v2 (ispravke i dorade)
- **Ispravljeni bugovi:** 51 za otvaranje se sada računa zbirom svih kombinacija (prije je svaka morala imati 51); džoker vrijedi koliko karta koju mijenja (prije 0); prvi igrač više ne izvlači 16. kartu; redoslijed džokera u nizu je ispravan; runde i bodovi stvarno rade (prije je partija završavala poslije jedne runde); dvostruko definisan handler za izlaz; nema više `prompt()` za dodavanje na sto.
- **Sigurnost:** server više ne šalje špil klijentima (mogli su vidjeti sve karte); XSS preko imena igrača popravljen; validacija svih akcija; ograničenje brzine poruka.
- **Online:** ponovno spajanje (osvježavanje stranice / pad veze vraća te u partiju), botovi u sobi, ručno uklanjanje igrača, tajmer poteza, automatska igra za odsutne, sjedište u lobiju se čuva dok šalješ kod, čišćenje starih soba.
- **Nova pravila:** džoker zamjena, odbačena karta samo uz iskorištenje, zatvaranje iz ruke ×2, kazna 100 za neotvorene, zabrana zatvaranja džokerom, poništavanje poteza, ponovno miješanje špila.
- **Botovi:** pravi planer kombinacija (grupe, nizovi, džokeri, više kombinacija za otvaranje), dodavanje na sto, tri nivoa težine.
- **Interfejs:** prave karte, sortiranje (boja / rang / pametno grupisanje), prevlačenje karata, staging otvaranja sa brojačem bodova, klik na sto za dodavanje, pregled bodova po rundama, zvuk, pravila u igri, nastavak solo partije poslije osvježavanja, mobilni prikaz.

## Struktura
- `server.js`: sobe, Socket.IO, botovi i tajmeri na serveru.
- `public/game.js`: engine pravila (dijele ga server i klijent).
- `public/bot.js`: botovi.
- `public/app.js`, `index.html`, `style.css`: interfejs.
- `test/`: testovi pravila i simulacija.

Sobe su u memoriji: restart servera briše aktivne partije.

## v2.1
- Uklonjene sve duge crte iz imena igre i tekstova, ispravljen tekst pravila o kraju partije.
- Ispravljen bug: stranica se na svaki potez botova vraćala na vrh i ponovo pokretala animaciju.
- Status servera na početnoj (Render free plan se "budi"), dugmad ◀ ▶ za premještanje karata (radi i na mobitelu), Esc zatvara prozore, ikona stranice, poboljšan izgled karata i mobilnih dugmadi.
- Server više ne kešira fajlove 5 minuta, pa prijatelji odmah dobijaju novu verziju poslije deploya.
