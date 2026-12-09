import type {ChatEvent} from '@myrqyry/chatbus';
import type {AppSettings,EventTrigger,TriggerType} from '../../types';

const socialKinds:Partial<Record<ChatEvent['type'],TriggerType>>={
  subscription:'subscription',
  'gift-subscription':'gift_sub',
  follow:'follow',
  raid:'raid',
};
const count=(value:unknown):number|undefined=>
  typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:undefined;

export function createSocialTriggerConsumer(
  getSettings:()=>Pick<AppSettings,'eventTriggers'>,
  onTrigger:(trigger:EventTrigger)=>void,
){
  const seen=new Set<string>();
  return {
    receive(event:ChatEvent){
      const kind=socialKinds[event.type];
      if(!kind)return;
      // Upstream ids are evidence; don't dedupe source events that lack them.
      const key=typeof event.id==='string'&&event.id.trim()
        ? JSON.stringify([event.platform,event.channelId??event.channelName??'',event.type,event.id])
        : null;
      if(key&&seen.has(key))return;
      if(key){seen.add(key);if(seen.size>256)seen.delete(seen.values().next().value!);}
      const data=event.data;
      const obj=data&&typeof data==='object'&&!Array.isArray(data)?data as Record<string,unknown>:{};
      const nested=obj.event&&typeof obj.event==='object'?obj.event as Record<string,unknown>:{};
      const raid=nested.raid&&typeof nested.raid==='object'
        ?nested.raid as Record<string,unknown>:{};
      const viewers=count(obj.count)??count(obj.viewers)??count(obj.viewer_count)
        ??count(nested.viewers)??count(nested.viewer_count)??count(raid.viewer_count);
      for(const rule of getSettings().eventTriggers??[]){
        if(!rule.enabled||rule.type!==kind)continue;
        if(kind==='raid'&&rule.minViewers!==undefined
          &&(viewers===undefined||viewers<rule.minViewers))continue;
        onTrigger(rule);
      }
    },
  };
}
