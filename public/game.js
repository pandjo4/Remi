(function(root){
const SUITS=['♥','♦','♣','♠'], RANKS=['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const val=r=>r==='A'?11:['J','Q','K'].includes(r)?10:Number(r);
function deck(){const d=[];for(let pack=0;pack<2;pack++){for(const s of SUITS)for(const r of RANKS)d.push({id:`${pack}-${s}-${r}`,suit:s,rank:r,joker:false});}for(let i=0;i<4;i++)d.push({id:`joker-${i}`,joker:true,rank:'JK'});return d;}
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function createGame(names){const d=shuffle(deck()), hands=names.map((_,i)=>d.splice(0,i===0?15:14));return {names, hands, stock:d, discard:[d.pop()], melds:[], opened:names.map(()=>false), turn:0, phase:'draw', drawnFrom:null, scores:names.map(()=>0), round:1, finished:false, winner:null, log:[`${names[0]} počinje partiju.`]};}
function rankN(r){return r==='A'?1:r==='J'?11:r==='Q'?12:r==='K'?13:Number(r);}
function validMeld(cards){if(cards.length<3)return false;const real=cards.filter(c=>!c.joker);if(!real.length)return false;
 const group=real.every(c=>c.rank===real[0].rank)&&new Set(real.map(c=>c.suit)).size===real.length&&cards.length<=4;
 if(group)return true;
 const suit=real[0].suit;if(!real.every(c=>c.suit===suit))return false;
 const ns=real.map(c=>rankN(c.rank)).sort((a,b)=>a-b);if(new Set(ns).size!==ns.length)return false;
 // Jokers fill gaps; allow A-2-3 or Q-K-A, but never wrap K-A-2.
 const candidates=[];for(let start=1;start<=14;start++){const seq=Array.from({length:cards.length},(_,i)=>start+i);if(seq[seq.length-1]>14)continue;const mapped=seq.map(n=>n===14?1:n);if(mapped.includes(1)&&mapped.includes(2)&&mapped.includes(13))continue;if(ns.every(n=>mapped.includes(n)))candidates.push(seq);}
 return candidates.length>0;
}
function meldValue(cards){return cards.reduce((sum,c)=>sum+(c.joker?0:val(c.rank)),0);}
function applyAction(state, player, action){const s=structuredClone(state);if(s.finished)return {ok:false,error:'Partija je završena.'};if(s.turn!==player)return {ok:false,error:'Nije tvoj potez.'};const hand=s.hands[player];
 if(action.type==='draw'){if(s.phase!=='draw')return {ok:false,error:'Već si izvukao kartu.'};if(action.source==='discard'){if(!s.discard.length)return {ok:false,error:'Nema odbačenih karata.'};hand.push(s.discard.pop());}else{if(!s.stock.length){if(s.discard.length<=1)return {ok:false,error:'Nema više karata za izvlačenje.'};const top=s.discard.pop();s.stock=shuffle(s.discard);s.discard=[top];}hand.push(s.stock.pop());}s.phase='play';s.drawnFrom=action.source;s.log.push(`${s.names[player]} je izvukao kartu.`);return {ok:true,state:s};}
 if(s.phase!=='play')return {ok:false,error:'Prvo izvuci kartu.'};
 if(action.type==='meld'){const indexes=[...new Set(action.indices||[])].sort((a,b)=>b-a);if(indexes.length<3||indexes.some(i=>i<0||i>=hand.length))return {ok:false,error:'Odaberi najmanje 3 karte.'};const cards=indexes.map(i=>hand[i]);if(!validMeld(cards))return {ok:false,error:'Ove karte ne čine validnu grupu ili niz.'};if(!s.opened[player]&&meldValue(cards)<51)return {ok:false,error:'Za prvo otvaranje potrebno je najmanje 51 bod iz iznesenih kombinacija.'};indexes.forEach(i=>hand.splice(i,1));s.melds.push({id:`m${Date.now()}${Math.random()}`,owner:player,cards});s.opened[player]=true;s.log.push(`${s.names[player]} je iznio kombinaciju.`);return {ok:true,state:s};}
 if(action.type==='layoff'){if(!s.opened[player])return {ok:false,error:'Moraš se prvo otvoriti.'};const i=action.index,m=s.melds.find(x=>x.id===action.meldId);if(!m||i<0||i>=hand.length)return {ok:false,error:'Neispravan odabir.'};const card=hand[i];let ok=false;for(let pos=0;pos<=m.cards.length;pos++){const test=m.cards.slice();test.splice(pos,0,card);if(validMeld(test)){m.cards=test;ok=true;break;}}if(!ok)return {ok:false,error:'Karta se ne može dodati na ovu kombinaciju.'};hand.splice(i,1);s.log.push(`${s.names[player]} je dodao kartu na sto.`);return {ok:true,state:s};}
 if(action.type==='discard'){const i=action.index;if(i<0||i>=hand.length)return {ok:false,error:'Odaberi kartu za odbacivanje.'};s.discard.push(hand.splice(i,1)[0]);s.log.push(`${s.names[player]} je odbacio kartu.`);if(hand.length===0){s.finished=true;s.winner=player;s.names.forEach((_,p)=>{if(p!==player)s.scores[p]+=s.hands[p].reduce((a,c)=>a+(c.joker?25:val(c.rank)),0);});s.log.push(`${s.names[player]} je zatvorio!`);}else{s.turn=(s.turn+1)%s.names.length;s.phase='draw';s.drawnFrom=null;}return {ok:true,state:s};}
 return {ok:false,error:'Nepoznata akcija.'};}
const api={SUITS,RANKS,val,deck,shuffle,createGame,validMeld,applyAction};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.RemiGame=api;
})(typeof window!=='undefined'?window:globalThis);
