import {describe,expect,test} from 'vitest';
import {cardLabel} from './components.js';
import {tableSeats} from './layout.js';
import {TURN_SECONDS} from '../game/types.js';
import type {Player} from '../game/types.js';

const players:Player[]=[
  {id:'fyh',name:'fyh',seatIndex:0,score:100,isHost:true,isReady:true,isConnected:true},
  {id:'p2',name:'p2',seatIndex:1,score:100,isHost:false,isReady:true,isConnected:true},
  {id:'p3',name:'p3',seatIndex:2,score:100,isHost:false,isReady:true,isConnected:true}
];

describe('table layout',()=>{
  test('keeps the next counter-clockwise player on the right for every viewer',()=>{
    expect(tableSeats(players,'fyh')).toMatchObject({self:{id:'fyh'},right:{id:'p2'},left:{id:'p3'}});
    expect(tableSeats(players,'p2')).toMatchObject({self:{id:'p2'},right:{id:'p3'},left:{id:'fyh'}});
    expect(tableSeats(players,'p3')).toMatchObject({self:{id:'p3'},right:{id:'fyh'},left:{id:'p2'}});
  });

  test('uses D and X for jokers',()=>{
    expect(cardLabel({id:'bj',rank:'BJ',suit:'joker'})).toBe('D');
    expect(cardLabel({id:'sj',rank:'SJ',suit:'joker'})).toBe('X');
  });

  test('uses a 40 second turn deadline',()=>expect(TURN_SECONDS).toBe(40));
});
