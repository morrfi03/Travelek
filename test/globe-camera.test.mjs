import {test} from "node:test";
import assert from "node:assert/strict";
import {globeFit,wrapLon} from "../src/globe-camera.js";

test("глобус выбирает короткую сторону у линии перемены дат",()=>{
  const pose=globeFit([[0,175],[0,-175]],390,844,62,220,4);
  assert.equal(Math.abs(pose.lon),180);
  assert.equal(wrapLon(-1085),-5);
  assert.equal(wrapLon(1085),5);
});

test("Москва и Чеджу помещаются в кадр независимо от плотности пути в Корее",()=>{
  const points=[[55.97,37.41],[37.46,126.44],[35.1,129.03],[33.51,126.49]];
  for(const [w,h,px,py] of [[1210,740,212,215],[390,844,62,286]]){
    const pose=globeFit(points,w,h,px,py,4);
    assert.deepEqual(globeFit([...points,...Array(2000).fill(points[1])],w,h,px,py,4),pose);
    const rad=Math.PI/180,b=pose.lat*rad,r=.45*Math.min(w,h)*pose.z;
    for(const [lat,lon] of points){
      const a=lat*rad,d=(lon-pose.lon)*rad;
      const x=Math.cos(a)*Math.sin(d),y=Math.sin(a)*Math.cos(b)-Math.cos(a)*Math.cos(d)*Math.sin(b);
      assert.ok(Math.abs(r*x)<=w/2-px+.001 && Math.abs(r*y)<=h/2-py+.001);
    }
  }
});
