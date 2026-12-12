import test from 'node:test';
import assert from 'node:assert/strict';
import {rawPbo,deratedPbo,screens,reference,entries,importedMaterial} from '../.lab-test/simulation/material-screen.js';
import {properties} from '../.lab-test/simulation/engine.js';
test('reference taper reproduces v0.4 mass and inverse payload',()=>{
 for(const [s,t] of [[4,639.9],[6,288.8],[8,188.4],[10,143.8]])assert.equal(reference.size(s).mass.toFixed(1),String(t));
 assert.equal(reference.threshold.toFixed(2),'5.86');
 assert.ok(Math.abs(reference.size(reference.threshold).maxPayload-15)<1e-6);
 assert.ok(screens.every((x,i)=>x.s>0&&(!i||x.s>=screens[i-1].s)));
 assert.ok(screens.at(-1).name.includes('GEO'));
});
test('retention multiplies stress once, safety factor applies in Studio',()=>{
 for(const lunar of [true,false]){
 const p=new URLSearchParams('sample=pbo&scale=100&joint=75&cycle=90&environment=80&factor=2');
 const {design}=importedMaterial(p,lunar);
 assert.ok(Math.abs(properties(design).allowable-5.8e9*.75*.9*.8/2)<.01);
 assert.equal(design.spanKm,lunar?200:600);
 p.set('basis','upper');assert.equal(importedMaterial(p,lunar).design.safetyFactor,1.2);
 }
});
test('unknowns cannot silently enter the simulation',()=>{
 for(const e of entries){
 const p=new URLSearchParams('basis=upper&sample='+e.id);
 if(!e.stress||!e.density)assert.throws(()=>importedMaterial(p,false));
 else assert.equal(importedMaterial(p,false).design.ultimateGPa,e.stress);
 }
 assert.throws(()=>importedMaterial(new URLSearchParams('sample=cnt&rho=Infinity&basis=upper'),false));
});
test('indentation stays outside graphene presets and old upper links cannot restore it',()=>{
 const old=new URLSearchParams('sample=poly&basis=upper&stress=&rho=');
 assert.throws(()=>importedMaterial(old,false));
 old.set('sample','single');
 assert.equal(importedMaterial(old,false).design.ultimateGPa,30.48);
 assert.ok(entries.every(e=>e.method));
});
test('matched taper, hub-relative velocity and fixed Zylon comparison',()=>{
 const moon=screens.find(x=>x.name.startsWith('Moon'));
 assert.equal(moon.tipSpeed,.4);
 assert.ok(moon.taper>1);
 assert.equal(screens.at(-1).taper,reference.size(reference.threshold).taper);
 assert.equal(screens.find(x=>x.name.includes('anchored')).taper,1);
 assert.equal(rawPbo.toFixed(2),'3.72');
 assert.equal(deratedPbo.toFixed(3),'1.394');
 assert.equal(screens.filter(x=>x.s<=deratedPbo).length,5);
});
