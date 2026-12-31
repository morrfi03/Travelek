import test from "node:test";
import assert from "node:assert/strict";
import { Network, drivingPath, crossesSea } from "../src/route-network.js";

test("tracks stay disconnected across gaps, no straight access legs",()=>{
  const net=new Network();
  const end=net.add(35,129,net.add(35,128));
  const next=net.add(35,129.01);
  net.add(35,130,next);
  assert.equal(net.trace([35,128],[35,130]),null);
  net.add(35,129.01,end);
  assert.deepEqual(net.trace([35.01,128],[35,130.01]),[[35,128],[35,129],[35,129.01],[35,130]]);
  assert.equal(net.trace([36,128],[35,130]),null);
});

test("road geometry requires driving steps, nearby endpoints and continuous geometry",()=>{
  const a={lat:35,lng:129},b={lat:35,lng:129.04};
  const step={mode:"driving"}, geometry={coordinates:[[129,35],[129.04,35]]};
  const read=()=>drivingPath({code:"Ok",routes:[{legs:[{steps:[step]}],geometry}]},a,b);
  assert.deepEqual(read(),[[35,129],[35,129.04]]);
  step.mode="ferry";
  assert.equal(read(),null);
  step.mode="driving";
  geometry.coordinates.splice(1,0,[130,35]);
  assert.equal(read(),null);
  geometry.coordinates=[[129.08,35],[129.04,35]];
  assert.equal(read(),null);
  assert.equal(drivingPath(null,a,b),null);
});

test("water accumulates over multiple short segments and GPS gaps are rejected",()=>{
  const path=Array.from({length:10},(_,i)=>[0,i*.005]);
  assert.ok(crossesSea(path,(_,x)=>x<.01 || x>.04));
  assert.equal(crossesSea(path,()=>true),false);
  assert.ok(crossesSea([[0,0],[0,.2]],()=>true,12));
});
