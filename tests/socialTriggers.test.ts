import {describe,expect,it,vi} from 'vitest';
import type {ChatEvent} from '@myrqyry/chatbus';
import {DEFAULT_SETTINGS} from '../constants';
import {createSocialTriggerConsumer} from '../services/chat/socialTriggers';
import type {EventTrigger} from '../types';

const trigger=(id:string,type:EventTrigger['type'],minViewers?:number):EventTrigger=>({
  id,type,enabled:true,action:{type:'explosion'},...(minViewers===undefined?{}:{minViewers}),
});
const event=(type:ChatEvent['type'],id:string|undefined,platform:'twitch'|'kick'='twitch',count?:number):ChatEvent=>({
  type,platform,timestamp:1700,channelName:'garden',...(id?{id}:{}),
  ...(count===undefined?{}:{data:{count}}),
});

describe('normalized Chatbus social events to Noita physics triggers',()=>{
  it('fires genuine subscription, gifted subscription and follow actions without chat commands',()=>{
    const emits=vi.fn();
    const config={...DEFAULT_SETTINGS,eventTriggers:[
      trigger('sub','subscription'),trigger('gift','gift_sub'),trigger('follow','follow'),
    ]};
    const consumer=createSocialTriggerConsumer(()=>config,emits);
    consumer.receive(event('subscription','s1'));
    consumer.receive(event('gift-subscription','g1'));
    consumer.receive(event('follow','f1'));
    expect(emits.mock.calls.map(([t])=>t.id)).toEqual(['sub','gift','follow']);
    consumer.receive(event('message','m1'));
    expect(emits).toHaveBeenCalledTimes(3);
  });
  it('enforces raid minimum and does not guess viewer counts when absent',()=>{
    const seen:string[]=[];
    const consumer=createSocialTriggerConsumer(()=>({
      ...DEFAULT_SETTINGS,eventTriggers:[trigger('big','raid',50),trigger('any','raid')],
    }),t=>seen.push(t.id));
    consumer.receive(event('raid','r1','twitch'));
    expect(seen).toEqual(['any']);
    consumer.receive(event('raid','r2','twitch',42));
    expect(seen).toEqual(['any','any']);
    consumer.receive(event('raid','r3','twitch',65));
    expect(seen).toEqual(['any','any','big','any']);
    consumer.receive({...event('raid','r4'),data:{event:{raid:{viewer_count:100}}}});
    expect(seen.slice(-2)).toEqual(['big','any']);
  });
  it('deduplicates source-provided IDs per platform and channel, but never fabricates IDs',()=>{
    const seen:string[]=[];
    const consumer=createSocialTriggerConsumer(()=>({
      ...DEFAULT_SETTINGS,eventTriggers:[trigger('gift','gift_sub')],
    }),t=>seen.push(t.id));
    consumer.receive(event('gift-subscription','g1'));
    consumer.receive(event('gift-subscription','g1'));
    consumer.receive(event('gift-subscription','g1','kick'));
    consumer.receive(event('gift-subscription',undefined));
    consumer.receive(event('gift-subscription',undefined));
    expect(seen).toEqual(['gift','gift','gift','gift']);
  });
  it('ignores disabled rules and never turns unsupported events into rewards',()=>{
    const seen=vi.fn();
    const consumer=createSocialTriggerConsumer(()=>({
      ...DEFAULT_SETTINGS,eventTriggers:[{...trigger('follow','follow'),enabled:false},trigger('cmd','command')],
    }),seen);
    consumer.receive(event('follow','f'));
    consumer.receive(event('message','m'));
    expect(seen).not.toHaveBeenCalled();
  });
});
