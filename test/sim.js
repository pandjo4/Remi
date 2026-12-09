const G=require(require("path").join(__dirname,"../public/game.js"));
global.RemiGame=G;
const B=require('../public/bot.js');
let games=+process.argv[2]||60, errs=0, stuck=0, rounds=0, draws=0, closes=0, fromHand=0, maxT=0, tm=0;
const levels=['easy','medium','hard'];
for(let g=0;g<games;g++){
  const n=2+g%3; let s=G.createGame(Array.from({length:n},(_,i)=>'P'+i),{limit:101});
  const lv=Array.from({length:n},(_,i)=>levels[(g+i)%3]);
  let steps=0, undoRun=0;
  const t0=Date.now();
  while(!(s.gameOver&&s.phase==='roundOver')){
    if(++steps>20000){stuck++;console.log('STUCK game',g,'round',s.round,s.phase,s.turn);break;}
    let p=s.phase==='roundOver'?s.ready.findIndex(r=>!r):s.turn;
    const a=B.nextAction(s,p,lv[p]);
    if(a.type==='undo'){ if(++undoRun>3){stuck++;console.log('UNDO LOOP',g);break;} } else undoRun=0;
    const t1=Date.now();
    const r=G.applyAction(s,p,a);
    if(!r.ok){errs++;console.log('ERR',a.type,r.error,JSON.stringify(a).slice(0,150));break;}
    s=r.state;
    // invariant: 108 cards
    const tot=s.stock.length+s.discard.length+s.hands.reduce((x,h)=>x+h.length,0)+s.melds.reduce((x,m)=>x+m.cards.length,0);
    if(tot!==108){console.log('CARD COUNT',tot,a.type);errs++;break;}
    if(s.phase==='roundOver'&&!s.ready.some(Boolean)&&s.result){rounds++; if(s.result.winner===null)draws++;else{closes++; if(s.result.fromHand)fromHand++;}}
  }
  tm=Math.max(tm,Date.now()-t0);
}
console.log({games,rounds,closes,draws,fromHand,errs,stuck,slowestGameMs:tm});
if(errs||stuck) process.exit(1);
