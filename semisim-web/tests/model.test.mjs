import test from 'node:test';
import assert from 'node:assert/strict';
import {stages,equipments,totalSensors,initial,addLot,advance,replace,forecast} from '../model.js';
test('8 processes, representative equipment and raw sensor channels',()=>{
 assert.equal(stages.length,8);assert.equal(equipments.length,26);assert.equal(totalSensors,41);
 const s=initial(),sample=advance(s,0,()=>.5);assert.equal(sample.seq,1);
 for(const st of stages) {assert.equal(sample.values[st.id].length,st.sensors.length);for(const v of sample.values[st.id]){assert.ok(v.raw>=0&&v.raw<=65535);assert.equal(v.outside,false);}}
});
test('lot flows through all stages, one anomaly recorded before transition',()=>{
 const s=initial();s.speed=8;addLot(s,'건식');s.faults.wafer='TT-101';let v=advance(s,1,()=>.5);assert.equal(v.abnormal.length,1);assert.equal(s.lots[0].good,23);delete s.faults.wafer;
 for(let i=0;i<100;i++)advance(s,i+2,()=>.5);
 assert.equal(s.lots[0].stage,8);assert.equal(s.lots[0].status,'defect');assert.equal(s.lots[0].good,23);assert.deepEqual(s.lots[0].defects,[0]);assert.ok(!s.alarms[0].active);
});
test('OLS forecast and replacement cycle',()=>{
 const s=initial(), e=equipments[0],points=[];for(let i=0;i<60;i++)points.push(advance(s,i,()=>.5).health[e.id]);
 const f=forecast(points);assert.ok(f.remaining>=0);assert.ok(Math.abs(f.slope-e.rate)<1e-6);assert.ok(f.r2>.99);
 replace(s,e.id);assert.equal(s.health[e.id].age,0);assert.equal(s.health[e.id].cycle,2);assert.equal(s.events.length,1);
 assert.equal(forecast([advance(s,61,()=>.5).health[e.id]]).state,'learning');
 assert.equal(forecast([{age:5,indicator:101}]).state,'due');
});
test('recipe changes affect derived quality metric',()=>{
 const a=initial(),b=initial();b.settings.photo={'ET-301':26};const av=advance(a,1,()=>.5),bv=advance(b,1,()=>.5);assert.ok(bv.values.photo.at(-1).value<av.values.photo.at(-1).value);
});
