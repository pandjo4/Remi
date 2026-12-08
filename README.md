# REMI — Solo + Online Multiplayer

Browser card game built with Node.js, Express and Socket.IO. Designed for GitHub + Render.

## Pokretanje lokalno

```bash
npm install
npm start
```

Otvori `http://localhost:3000`.

## Render deployment

1. Postavi cijeli sadržaj ovog projekta u GitHub repository (ne samo `public`).
2. Na Renderu izaberi **New → Web Service** i poveži repository.
3. Runtime: Node. Build command: `npm install`. Start command: `npm start`.
4. Ne upisuj fiksni port. Render automatski dodjeljuje `PORT`.

Health check: `/health`.

## Sadržaj

- `server.js` — Express + Socket.IO sobe i multiplayer događaji.
- `public/index.html` — interfejs.
- `public/style.css` — dizajn i responzivni prikaz.
- `public/app.js` — UI, solo botovi i multiplayer klijent.
- `public/game.js` — zajednički engine za špil, kombinacije i poteze.

## Pravila implementirana u ovoj početnoj verziji

- Dva špila + četiri džokera (108 karata).
- 14 karata po igraču, prvi igrač 15.
- Otvaranje sa 51 bodom iz vlastitih iznesenih kombinacija.
- Grupe i nizovi od najmanje tri karte.
- Dodavanje karata na otvorene kombinacije je podržano kroz engine.
- As u nizovima A-2-3 i Q-K-A; nema K-A-2.
- Džokeri su dozvoljeni u kombinacijama; 25 kaznenih bodova.
- Završetak odbacivanjem posljednje karte.

## Važna napomena

Ovo je funkcionalna početna verzija za testiranje i dalji razvoj, a ne certificirana implementacija svih kućnih varijanti Remija. Multiplayer sobe su memorijske: restart servera briše aktivne sobe. Za produkcijsku verziju treba dodati reconnect/rejoin, trajno čuvanje rezultata, detaljniju validaciju džokera i kompletan sistem zamjene džokera.
