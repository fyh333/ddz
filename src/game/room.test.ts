import {describe,expect,test} from 'vitest';
import {Room} from './room.js';
import {createBidState} from './landlord.js';
import {makeCards} from './deck.js';
import {RANK_VALUE,sortCards} from './deck.js';

function lobby(){const r=new Room('A',3,99,'room','123456');const a=r.addPlayer('A',true,'a');const b=r.addPlayer('B',false,'b');const c=r.addPlayer('C',false,'c');return {r,a,b,c};}
describe('authoritative room',()=>{
  test('starts only when all three are ready and hides other hands',()=>{const {r,a,b,c}=lobby();r.setReady(a);r.setReady(b);expect(r.state.phase).toBe('lobby');r.setReady(c);expect(r.state.phase).toBe('landlord_bidding');expect(r.publicState(a).hand).toHaveLength(17);expect('hands' in r.publicState(a)).toBe(false);});
  test('validates turn, removes cards, and clears after two passes',()=>{const {r,a,b,c}=lobby();r.state.phase='playing';r.state.landlordPlayerId=a;r.state.currentTurnPlayerId=a;r.state.hands={a:makeCards(['3','4']),b:makeCards(['5']),c:makeCards(['6'])};r.state.successfulPlayCount={a:0,b:0,c:0};r.state.cardsPlayedCount={a:0,b:0,c:0};r.play(a,[r.state.hands[a]![0]!.id]);expect(()=>r.play(c,[r.state.hands[c]![0]!.id])).toThrow();r.pass(b);r.pass(c);expect(r.state.lastPlay).toBeUndefined();expect(r.state.currentTurnPlayerId).toBe(a);});
  test('rejects unknown and duplicated card ids from clients',()=>{const {r,a,b,c}=lobby();r.state.phase='playing';r.state.currentTurnPlayerId=a;r.state.hands={a:makeCards(['3']),b:makeCards(['4']),c:makeCards(['5'])};r.state.successfulPlayCount={a:0,b:0,c:0};r.state.cardsPlayedCount={a:0,b:0,c:0};expect(()=>r.play(a,['unknown'])).toThrow('手牌中不存在');expect(()=>r.play(a,[r.state.hands[a]![0]!.id,r.state.hands[a]![0]!.id])).toThrow('重复');});
  test('pauses active game on disconnect',()=>{const {r,a,b}=lobby();r.state.phase='playing';r.state.deadlineAt=Date.now()+1000;r.disconnect(b);expect(r.state.phase).toBe('paused');expect(r.state.deadlineAt).toBeUndefined();expect(r.state.players.find(p=>p.id===b)?.isConnected).toBe(false);r.disconnect(a);});
  test('adds landlord cards and doubles only once when bottom contains both jokers',()=>{
    const {r,a,b,c}=lobby();r.state.phase='landlord_bidding';r.state.hands={a:makeCards(['3']),b:makeCards(['4']),c:makeCards(['5'])};r.state.landlordCards=makeCards(['SJ','BJ','A']);r.state.bidState=createBidState([a,b,c],a);r.state.currentTurnPlayerId=a;
    r.chooseLandlord(a,'call');r.chooseLandlord(b,'no_rob');r.chooseLandlord(c,'no_rob');
    expect(r.state.landlordPlayerId).toBe(a);expect(r.state.hands[a]).toHaveLength(4);expect(r.state.roundMultiplier).toBe(2);expect(r.state.multiplierEvents.map(x=>x.type)).toEqual(['joker_in_landlord_cards']);
  });
  test('records bomb plus spring and settles a landlord win',()=>{
    const {r,a,b,c}=lobby();r.state.totalRounds=3;r.state.currentRound=1;r.state.phase='playing';r.state.landlordPlayerId=a;r.state.currentTurnPlayerId=a;
    r.state.hands={a:makeCards(['3','3','3','3']),b:makeCards(['4']),c:makeCards(['5'])};r.state.successfulPlayCount={a:0,b:0,c:0};r.state.cardsPlayedCount={a:0,b:0,c:0};
    r.play(a,r.state.hands[a]!.map(x=>x.id));expect(r.state.multiplierEvents.map(x=>x.type)).toEqual(['bomb','spring']);expect(r.state.players.find(p=>p.id===a)?.score).toBe(180);expect(r.state.roundResult?.landlordWins).toBe(true);
  });
  test('records anti spring when farmers win after landlords only play',()=>{
    const {r,a,b,c}=lobby();r.state.totalRounds=3;r.state.currentRound=1;r.state.phase='playing';r.state.landlordPlayerId=a;r.state.currentTurnPlayerId=b;
    r.state.hands={a:makeCards(['9']),b:makeCards(['3']),c:makeCards(['5'])};r.state.successfulPlayCount={a:1,b:0,c:0};r.state.cardsPlayedCount={a:1,b:0,c:0};
    r.play(b,[r.state.hands[b]![0]!.id]);expect(r.state.multiplierEvents.map(x=>x.type)).toEqual(['anti_spring']);expect(r.state.players.find(p=>p.id===a)?.score).toBe(60);expect(r.state.roundResult?.landlordWins).toBe(false);
  });
  test('can complete an entire authoritative round and produce final ranking',()=>{
    const {r,a,b,c}=lobby();r.state.currentRound=2;r.setReady(a);r.setReady(b);r.setReady(c);
    const first=r.state.currentTurnPlayerId!;r.chooseLandlord(first,'call');
    while(r.state.phase==='landlord_bidding')r.chooseLandlord(r.state.currentTurnPlayerId!,'no_rob');
    for(let moves=0;r.state.phase==='playing'&&moves<500;moves++){
      const id=r.state.currentTurnPlayerId!;const ascending=sortCards(r.state.hands[id]!,false);const last=r.state.lastPlay;
      if(!last){r.play(id,[ascending[0]!.id]);continue}
      const higher=ascending.find(card=>RANK_VALUE[card.rank]>RANK_VALUE[last.cards[0]!.rank]);
      if(higher)r.play(id,[higher.id]);else r.pass(id);
    }
    expect(r.state.phase).toBe('game_finished');expect(r.state.ranking).toHaveLength(3);expect(r.state.ranking?.map(x=>x.score).reduce((a,b)=>a+b,0)).toBe(300);
  });
});
