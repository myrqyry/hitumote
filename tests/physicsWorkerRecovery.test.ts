import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from '../utils/physicsWorker';

class MockWorker {
  static last: MockWorker;
  onmessage: ((e: { data: PhysicsWorkerResult }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { MockWorker.last = this; }
}

const settings = {...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const, physicsGravity:0,physicsDrag:1,collisionRepulsion:0,ambientEmissionLevel:'off' as const};
function make() {
  vi.stubGlobal('Worker', MockWorker);
  const system = new ParticleSystem(8);
  const worker=MockWorker.last;
  const p=system.particles[system.spawn(10,10,10,10,'#aaa',1,'rock','default','square',settings)];
  p.state='destruct';p.timer=10000;p.vx=1;
  const update=()=>system.update(1000/60,settings,100,100);
  return {system,worker,p,update};
}
function reply(s:PhysicsWorkerSnapshot):PhysicsWorkerResult {
  s.x[0]+=1;
  return {requestId:s.requestId,x:s.x,y:s.y,vx:s.vx,vy:s.vy,materialAndState:s.materialAndState,
    shouldSettle:s.shouldSettle!,shouldFade:s.shouldFade!,shouldSplash:s.shouldSplash!,
    recycled:{density:s.density,viscosity:s.viscosity,surfaceTension:s.surfaceTension,temperature:s.temperature,isFire:s.isFire,grid:s.grid}};
}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('physics worker recovery',()=>{
  it('falls back to local motion when a worker silently stops replying',()=>{
    const clock=vi.spyOn(performance,'now').mockReturnValue(0);
    const {system,worker,p,update}=make();
    try {
      update();
      const late=reply(worker.postMessage.mock.calls[0][0]);
      clock.mockReturnValue(999);
      update();
      expect(worker.terminate).not.toHaveBeenCalled();
      expect(p.x).toBe(10);
      clock.mockReturnValue(1000);
      update();
      expect(worker.terminate).toHaveBeenCalledOnce();
      expect(p.x).toBe(11);
      worker.onmessage!({data:late});
      update();
      expect(p.x).toBe(12);
    } finally {system.dispose();}
  });
  it('does not time out an already completed result when rendering resumes',()=>{
    const clock=vi.spyOn(performance,'now').mockReturnValue(0);
    const {system,worker,p,update}=make();
    try {
      update();
      worker.onmessage!({data:reply(worker.postMessage.mock.calls[0][0])});
      clock.mockReturnValue(3000);
      update();
      expect(worker.terminate).not.toHaveBeenCalled();
      expect(p.x).toBe(11);
      expect(worker.postMessage).toHaveBeenCalledTimes(2);
    } finally {system.dispose();}
  });
  it('rejects malformed replies before touching the live particle pool',()=>{
    const {system,worker,p,update}=make();
    try {
      update();
      const result=reply(worker.postMessage.mock.calls[0][0]);
      result.x=new Float32Array([500,600]);
      worker.onmessage!({data:result});
      update();
      expect(worker.terminate).toHaveBeenCalledOnce();
      expect(p.x).toBe(11);
    }finally{system.dispose();}
  });
  it('ignores a previous reply even after a new request was posted',()=>{
    const {system,worker,p,update}=make();
    try {
      update();
      const first=reply(worker.postMessage.mock.calls[0][0]);
      worker.onmessage!({data:first});
      update();
      expect(p.x).toBe(11);
      worker.onmessage!({data:{...first,x:new Float32Array([99])}});
      const second=reply(worker.postMessage.mock.calls[1][0]);
      worker.onmessage!({data:second});
      update();
      expect(p.x).toBe(12);
      expect(worker.terminate).not.toHaveBeenCalled();
    }finally{system.dispose();}
  });
  it('ignores a duplicate reply while no request is in flight',()=>{
    const {system,worker,p,update}=make();
    try {
      update();
      const r=reply(worker.postMessage.mock.calls[0][0]);
      worker.onmessage!({data:r});
      const duplicate={...r,x:new Float32Array([90])};
      worker.onmessage!({data:duplicate});
      update();
      expect(p.x).toBe(11);
      expect(worker.terminate).not.toHaveBeenCalled();
    }finally{system.dispose();}
  });
});
